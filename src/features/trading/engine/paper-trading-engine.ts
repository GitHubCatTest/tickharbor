import {
  calculatePaperAccountSummary,
  createPositionView,
} from "./accounting";
import {
  clonePaperTradingState,
  migratePaperTradingState,
} from "./persistence";
import type {
  PaperAccountSummary,
  PaperOrderInput,
  PaperOrderModifyPatch,
  PaperPosition,
  PaperPositionEffect,
  PaperPositionHistoryEntry,
  PaperPositionView,
  PaperTradingConfig,
  PaperTradingEngineOptions,
  PaperTradingOrder,
  PaperTradingPersistenceAdapter,
  PaperTradingState,
  PersistedPaperTradingState,
  PaperTradingValidationIssue,
  PaperTrade,
} from "./types";
import {
  calculateFillImpact,
  isPositiveFinite,
  normalizeAmount,
  normalizePrice,
  orderTypeIsMarketLike,
  PRICE_EPSILON,
  validateOrderShape,
  validatePaperTradingConfig,
} from "./validation";

const DEFAULT_CONFIG: PaperTradingConfig = {
  initialCash: 100_000,
  feeRate: 0.0005,
  slippageRate: 0,
  initialMarginRate: 1,
  allowShort: true,
};

type MutablePaperOrderPatch = {
  -readonly [K in keyof PaperTradingOrder]?: PaperTradingOrder[K];
};

interface PaperTradingStateDraft {
  version: 2;
  initialCashBalance: number;
  cashBalance: number;
  realizedPnl: number;
  totalFees: number;
  orders: PaperTradingOrder[];
  positions: PaperPosition[];
  positionHistory: PaperPositionHistoryEntry[];
  trades: PaperTrade[];
  marketPrices: Record<string, number>;
  latestCandleTimestamps: Record<string, number>;
  createdAt: number;
  updatedAt: number;
}

interface CandleInput {
  timestamp?: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

type TriggerDirection = "up" | "down";

function stateToDraft(state: PaperTradingState): PaperTradingStateDraft {
  return {
    version: 2,
    initialCashBalance: state.initialCashBalance,
    cashBalance: state.cashBalance,
    realizedPnl: state.realizedPnl,
    totalFees: state.totalFees,
    orders: state.orders.map((order) => ({ ...order })),
    positions: state.positions.map((position) => ({ ...position })),
    positionHistory: state.positionHistory.map((entry) => ({ ...entry })),
    trades: state.trades.map((trade) => ({ ...trade })),
    marketPrices: { ...state.marketPrices },
    latestCandleTimestamps: { ...state.latestCandleTimestamps },
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
  };
}

function createInitialState(initialCash: number, timestamp: number): PaperTradingState {
  return {
    version: 2,
    initialCashBalance: initialCash,
    cashBalance: initialCash,
    realizedPnl: 0,
    totalFees: 0,
    orders: [],
    positions: [],
    positionHistory: [],
    trades: [],
    marketPrices: {},
    latestCandleTimestamps: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function createDefaultIdFactory(): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    const random =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `${Date.now().toString(36)}-${counter.toString(36)}-${random}`;
  };
}

function fixedTriggerDirection(order: PaperTradingOrder): TriggerDirection | null {
  if (order.type === "stop-market" || order.type === "stop-limit") {
    return order.side === "sell" ? "down" : "up";
  }
  if (order.type === "take-profit-market" || order.type === "take-profit-limit") {
    return order.side === "sell" ? "up" : "down";
  }
  return null;
}

function crossesFixedTrigger(order: PaperTradingOrder, price: number): boolean {
  const direction = fixedTriggerDirection(order);
  if (!direction || order.triggerPrice == null) return false;
  return direction === "up"
    ? price + PRICE_EPSILON >= order.triggerPrice
    : price <= order.triggerPrice + PRICE_EPSILON;
}

function candleCrossesFixedTrigger(
  order: PaperTradingOrder,
  candle: Required<CandleInput>,
): boolean {
  const direction = fixedTriggerDirection(order);
  if (!direction || order.triggerPrice == null) return false;
  return direction === "up"
    ? candle.high + PRICE_EPSILON >= order.triggerPrice
    : candle.low <= order.triggerPrice + PRICE_EPSILON;
}

function isFixedTakeProfitFamily(order: PaperTradingOrder): boolean {
  return order.type === "take-profit-market" || order.type === "take-profit-limit";
}

function gapAwareReferencePrice(
  direction: TriggerDirection,
  triggerPrice: number,
  open: number,
): number {
  return direction === "up"
    ? Math.max(triggerPrice, open)
    : Math.min(triggerPrice, open);
}

function calculateTrailingStopPrice(
  side: "buy" | "sell",
  referencePrice: number,
  trailingAmount?: number,
  trailingPercent?: number,
): number {
  if (trailingAmount != null) {
    return normalizePrice(
      side === "sell" ? referencePrice - trailingAmount : referencePrice + trailingAmount,
    );
  }
  const percent = trailingPercent ?? 0;
  return normalizePrice(
    side === "sell" ? referencePrice * (1 - percent) : referencePrice * (1 + percent),
  );
}

function trailingStopTriggersCandle(
  order: PaperTradingOrder,
  candle: Required<CandleInput>,
): boolean {
  if (order.type !== "trailing-stop-market") return false;
  const stop =
    order.trailingStopPrice ??
    calculateTrailingStopPrice(
      order.side,
      candle.open,
      order.trailingAmount,
      order.trailingPercent,
    );
  return order.side === "sell"
    ? candle.low <= stop + PRICE_EPSILON
    : candle.high + PRICE_EPSILON >= stop;
}

function orderActivityTime(order: PaperTradingOrder): number {
  return order.workingAt ?? order.createdAt;
}

export class PaperTradingError extends Error {
  readonly issues: readonly PaperTradingValidationIssue[];

  constructor(issues: readonly PaperTradingValidationIssue[]) {
    super(issues.map((issue) => issue.message).join(" "));
    this.name = "PaperTradingError";
    this.issues = issues;
  }
}

/**
 * Local-first paper trading account engine.
 *
 * The accounting model is intentionally explicit:
 * - long positions are fully funded from free cash;
 * - short sale proceeds are not reused, while `initialMarginRate` of entry
 *   notional is reserved and released pro-rata when the short is covered;
 * - realized PnL is reported net of allocated entry and exit fees;
 * - positions are netted one-per-symbol rather than carried as overlapping
 *   long/short lots;
 * - resting orders do not escrow cash. Each trigger is revalidated against
 *   current free cash and rejected if the account can no longer fund it;
 * - there is no liquidation engine. Orders that would push free cash negative
 *   are rejected by validation.
 *
 * Advanced order simulation is deliberately local and conservative. Stop and
 * take-profit triggers use only the side-based semantics documented in
 * types.ts. Exact price updates are treated as contemporaneous trigger events.
 * OHLC candles are accepted only in strictly increasing timestamp order, and a
 * resting order may use a candle's high/low only when that candle starts at or
 * after the order became active. Candle timestamps therefore must represent
 * bar-open time in the same clock used for order timestamps. Triggered
 * stop/take-profit limits never fill from the same candle that activated them,
 * because OHLC data cannot prove whether the limit was reachable after the
 * trigger. These are paper-fill approximations, not exchange execution claims.
 */
export class PaperTradingEngine {
  private state: PaperTradingState;
  private readonly config: PaperTradingConfig;
  private readonly persistence?: PaperTradingPersistenceAdapter;
  private readonly idFactory: () => string;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();

  constructor(options: PaperTradingEngineOptions = {}) {
    this.config = {
      initialCash: options.initialCash ?? DEFAULT_CONFIG.initialCash,
      feeRate: options.feeRate ?? DEFAULT_CONFIG.feeRate,
      slippageRate: options.slippageRate ?? DEFAULT_CONFIG.slippageRate,
      initialMarginRate: options.initialMarginRate ?? DEFAULT_CONFIG.initialMarginRate,
      allowShort: options.allowShort ?? DEFAULT_CONFIG.allowShort,
      minQuantity: options.minQuantity,
      maxOrderNotional: options.maxOrderNotional,
      maxPositionNotional: options.maxPositionNotional,
    };
    const configIssues = validatePaperTradingConfig(this.config);
    if (configIssues.length > 0) throw new PaperTradingError(configIssues);

    this.idFactory = options.idFactory ?? createDefaultIdFactory();
    this.now = options.now ?? (() => Date.now());
    this.persistence = options.persistence;

    let persisted: PersistedPaperTradingState | null = null;
    try {
      persisted = this.persistence?.load() ?? null;
    } catch {
      persisted = null;
    }

    const migratedPersisted = migratePaperTradingState(persisted);
    const migratedInitial = migratePaperTradingState(options.initialState);
    if (migratedPersisted) {
      this.state = migratedPersisted;
    } else if (migratedInitial) {
      this.state = migratedInitial;
    } else {
      this.state = createInitialState(this.config.initialCash, this.now());
    }
  }

  getConfig(): PaperTradingConfig {
    return this.config;
  }

  /** Immutable snapshot identity suitable for useSyncExternalStore. Do not mutate. */
  getState(): PaperTradingState {
    return this.state;
  }

  /** Mutable-by-value deep copy for persistence or external serialization. */
  snapshot(): PaperTradingState {
    return clonePaperTradingState(this.state);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  validateOrder(
    orderInput: PaperOrderInput,
    marketPrice?: number,
  ): PaperTradingValidationIssue[] {
    return this.validateOrderForState(
      this.state,
      this.normalizeOrderInput(orderInput),
      marketPrice,
    );
  }

  submitOrder(
    orderInput: PaperOrderInput,
    marketPrice?: number,
    timestamp = this.now(),
  ): PaperTradingOrder {
    const input = this.normalizeOrderInput(orderInput);
    const issues = this.validateOrder(input, marketPrice);
    if (issues.length > 0) throw new PaperTradingError(issues);

    const draft = stateToDraft(this.state);
    const parent = input.parentOrderId
      ? draft.orders.find((candidate) => candidate.id === input.parentOrderId)
      : undefined;
    const initializeTrailing =
      input.type === "trailing-stop-market" && isPositiveFinite(marketPrice);
    const order: PaperTradingOrder = {
      id: this.nextId("ord"),
      symbol: input.symbol,
      side: input.side,
      type: input.type,
      quantity: input.quantity,
      limitPrice: "limitPrice" in input ? input.limitPrice : undefined,
      triggerPrice: "triggerPrice" in input ? input.triggerPrice : undefined,
      trailingAmount: input.type === "trailing-stop-market" ? input.trailingAmount : undefined,
      trailingPercent: input.type === "trailing-stop-market" ? input.trailingPercent : undefined,
      trailingReferencePrice: initializeTrailing ? marketPrice : undefined,
      trailingStopPrice: initializeTrailing
        ? calculateTrailingStopPrice(
            input.side,
            marketPrice,
            input.type === "trailing-stop-market" ? input.trailingAmount : undefined,
            input.type === "trailing-stop-market" ? input.trailingPercent : undefined,
          )
        : undefined,
      workingAt:
        input.parentOrderId && parent?.status === "filled" ? timestamp : undefined,
      reduceOnly: input.reduceOnly,
      postOnly: input.postOnly,
      ocoGroupId: input.ocoGroupId,
      parentOrderId: input.parentOrderId,
      status: "open",
      createdAt: timestamp,
      updatedAt: timestamp,
      filledQuantity: 0,
      fee: 0,
    };
    draft.orders.push(order);

    if (isPositiveFinite(marketPrice)) {
      draft.marketPrices[input.symbol] = marketPrice;
      this.processOrderAtPrice(draft, order.id, marketPrice, timestamp);
    }

    draft.updatedAt = timestamp;
    this.commit(draft);
    return this.state.orders.find((candidate) => candidate.id === order.id) ?? order;
  }

  cancelOrder(orderId: string, timestamp = this.now()): PaperTradingOrder {
    const existing = this.state.orders.find((order) => order.id === orderId);
    if (!existing || existing.status !== "open") {
      throw new Error(`Order ${orderId} is not open and cannot be cancelled.`);
    }
    const draft = stateToDraft(this.state);
    this.cancelOrderCascade(draft, [orderId], timestamp);
    draft.updatedAt = timestamp;
    this.commit(draft);
    const cancelled = draft.orders.find((order) => order.id === orderId);
    if (!cancelled) throw new Error(`Order ${orderId} was not found.`);
    return cancelled;
  }

  modifyOrder(
    orderId: string,
    patch: PaperOrderModifyPatch,
    marketPrice?: number,
    timestamp = this.now(),
  ): PaperTradingOrder {
    const existing = this.state.orders.find((order) => order.id === orderId);
    if (!existing || existing.status !== "open") {
      throw new Error(`Order ${orderId} is not open and cannot be modified.`);
    }

    const draft = stateToDraft(this.state);
    const draftOrder = draft.orders.find((order) => order.id === orderId);
    if (!draftOrder) throw new Error(`Order ${orderId} was not found.`);

    const structuralIssues: PaperTradingValidationIssue[] = [];
    const usesLimit =
      draftOrder.type === "limit" ||
      draftOrder.type === "stop-limit" ||
      draftOrder.type === "take-profit-limit";
    const usesTrigger =
      draftOrder.type === "stop-market" ||
      draftOrder.type === "stop-limit" ||
      draftOrder.type === "take-profit-market" ||
      draftOrder.type === "take-profit-limit";
    const usesTrailing = draftOrder.type === "trailing-stop-market";

    if (patch.limitPrice != null && !usesLimit) {
      structuralIssues.push({
        code: "invalid-order-flag",
        message: "Only limit-priced order types can modify a limit price.",
      });
    }
    if (patch.triggerPrice != null && !usesTrigger) {
      structuralIssues.push({
        code: "invalid-order-flag",
        message: "Only stop and take-profit order types can modify a trigger price.",
      });
    }
    if (patch.triggerPrice != null && draftOrder.triggeredAt != null) {
      structuralIssues.push({
        code: "invalid-order-flag",
        message: "A triggered order cannot modify its original trigger price.",
      });
    }
    if (
      (patch.trailingAmount !== undefined || patch.trailingPercent !== undefined) &&
      !usesTrailing
    ) {
      structuralIssues.push({
        code: "invalid-order-flag",
        message: "Only trailing stop orders can modify trailing offsets.",
      });
    }
    if (
      patch.quantity != null &&
      patch.quantity !== draftOrder.quantity &&
      (draftOrder.ocoGroupId != null ||
        draft.orders.some((order) => order.parentOrderId === orderId))
    ) {
      structuralIssues.push({
        code: "invalid-order-flag",
        message: "Quantity cannot be modified while OCO or child orders depend on this order.",
      });
    }
    if (structuralIssues.length > 0) throw new PaperTradingError(structuralIssues);

    const input = this.orderToInput(draftOrder);
    const nextInput = { ...input, quantity: patch.quantity ?? input.quantity } as PaperOrderInput;
    if (usesLimit && patch.limitPrice != null) {
      (nextInput as { limitPrice: number }).limitPrice = patch.limitPrice;
    }
    if (usesTrigger && patch.triggerPrice != null) {
      (nextInput as { triggerPrice: number }).triggerPrice = patch.triggerPrice;
    }
    if (usesTrailing) {
      const trailingAmount =
        patch.trailingAmount === undefined
          ? draftOrder.trailingAmount
          : patch.trailingAmount ?? undefined;
      const trailingPercent =
        patch.trailingPercent === undefined
          ? draftOrder.trailingPercent
          : patch.trailingPercent ?? undefined;
      (nextInput as { trailingAmount?: number }).trailingAmount = trailingAmount;
      (nextInput as { trailingPercent?: number }).trailingPercent = trailingPercent;
    }

    const issues = this.validateOrderForState(draft, nextInput, marketPrice);
    if (issues.length > 0) throw new PaperTradingError(issues);

    const orderPatch: MutablePaperOrderPatch = {
      quantity: nextInput.quantity,
      updatedAt: timestamp,
    };
    if (usesLimit && patch.limitPrice != null) orderPatch.limitPrice = patch.limitPrice;
    if (usesTrigger && patch.triggerPrice != null) orderPatch.triggerPrice = patch.triggerPrice;
    if (usesTrailing && (patch.trailingAmount !== undefined || patch.trailingPercent !== undefined)) {
      const trailingAmount = (nextInput as { trailingAmount?: number }).trailingAmount;
      const trailingPercent = (nextInput as { trailingPercent?: number }).trailingPercent;
      const reference = draftOrder.trailingReferencePrice ?? marketPrice;
      orderPatch.trailingAmount = trailingAmount;
      orderPatch.trailingPercent = trailingPercent;
      orderPatch.trailingReferencePrice = isPositiveFinite(reference) ? reference : undefined;
      orderPatch.trailingStopPrice = isPositiveFinite(reference)
        ? calculateTrailingStopPrice(draftOrder.side, reference, trailingAmount, trailingPercent)
        : undefined;
    }

    this.patchOrder(draft, orderId, orderPatch);
    if (isPositiveFinite(marketPrice)) {
      draft.marketPrices[draftOrder.symbol] = marketPrice;
      this.processOrderAtPrice(draft, orderId, marketPrice, timestamp);
    }
    draft.updatedAt = timestamp;
    this.commit(draft);
    return this.state.orders.find((order) => order.id === orderId) ?? draftOrder;
  }

  closePosition(
    symbol: string,
    marketPrice: number,
    timestamp = this.now(),
  ): PaperTradingOrder {
    const normalizedSymbol = symbol.trim().toUpperCase();
    const position = this.getPosition(normalizedSymbol);
    if (!position) {
      throw new Error(`No open paper position for ${normalizedSymbol}.`);
    }
    return this.submitOrder(
      {
        type: "market",
        symbol: normalizedSymbol,
        side: position.side === "long" ? "sell" : "buy",
        quantity: position.quantity,
        reduceOnly: true,
      },
      marketPrice,
      timestamp,
    );
  }

  /**
   * Mark a symbol and process resting orders against one contemporaneous price.
   * Buy limits fill at or below their limit; sell limits fill at or above theirs.
   * Triggered market orders use this exact observed price plus configured adverse
   * slippage. Processing follows order creation time so earlier orders receive
   * first opportunity to consume account buying power.
   */
  processPriceUpdate(
    symbol: string,
    price: number,
    timestamp = this.now(),
  ): PaperTradingOrder[] {
    const normalizedSymbol = symbol.trim().toUpperCase();
    this.assertSymbolAndPrice(normalizedSymbol, price);

    const candidates = this.state.orders
      .filter((order) => order.status === "open" && order.symbol === normalizedSymbol)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((order) => order.id);

    if (
      candidates.length === 0 &&
      this.state.marketPrices[normalizedSymbol] === price
    ) {
      return [];
    }

    const draft = stateToDraft(this.state);
    const filled: PaperTradingOrder[] = [];
    for (const orderId of candidates) {
      this.processOrderAtPrice(draft, orderId, price, timestamp);
      const processed = draft.orders.find((candidate) => candidate.id === orderId);
      if (processed?.status === "filled" && processed.filledAt === timestamp) {
        filled.push({ ...processed });
      }
    }

    draft.marketPrices[normalizedSymbol] = price;
    draft.updatedAt = timestamp;
    this.commit(draft);
    return filled;
  }

  /**
   * Fill resting orders from one chronological OHLC candle.
   *
   * The candle timestamp is interpreted as bar-open time. To avoid retroactive
   * lookahead, high/low triggers are considered only for orders active at that
   * bar open; equality is allowed because it means the order existed when the
   * bar started. Candles must be strictly increasing per symbol. If the open
   * gaps through a limit or trigger, the open is used as the executable reference;
   * otherwise the limit/trigger price is used. Candle path ambiguity inside the
   * bar is intentionally not guessed: newly triggered limit orders rest until a
   * later candle or exact price update. If both sides of a reduce-only OCO
   * bracket trigger in one candle, a marketable stop leg is processed before
   * take-profit legs as a deterministic conservative tie-break; exact sequencing
   * remains unknowable from OHLC data. Aggregate candle fills are stamped at the
   * bar-open timestamp supplied by the caller.
   */
  processCandle(symbol: string, candle: CandleInput): PaperTradingOrder[] {
    const normalizedSymbol = symbol.trim().toUpperCase();
    this.assertSymbolAndPrice(normalizedSymbol, candle.close);
    if (
      !isPositiveFinite(candle.open) ||
      !isPositiveFinite(candle.high) ||
      !isPositiveFinite(candle.low) ||
      candle.high + PRICE_EPSILON < candle.low ||
      candle.high + PRICE_EPSILON < Math.max(candle.open, candle.close) ||
      candle.low - PRICE_EPSILON > Math.min(candle.open, candle.close)
    ) {
      throw new Error("Candle open/high/low/close must be positive and consistent.");
    }
    const timestamp = candle.timestamp ?? this.now();
    if (!Number.isFinite(timestamp) || timestamp < 0) {
      throw new Error("Candle timestamp must be a non-negative finite number.");
    }
    const latest = this.state.latestCandleTimestamps[normalizedSymbol];
    if (latest != null && timestamp <= latest) {
      throw new Error(
        `Candles for ${normalizedSymbol} must be processed in strictly increasing timestamp order.`,
      );
    }
    const normalizedCandle: Required<CandleInput> = {
      timestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    };

    // Children activated by a parent fill inside this same candle are not
    // allowed to consume that candle's high/low: the aggregate bar cannot prove
    // they were active early enough. They become eligible on the next candle.
    const workingOrders = this.state.orders.filter(
      (order) =>
        order.status === "open" &&
        order.symbol === normalizedSymbol &&
        this.isOrderWorking(this.state, order),
    );

    // OHLC data cannot sequence simultaneous bracket exits. For reduce-only OCO
    // groups, process a triggered stop-market leg before triggered take-profit
    // legs so the deterministic tie-break is conservative rather than dependent
    // on ticket creation order. Other ordering remains creation-time order.
    const conservativeStopPriority = new Set<string>();
    const ocoGroups = new Map<string, PaperTradingOrder[]>();
    for (const order of workingOrders) {
      if (!order.reduceOnly || !order.ocoGroupId) continue;
      const group = ocoGroups.get(order.ocoGroupId) ?? [];
      group.push(order);
      ocoGroups.set(order.ocoGroupId, group);
    }
    for (const group of ocoGroups.values()) {
      const triggeringStops = group.filter(
        (order) =>
          timestamp >= orderActivityTime(order) &&
          ((order.type === "stop-market" &&
            order.triggeredAt == null &&
            candleCrossesFixedTrigger(order, normalizedCandle)) ||
            (order.type === "trailing-stop-market" &&
              trailingStopTriggersCandle(order, normalizedCandle))),
      );
      const executableTakeProfits = group.filter((order) => {
        if (!isFixedTakeProfitFamily(order)) return false;
        if (order.triggeredAt == null) {
          return (
            timestamp >= orderActivityTime(order) &&
            candleCrossesFixedTrigger(order, normalizedCandle)
          );
        }
        return (
          timestamp >= order.triggeredAt &&
          order.limitPrice != null &&
          (order.side === "buy"
            ? normalizedCandle.low <= order.limitPrice + PRICE_EPSILON
            : normalizedCandle.high + PRICE_EPSILON >= order.limitPrice)
        );
      });
      if (triggeringStops.length > 0 && executableTakeProfits.length > 0) {
        for (const order of triggeringStops) conservativeStopPriority.add(order.id);
      }
    }

    const candidates = workingOrders
      .sort((a, b) => {
        const priorityDelta =
          Number(conservativeStopPriority.has(a.id)) -
          Number(conservativeStopPriority.has(b.id));
        return priorityDelta !== 0 ? -priorityDelta : a.createdAt - b.createdAt;
      })
      .map((order) => order.id);
    const draft = stateToDraft(this.state);
    const filled: PaperTradingOrder[] = [];

    for (const orderId of candidates) {
      this.processOrderAtCandle(draft, orderId, normalizedCandle);
      const processed = draft.orders.find((candidate) => candidate.id === orderId);
      if (processed?.status === "filled" && processed.filledAt === timestamp) {
        filled.push({ ...processed });
      }
    }

    draft.marketPrices[normalizedSymbol] = normalizedCandle.close;
    draft.latestCandleTimestamps[normalizedSymbol] = timestamp;
    draft.updatedAt = timestamp;
    this.commit(draft);
    return filled;
  }

  getOpenOrders(symbol?: string): PaperTradingOrder[] {
    const normalized = symbol?.trim().toUpperCase();
    return this.state.orders.filter(
      (order) =>
        order.status === "open" && (!normalized || order.symbol === normalized),
    );
  }

  getOrderHistory(): PaperTradingOrder[] {
    return [...this.state.orders].sort((a, b) => b.createdAt - a.createdAt);
  }

  getTrades(): PaperTrade[] {
    return [...this.state.trades].sort((a, b) => b.timestamp - a.timestamp);
  }

  getPosition(symbol: string): PaperPosition | null {
    const normalized = symbol.trim().toUpperCase();
    return (
      this.state.positions.find((position) => position.symbol === normalized) ?? null
    );
  }

  getPositionViews(
    markPriceOverrides: Readonly<Record<string, number>> = {},
  ): PaperPositionView[] {
    return this.state.positions.map((position) =>
      createPositionView(
        position,
        markPriceOverrides[position.symbol] ??
          this.state.marketPrices[position.symbol] ??
          position.averageEntryPrice,
      ),
    );
  }

  getAccountSummary(
    markPriceOverrides: Readonly<Record<string, number>> = {},
  ): PaperAccountSummary {
    return calculatePaperAccountSummary(this.state, markPriceOverrides);
  }

  restore(state: PersistedPaperTradingState): void {
    const migrated = migratePaperTradingState(state);
    if (!migrated) {
      throw new Error("Invalid paper trading state snapshot.");
    }
    this.commit(migrated);
  }

  reset(timestamp = this.now()): void {
    this.commit(createInitialState(this.config.initialCash, timestamp));
  }

  clearPersistence(): void {
    try {
      this.persistence?.clear();
    } catch {
      // Persistence must not break in-memory trading behavior.
    }
  }

  private validateOrderForState(
    state: PaperTradingState,
    input: PaperOrderInput,
    marketPrice?: number,
    executionContext: "submission" | "trigger" = "submission",
  ): PaperTradingValidationIssue[] {
    const issues = validateOrderShape(input, this.config.minQuantity ?? 0);
    if (issues.length > 0) return issues;

    let parent: PaperTradingOrder | undefined;
    if (input.parentOrderId) {
      parent = state.orders.find((candidate) => candidate.id === input.parentOrderId);
      if (!parent) {
        issues.push({
          code: "invalid-parent-order",
          message: "Parent order does not exist in this paper account.",
        });
      } else if (parent.symbol !== input.symbol) {
        issues.push({
          code: "invalid-parent-order",
          message: "Parent-linked orders must use the same symbol as their parent.",
        });
      } else if (parent.status === "cancelled" || parent.status === "rejected") {
        issues.push({
          code: "invalid-parent-order",
          message: "Parent order is already terminal and cannot activate child orders.",
        });
      }
    }

    const position =
      state.positions.find((candidate) => candidate.symbol === input.symbol) ?? null;
    if (input.reduceOnly) {
      const waitingForParent = parent?.status === "open";
      const reducesPosition =
        position &&
        ((input.side === "buy" && position.side === "short") ||
          (input.side === "sell" && position.side === "long"));
      if (
        !waitingForParent &&
        (!reducesPosition || input.quantity > position.quantity + PRICE_EPSILON)
      ) {
        issues.push({
          code: "reduce-only-violation",
          message:
            "Reduce-only orders must oppose an existing net position and not exceed its quantity.",
        });
      }
    }

    if (
      input.postOnly &&
      executionContext === "submission" &&
      input.type === "limit" &&
      isPositiveFinite(marketPrice) &&
      this.isLimitMarketable(input.side, input.limitPrice, marketPrice)
    ) {
      issues.push({
        code: "post-only-violation",
        message:
          "Post-only local validation rejects this limit because it is immediately marketable at the current mark.",
      });
    }

    let validationPrice: number | null = null;
    if (input.type === "market") {
      if (marketPrice == null) {
        issues.push({
          code: "market-price-required",
          message: "A current market price is required for market orders.",
        });
      } else if (!isPositiveFinite(marketPrice)) {
        issues.push({
          code: "invalid-price",
          message: "Market price must be a positive finite number.",
        });
      } else {
        validationPrice = normalizePrice(
          this.marketExecutionPrice(input.side, marketPrice),
        );
      }
    } else if (
      input.type === "limit" ||
      input.type === "stop-limit" ||
      input.type === "take-profit-limit"
    ) {
      const useMarketablePrice =
        isPositiveFinite(marketPrice) &&
        this.isLimitMarketable(input.side, input.limitPrice, marketPrice);
      validationPrice = useMarketablePrice ? marketPrice : input.limitPrice;
    } else if (input.type === "stop-market" || input.type === "take-profit-market") {
      // Resting trigger orders are pre-validated at their trigger estimate.
      // Once actually triggered, however, the contemporaneous/gap reference is
      // authoritative so adverse gaps cannot bypass cash validation.
      const referencePrice =
        executionContext === "trigger" && isPositiveFinite(marketPrice)
          ? marketPrice
          : input.triggerPrice;
      validationPrice = normalizePrice(
        this.marketExecutionPrice(input.side, referencePrice),
      );
    } else if (input.type === "trailing-stop-market" && isPositiveFinite(marketPrice)) {
      validationPrice = normalizePrice(
        this.marketExecutionPrice(input.side, marketPrice),
      );
    }

    if (validationPrice != null) {
      const impact = calculateFillImpact({
        position,
        side: input.side,
        quantity: input.quantity,
        price: validationPrice,
        feeRate: this.config.feeRate,
        initialMarginRate: this.config.initialMarginRate,
      });

      if (!this.config.allowShort && impact.createsOrIncreasesShort) {
        issues.push({
          code: "shorting-disabled",
          message: "Short selling is disabled for this paper account.",
        });
      }

      if (state.cashBalance + impact.cashDelta < -PRICE_EPSILON) {
        issues.push({
          code: "insufficient-funds",
          message: "Insufficient free cash for this order at its worst-case price.",
        });
      }

      const orderNotional = input.quantity * validationPrice;
      if (
        this.config.maxOrderNotional != null &&
        orderNotional > this.config.maxOrderNotional + PRICE_EPSILON
      ) {
        issues.push({
          code: "max-order-notional-exceeded",
          message: `Order notional exceeds the configured maximum of ${this.config.maxOrderNotional}.`,
        });
      }

      if (
        this.config.maxPositionNotional != null &&
        impact.projectedPositionSide !== "flat" &&
        impact.projectedPositionQuantity * validationPrice >
          this.config.maxPositionNotional + PRICE_EPSILON
      ) {
        issues.push({
          code: "max-position-notional-exceeded",
          message: `Position notional exceeds the configured maximum of ${this.config.maxPositionNotional}.`,
        });
      }
    } else if (!this.config.allowShort && input.side === "sell" && !input.reduceOnly) {
      // Triggered orders without a current reference still know whether their
      // quantity can only create/increase short exposure. Price affects cash and
      // notional limits, but not the direction of this structural check.
      const canCreateShort =
        !position ||
        position.side === "short" ||
        input.quantity > position.quantity + PRICE_EPSILON;
      if (canCreateShort) {
        issues.push({
          code: "shorting-disabled",
          message: "Short selling is disabled for this paper account.",
        });
      }
    }

    return issues;
  }

  private processOrderAtPrice(
    draft: PaperTradingStateDraft,
    orderId: string,
    price: number,
    timestamp: number,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open" || !this.isOrderWorking(draft, order)) return;

    if (order.type === "market") {
      this.validateAndFillMarketOrder(draft, order.id, price, timestamp);
      return;
    }

    if (order.type === "limit") {
      if (this.isLimitMarketable(order.side, order.limitPrice ?? 0, price)) {
        this.validateAndFillLimitOrder(draft, order.id, price, timestamp);
      }
      return;
    }

    if (order.type === "trailing-stop-market") {
      this.updateTrailingAtPrice(draft, order.id, price, timestamp);
      const updated = draft.orders.find((candidate) => candidate.id === orderId);
      if (
        updated?.status === "open" &&
        updated.trailingStopPrice != null &&
        (updated.side === "sell"
          ? price <= updated.trailingStopPrice + PRICE_EPSILON
          : price + PRICE_EPSILON >= updated.trailingStopPrice)
      ) {
        this.validateAndFillMarketOrder(draft, orderId, price, timestamp);
      }
      return;
    }

    if (order.triggeredAt != null) {
      if (this.isLimitMarketable(order.side, order.limitPrice ?? 0, price)) {
        this.validateAndFillLimitOrder(draft, order.id, price, timestamp);
      }
      return;
    }

    if (!crossesFixedTrigger(order, price)) return;
    if (orderTypeIsMarketLike(order.type)) {
      this.validateAndFillMarketOrder(draft, order.id, price, timestamp);
      return;
    }

    this.patchOrder(draft, order.id, { triggeredAt: timestamp, updatedAt: timestamp });
    // Local post-only-like semantics: a limit activated by this very tick must
    // rest rather than consume contemporaneous liquidity. Non-post-only local
    // fills are still only approximate because no order book depth is modeled.
    if (
      !order.postOnly &&
      this.isLimitMarketable(order.side, order.limitPrice ?? 0, price)
    ) {
      this.validateAndFillLimitOrder(draft, order.id, price, timestamp);
    }
  }

  private processOrderAtCandle(
    draft: PaperTradingStateDraft,
    orderId: string,
    candle: Required<CandleInput>,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open" || !this.isOrderWorking(draft, order)) return;
    if (candle.timestamp < orderActivityTime(order)) return;

    if (order.type === "trailing-stop-market") {
      this.processTrailingCandle(draft, order.id, candle);
      return;
    }

    if (order.type === "limit") {
      this.processRestingLimitCandle(draft, order.id, candle);
      return;
    }

    if (order.triggeredAt != null) {
      if (candle.timestamp >= order.triggeredAt) {
        this.processRestingLimitCandle(draft, order.id, candle);
      }
      return;
    }

    if (!candleCrossesFixedTrigger(order, candle)) return;
    if (orderTypeIsMarketLike(order.type)) {
      const direction = fixedTriggerDirection(order);
      const reference = gapAwareReferencePrice(
        direction ?? (order.side === "buy" ? "up" : "down"),
        order.triggerPrice ?? candle.close,
        candle.open,
      );
      this.validateAndFillMarketOrder(draft, order.id, reference, candle.timestamp);
      return;
    }

    // OHLC bars do not expose whether the limit touch occurred after the stop
    // trigger inside the same bar. Activation is therefore deferred to the next
    // chronological candle or an exact price update rather than guessed.
    this.patchOrder(draft, order.id, {
      triggeredAt: candle.timestamp,
      updatedAt: candle.timestamp,
    });
  }

  private processRestingLimitCandle(
    draft: PaperTradingStateDraft,
    orderId: string,
    candle: Required<CandleInput>,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open" || order.limitPrice == null) return;
    const activeAt = Math.max(orderActivityTime(order), order.triggeredAt ?? 0);
    if (candle.timestamp < activeAt) return;

    const triggered =
      order.side === "buy"
        ? candle.low <= order.limitPrice + PRICE_EPSILON
        : candle.high + PRICE_EPSILON >= order.limitPrice;
    if (!triggered) return;

    const fillPrice =
      order.side === "buy"
        ? Math.min(order.limitPrice, candle.open)
        : Math.max(order.limitPrice, candle.open);
    this.validateAndFillLimitOrder(draft, order.id, fillPrice, candle.timestamp);
  }

  private processTrailingCandle(
    draft: PaperTradingStateDraft,
    orderId: string,
    candle: Required<CandleInput>,
  ): void {
    let order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open") return;

    if (order.trailingReferencePrice == null || order.trailingStopPrice == null) {
      const stop = calculateTrailingStopPrice(
        order.side,
        candle.open,
        order.trailingAmount,
        order.trailingPercent,
      );
      this.patchOrder(draft, order.id, {
        trailingReferencePrice: candle.open,
        trailingStopPrice: stop,
        updatedAt: candle.timestamp,
      });
      order = draft.orders.find((candidate) => candidate.id === orderId);
      if (!order) return;
    }

    const stop = order.trailingStopPrice;
    if (stop != null) {
      const triggers =
        order.side === "sell"
          ? candle.low <= stop + PRICE_EPSILON
          : candle.high + PRICE_EPSILON >= stop;
      if (triggers) {
        const direction: TriggerDirection = order.side === "sell" ? "down" : "up";
        const reference = gapAwareReferencePrice(direction, stop, candle.open);
        this.validateAndFillMarketOrder(draft, order.id, reference, candle.timestamp);
        return;
      }
    }

    // Conservative OHLC trailing: adverse extremes are tested against the stop
    // known before the bar. Only if no trigger occurs do we ratchet using the
    // favorable extreme. This avoids assuming favorable-then-adverse intra-bar
    // ordering that candles cannot prove.
    const favorable = order.side === "sell" ? candle.high : candle.low;
    const improves =
      order.side === "sell"
        ? favorable > (order.trailingReferencePrice ?? favorable) + PRICE_EPSILON
        : favorable + PRICE_EPSILON < (order.trailingReferencePrice ?? favorable);
    if (!improves) return;

    const nextStop = calculateTrailingStopPrice(
      order.side,
      favorable,
      order.trailingAmount,
      order.trailingPercent,
    );
    this.patchOrder(draft, order.id, {
      trailingReferencePrice: favorable,
      trailingStopPrice: nextStop,
      updatedAt: candle.timestamp,
    });
  }

  private updateTrailingAtPrice(
    draft: PaperTradingStateDraft,
    orderId: string,
    price: number,
    timestamp: number,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open") return;

    if (order.trailingReferencePrice == null || order.trailingStopPrice == null) {
      this.patchOrder(draft, orderId, {
        trailingReferencePrice: price,
        trailingStopPrice: calculateTrailingStopPrice(
          order.side,
          price,
          order.trailingAmount,
          order.trailingPercent,
        ),
        updatedAt: timestamp,
      });
      return;
    }

    const improves =
      order.side === "sell"
        ? price > order.trailingReferencePrice + PRICE_EPSILON
        : price + PRICE_EPSILON < order.trailingReferencePrice;
    if (!improves) return;

    this.patchOrder(draft, orderId, {
      trailingReferencePrice: price,
      trailingStopPrice: calculateTrailingStopPrice(
        order.side,
        price,
        order.trailingAmount,
        order.trailingPercent,
      ),
      updatedAt: timestamp,
    });
  }

  private validateAndFillMarketOrder(
    draft: PaperTradingStateDraft,
    orderId: string,
    referencePrice: number,
    timestamp: number,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open") return;
    const issues = this.validateOrderForState(
      draft,
      this.orderToInput(order),
      referencePrice,
      "trigger",
    );
    if (issues.length > 0) {
      this.rejectOrder(draft, orderId, issues, timestamp);
      return;
    }
    this.applyFill(
      draft,
      orderId,
      this.marketExecutionPrice(order.side, referencePrice),
      timestamp,
    );
  }

  private validateAndFillLimitOrder(
    draft: PaperTradingStateDraft,
    orderId: string,
    fillPrice: number,
    timestamp: number,
  ): void {
    const order = draft.orders.find((candidate) => candidate.id === orderId);
    if (!order || order.status !== "open") return;
    const issues = this.validateOrderForState(
      draft,
      this.orderToInput(order),
      fillPrice,
      "trigger",
    );
    if (issues.length > 0) {
      this.rejectOrder(draft, orderId, issues, timestamp);
      return;
    }
    this.applyFill(draft, orderId, fillPrice, timestamp);
  }

  private isOrderWorking(
    state: { readonly orders: readonly PaperTradingOrder[] },
    order: PaperTradingOrder,
  ): boolean {
    if (!order.parentOrderId) return true;
    if (order.workingAt != null) return true;
    const parent = state.orders.find((candidate) => candidate.id === order.parentOrderId);
    return parent?.status === "filled";
  }

  private patchOrder(
    draft: PaperTradingStateDraft,
    orderId: string,
    patch: Partial<PaperTradingOrder>,
  ): void {
    const index = draft.orders.findIndex((order) => order.id === orderId);
    if (index < 0) return;
    draft.orders[index] = { ...draft.orders[index], ...patch };
  }

  private applyFill(
    draft: PaperTradingStateDraft,
    orderId: string,
    fillPrice: number,
    timestamp: number,
  ): void {
    const orderIndex = draft.orders.findIndex((order) => order.id === orderId);
    const order = draft.orders[orderIndex];
    if (!order || order.status !== "open") {
      throw new Error(`Order ${orderId} is not open and cannot be filled.`);
    }

    const quantity = order.quantity;
    const notional = quantity * fillPrice;
    const totalFee = normalizeAmount(notional * this.config.feeRate);
    const orderDirection = order.side === "buy" ? "long" : "short";
    const positionIndex = draft.positions.findIndex(
      (position) => position.symbol === order.symbol,
    );
    const existing = positionIndex >= 0 ? draft.positions[positionIndex] : null;

    let cashDelta = -totalFee;
    let grossRealizedDelta = 0;
    let netRealizedDelta = 0;
    let positionEffect: PaperPositionEffect = "open";

    if (!existing || existing.side === orderDirection) {
      const marginDebit =
        orderDirection === "short" ? notional * this.config.initialMarginRate : 0;
      cashDelta -= orderDirection === "long" ? notional : marginDebit;

      if (!existing) {
        const position: PaperPosition = {
          id: this.nextId("pos"),
          symbol: order.symbol,
          side: orderDirection,
          quantity,
          averageEntryPrice: fillPrice,
          openEntryFees: totalFee,
          lifetimeFees: totalFee,
          grossRealizedPnl: 0,
          netRealizedPnl: 0,
          marginReserved: normalizeAmount(marginDebit),
          openedAt: timestamp,
          updatedAt: timestamp,
        };
        draft.positions.push(position);
        draft.positionHistory.push({
          id: this.nextId("evt"),
          positionId: position.id,
          symbol: order.symbol,
          type: "opened",
          timestamp,
          price: fillPrice,
          quantity,
          quantityBefore: 0,
          quantityAfter: quantity,
          fee: totalFee,
          realizedPnlDelta: 0,
        });
      } else {
        const newQuantity = existing.quantity + quantity;
        const averageEntryPrice =
          (existing.averageEntryPrice * existing.quantity + fillPrice * quantity) /
          newQuantity;
        const updated: PaperPosition = {
          ...existing,
          quantity: newQuantity,
          averageEntryPrice,
          openEntryFees: normalizeAmount(existing.openEntryFees + totalFee),
          lifetimeFees: normalizeAmount(existing.lifetimeFees + totalFee),
          marginReserved: normalizeAmount(existing.marginReserved + marginDebit),
          updatedAt: timestamp,
        };
        draft.positions[positionIndex] = updated;
        draft.positionHistory.push({
          id: this.nextId("evt"),
          positionId: existing.id,
          symbol: order.symbol,
          type: "increased",
          timestamp,
          price: fillPrice,
          quantity,
          quantityBefore: existing.quantity,
          quantityAfter: newQuantity,
          fee: totalFee,
          realizedPnlDelta: 0,
        });
        positionEffect = "increase";
      }
    } else {
      const closeQuantity = Math.min(existing.quantity, quantity);
      const openQuantity = quantity - closeQuantity;
      const closeFraction = closeQuantity / existing.quantity;
      const closeFee = totalFee * (closeQuantity / quantity);
      const openFee = totalFee - closeFee;
      const marginRelease =
        existing.side === "short" ? existing.marginReserved * closeFraction : 0;
      const grossRealized =
        existing.side === "long"
          ? (fillPrice - existing.averageEntryPrice) * closeQuantity
          : (existing.averageEntryPrice - fillPrice) * closeQuantity;
      const allocatedEntryFees = existing.openEntryFees * closeFraction;
      const netRealized = grossRealized - allocatedEntryFees - closeFee;

      grossRealizedDelta = normalizeAmount(grossRealized);
      netRealizedDelta = normalizeAmount(netRealized);
      cashDelta +=
        existing.side === "long"
          ? closeQuantity * fillPrice
          : marginRelease + grossRealized;

      if (closeQuantity + PRICE_EPSILON < existing.quantity) {
        const remainingQuantity = existing.quantity - closeQuantity;
        const updated: PaperPosition = {
          ...existing,
          quantity: remainingQuantity,
          openEntryFees: normalizeAmount(
            existing.openEntryFees - allocatedEntryFees,
          ),
          lifetimeFees: normalizeAmount(existing.lifetimeFees + closeFee),
          grossRealizedPnl: normalizeAmount(
            existing.grossRealizedPnl + grossRealized,
          ),
          netRealizedPnl: normalizeAmount(existing.netRealizedPnl + netRealized),
          marginReserved: normalizeAmount(existing.marginReserved - marginRelease),
          updatedAt: timestamp,
        };
        draft.positions[positionIndex] = updated;
        draft.positionHistory.push({
          id: this.nextId("evt"),
          positionId: existing.id,
          symbol: order.symbol,
          type: "reduced",
          timestamp,
          price: fillPrice,
          quantity: closeQuantity,
          quantityBefore: existing.quantity,
          quantityAfter: remainingQuantity,
          fee: normalizeAmount(closeFee),
          realizedPnlDelta: netRealizedDelta,
        });
        positionEffect = "reduce";
      } else {
        draft.positions.splice(positionIndex, 1);
        draft.positionHistory.push({
          id: this.nextId("evt"),
          positionId: existing.id,
          symbol: order.symbol,
          type: "closed",
          timestamp,
          price: fillPrice,
          quantity: closeQuantity,
          quantityBefore: existing.quantity,
          quantityAfter: 0,
          fee: normalizeAmount(closeFee),
          realizedPnlDelta: netRealizedDelta,
        });
        positionEffect = openQuantity > PRICE_EPSILON ? "reverse" : "close";
      }

      if (openQuantity > PRICE_EPSILON) {
        const openNotional = openQuantity * fillPrice;
        const marginDebit =
          orderDirection === "short" ? openNotional * this.config.initialMarginRate : 0;
        cashDelta -= orderDirection === "long" ? openNotional : marginDebit;
        const position: PaperPosition = {
          id: this.nextId("pos"),
          symbol: order.symbol,
          side: orderDirection,
          quantity: openQuantity,
          averageEntryPrice: fillPrice,
          openEntryFees: normalizeAmount(openFee),
          lifetimeFees: normalizeAmount(openFee),
          grossRealizedPnl: 0,
          netRealizedPnl: 0,
          marginReserved: normalizeAmount(marginDebit),
          openedAt: timestamp,
          updatedAt: timestamp,
        };
        draft.positions.push(position);
        draft.positionHistory.push({
          id: this.nextId("evt"),
          positionId: position.id,
          symbol: order.symbol,
          type: "opened",
          timestamp,
          price: fillPrice,
          quantity: openQuantity,
          quantityBefore: 0,
          quantityAfter: openQuantity,
          fee: normalizeAmount(openFee),
          realizedPnlDelta: 0,
        });
      }
    }

    draft.cashBalance = normalizeAmount(draft.cashBalance + cashDelta);
    if (Math.abs(draft.cashBalance) < PRICE_EPSILON) draft.cashBalance = 0;
    if (draft.cashBalance < -PRICE_EPSILON) {
      throw new Error("Order fill would make free cash negative.");
    }

    draft.realizedPnl = normalizeAmount(draft.realizedPnl + netRealizedDelta);
    draft.totalFees = normalizeAmount(draft.totalFees + totalFee);
    draft.trades.push({
      id: this.nextId("trd"),
      orderId,
      symbol: order.symbol,
      side: order.side,
      quantity,
      price: fillPrice,
      notional: normalizeAmount(notional),
      fee: totalFee,
      timestamp,
      positionEffect,
      grossRealizedPnl: grossRealizedDelta,
      realizedPnl: netRealizedDelta,
    });
    draft.orders[orderIndex] = {
      ...order,
      status: "filled",
      updatedAt: timestamp,
      filledAt: timestamp,
      filledQuantity: quantity,
      averageFillPrice: fillPrice,
      fee: totalFee,
    };
    this.handleTerminalOrderEffects(draft, orderId, "filled", timestamp);
  }

  private rejectOrder(
    draft: PaperTradingStateDraft,
    orderId: string,
    issues: readonly PaperTradingValidationIssue[],
    timestamp: number,
  ): void {
    const index = draft.orders.findIndex((order) => order.id === orderId);
    if (index < 0 || draft.orders[index].status !== "open") return;
    draft.orders[index] = {
      ...draft.orders[index],
      status: "rejected",
      updatedAt: timestamp,
      rejectionReason: issues.map((issue) => issue.message).join(" "),
    };
    this.handleTerminalOrderEffects(draft, orderId, "rejected", timestamp);
  }

  private handleTerminalOrderEffects(
    draft: PaperTradingStateDraft,
    orderId: string,
    status: "filled" | "cancelled" | "rejected",
    timestamp: number,
  ): void {
    const terminalOrder = draft.orders.find((order) => order.id === orderId);
    if (!terminalOrder) return;

    if (status === "filled") {
      for (const child of draft.orders) {
        if (
          child.status === "open" &&
          child.parentOrderId === orderId &&
          child.workingAt == null
        ) {
          this.patchOrder(draft, child.id, { workingAt: timestamp, updatedAt: timestamp });
        }
      }
    }

    const cancellationIds: string[] = [];
    if (status !== "filled") {
      cancellationIds.push(
        ...draft.orders
          .filter((order) => order.status === "open" && order.parentOrderId === orderId)
          .map((order) => order.id),
      );
    }
    if (terminalOrder.ocoGroupId) {
      cancellationIds.push(
        ...draft.orders
          .filter(
            (order) =>
              order.status === "open" &&
              order.id !== orderId &&
              order.ocoGroupId === terminalOrder.ocoGroupId,
          )
          .map((order) => order.id),
      );
    }
    this.cancelOrderCascade(draft, cancellationIds, timestamp);
  }

  private cancelOrderCascade(
    draft: PaperTradingStateDraft,
    initialOrderIds: readonly string[],
    timestamp: number,
  ): void {
    const queue = [...initialOrderIds];
    const seen = new Set<string>();

    while (queue.length > 0) {
      const orderId = queue.shift();
      if (!orderId || seen.has(orderId)) continue;
      seen.add(orderId);
      const order = draft.orders.find((candidate) => candidate.id === orderId);
      if (!order || order.status !== "open") continue;

      this.patchOrder(draft, orderId, { status: "cancelled", updatedAt: timestamp });
      for (const child of draft.orders) {
        if (child.status === "open" && child.parentOrderId === orderId) queue.push(child.id);
      }
      if (order.ocoGroupId) {
        for (const sibling of draft.orders) {
          if (
            sibling.status === "open" &&
            sibling.id !== orderId &&
            sibling.ocoGroupId === order.ocoGroupId
          ) {
            queue.push(sibling.id);
          }
        }
      }
    }
  }

  private commit(next: PaperTradingState): void {
    this.state = next;
    try {
      this.persistence?.save(this.state);
    } catch {
      // Persistence is best-effort; account state remains authoritative in memory.
    }
    for (const listener of this.listeners) listener();
  }

  private normalizeOrderInput(input: PaperOrderInput): PaperOrderInput {
    const symbol = input.symbol.trim().toUpperCase();
    const ocoGroupId = input.ocoGroupId?.trim() || undefined;
    const parentOrderId = input.parentOrderId?.trim() || undefined;
    return {
      ...input,
      symbol,
      ocoGroupId,
      parentOrderId,
    } as PaperOrderInput;
  }

  private marketExecutionPrice(side: "buy" | "sell", marketPrice: number): number {
    return normalizePrice(
      side === "buy"
        ? marketPrice * (1 + this.config.slippageRate)
        : marketPrice * (1 - this.config.slippageRate),
    );
  }

  private isLimitMarketable(
    side: "buy" | "sell",
    limitPrice: number,
    marketPrice: number,
  ): boolean {
    return side === "buy"
      ? marketPrice <= limitPrice + PRICE_EPSILON
      : marketPrice + PRICE_EPSILON >= limitPrice;
  }

  private orderToInput(order: PaperTradingOrder): PaperOrderInput {
    const common = {
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      reduceOnly: order.reduceOnly,
      postOnly: order.postOnly,
      ocoGroupId: order.ocoGroupId,
      parentOrderId: order.parentOrderId,
    };
    switch (order.type) {
      case "market":
        return { ...common, type: "market" };
      case "limit":
        return { ...common, type: "limit", limitPrice: order.limitPrice ?? 0 };
      case "stop-market":
        return { ...common, type: "stop-market", triggerPrice: order.triggerPrice ?? 0 };
      case "stop-limit":
        return {
          ...common,
          type: "stop-limit",
          triggerPrice: order.triggerPrice ?? 0,
          limitPrice: order.limitPrice ?? 0,
        };
      case "take-profit-market":
        return {
          ...common,
          type: "take-profit-market",
          triggerPrice: order.triggerPrice ?? 0,
        };
      case "take-profit-limit":
        return {
          ...common,
          type: "take-profit-limit",
          triggerPrice: order.triggerPrice ?? 0,
          limitPrice: order.limitPrice ?? 0,
        };
      case "trailing-stop-market":
        return {
          ...common,
          type: "trailing-stop-market",
          trailingAmount: order.trailingAmount,
          trailingPercent: order.trailingPercent,
        };
    }
  }

  private assertSymbolAndPrice(symbol: string, price: number): void {
    if (!symbol) throw new Error("Symbol is required.");
    if (!isPositiveFinite(price)) {
      throw new Error("Price must be a positive finite number.");
    }
  }

  private nextId(prefix: string): string {
    return `${prefix}_${this.idFactory()}`;
  }
}

export function createPaperTradingEngine(
  options: PaperTradingEngineOptions = {},
): PaperTradingEngine {
  return new PaperTradingEngine(options);
}
