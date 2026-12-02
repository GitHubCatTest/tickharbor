import {
  calculatePaperAccountSummary,
  createPositionView,
} from "./accounting";
import {
  clonePaperTradingState,
  isPaperTradingState,
} from "./persistence";
import type {
  PaperAccountSummary,
  PaperOrderInput,
  PaperPosition,
  PaperPositionEffect,
  PaperPositionHistoryEntry,
  PaperPositionView,
  PaperTradingConfig,
  PaperTradingEngineOptions,
  PaperTradingOrder,
  PaperTradingPersistenceAdapter,
  PaperTradingState,
  PaperTradingValidationIssue,
  PaperTrade,
} from "./types";
import {
  calculateFillImpact,
  isPositiveFinite,
  normalizeAmount,
  normalizePrice,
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

interface PaperTradingStateDraft {
  version: 1;
  initialCashBalance: number;
  cashBalance: number;
  realizedPnl: number;
  totalFees: number;
  orders: PaperTradingOrder[];
  positions: PaperPosition[];
  positionHistory: PaperPositionHistoryEntry[];
  trades: PaperTrade[];
  marketPrices: Record<string, number>;
  createdAt: number;
  updatedAt: number;
}

function stateToDraft(state: PaperTradingState): PaperTradingStateDraft {
  return {
    version: 1,
    initialCashBalance: state.initialCashBalance,
    cashBalance: state.cashBalance,
    realizedPnl: state.realizedPnl,
    totalFees: state.totalFees,
    orders: state.orders.map((order) => ({ ...order })),
    positions: state.positions.map((position) => ({ ...position })),
    positionHistory: state.positionHistory.map((entry) => ({ ...entry })),
    trades: state.trades.map((trade) => ({ ...trade })),
    marketPrices: { ...state.marketPrices },
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
  };
}

function createInitialState(initialCash: number, timestamp: number): PaperTradingState {
  return {
    version: 1,
    initialCashBalance: initialCash,
    cashBalance: initialCash,
    realizedPnl: 0,
    totalFees: 0,
    orders: [],
    positions: [],
    positionHistory: [],
    trades: [],
    marketPrices: {},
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
 * - resting limit orders do not escrow cash. Each trigger is revalidated
 *   against current free cash and rejected if the account can no longer fund it;
 * - there is no liquidation engine. Orders that would push free cash negative
 *   are rejected by validation.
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

    let persisted: PaperTradingState | null = null;
    try {
      persisted = this.persistence?.load() ?? null;
    } catch {
      persisted = null;
    }

    if (persisted && isPaperTradingState(persisted)) {
      this.state = clonePaperTradingState(persisted);
    } else if (options.initialState && isPaperTradingState(options.initialState)) {
      this.state = clonePaperTradingState(options.initialState);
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
    const order: PaperTradingOrder = {
      id: this.nextId("ord"),
      symbol: input.symbol,
      side: input.side,
      type: input.type,
      quantity: input.quantity,
      limitPrice: input.type === "limit" ? input.limitPrice : undefined,
      status: "open",
      createdAt: timestamp,
      updatedAt: timestamp,
      filledQuantity: 0,
      fee: 0,
    };
    draft.orders.push(order);

    if (isPositiveFinite(marketPrice)) {
      draft.marketPrices[input.symbol] = marketPrice;
    }

    if (input.type === "market") {
      if (!isPositiveFinite(marketPrice)) {
        throw new PaperTradingError([
          { code: "market-price-required", message: "A market price is required." },
        ]);
      }
      const fillPrice = this.marketExecutionPrice(input.side, marketPrice);
      this.applyFill(draft, order.id, fillPrice, timestamp);
      draft.marketPrices[input.symbol] = marketPrice;
    } else if (
      isPositiveFinite(marketPrice) &&
      this.isLimitMarketable(input.side, input.limitPrice, marketPrice)
    ) {
      this.applyFill(draft, order.id, marketPrice, timestamp);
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
    const index = draft.orders.findIndex((order) => order.id === orderId);
    draft.orders[index] = {
      ...draft.orders[index],
      status: "cancelled",
      updatedAt: timestamp,
    };
    draft.updatedAt = timestamp;
    this.commit(draft);
    return draft.orders[index];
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
      },
      marketPrice,
      timestamp,
    );
  }

  /**
   * Mark a symbol and fill resting limits that the price touches. Buy limits
   * fill at or below their limit; sell limits fill at or above theirs.
   */
  processPriceUpdate(
    symbol: string,
    price: number,
    timestamp = this.now(),
  ): PaperTradingOrder[] {
    const normalizedSymbol = symbol.trim().toUpperCase();
    this.assertSymbolAndPrice(normalizedSymbol, price);

    const triggeredIds = this.state.orders
      .filter(
        (order) =>
          order.status === "open" &&
          order.symbol === normalizedSymbol &&
          this.isLimitMarketable(order.side, order.limitPrice ?? 0, price),
      )
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((order) => order.id);

    if (
      triggeredIds.length === 0 &&
      this.state.marketPrices[normalizedSymbol] === price
    ) {
      return [];
    }

    const draft = stateToDraft(this.state);
    const filled: PaperTradingOrder[] = [];
    for (const orderId of triggeredIds) {
      const order = draft.orders.find((candidate) => candidate.id === orderId);
      if (!order || order.status !== "open") continue;
      const input = this.orderToInput(order);
      const issues = this.validateOrderForState(draft, input, price);
      if (issues.length > 0) {
        this.rejectOrder(draft, orderId, issues, timestamp);
      } else {
        this.applyFill(draft, orderId, price, timestamp);
        const filledOrder = draft.orders.find((candidate) => candidate.id === orderId);
        if (filledOrder) filled.push({ ...filledOrder });
      }
    }

    draft.marketPrices[normalizedSymbol] = price;
    draft.updatedAt = timestamp;
    this.commit(draft);
    return filled;
  }

  /**
   * Fill resting limits from an OHLC candle. If the open gaps through a limit,
   * the open is used as the better executable price; otherwise the limit price
   * is used. Candle path ambiguity inside the bar is intentionally not guessed.
   */
  processCandle(
    symbol: string,
    candle: {
      timestamp?: number;
      open: number;
      high: number;
      low: number;
      close: number;
    },
  ): PaperTradingOrder[] {
    const normalizedSymbol = symbol.trim().toUpperCase();
    this.assertSymbolAndPrice(normalizedSymbol, candle.close);
    if (
      !isPositiveFinite(candle.open) ||
      !isPositiveFinite(candle.high) ||
      !isPositiveFinite(candle.low) ||
      candle.high + PRICE_EPSILON < candle.low
    ) {
      throw new Error("Candle open/high/low/close must be positive and consistent.");
    }
    const timestamp = candle.timestamp ?? this.now();

    const candidates = this.state.orders
      .filter((order) => order.status === "open" && order.symbol === normalizedSymbol)
      .sort((a, b) => a.createdAt - b.createdAt);
    const draft = stateToDraft(this.state);
    const filled: PaperTradingOrder[] = [];

    for (const candidate of candidates) {
      const order = draft.orders.find((item) => item.id === candidate.id);
      if (!order || order.status !== "open" || order.limitPrice == null) continue;
      const triggered =
        order.side === "buy"
          ? candle.low <= order.limitPrice + PRICE_EPSILON
          : candle.high + PRICE_EPSILON >= order.limitPrice;
      if (!triggered) continue;

      const fillPrice =
        order.side === "buy"
          ? Math.min(order.limitPrice, candle.open)
          : Math.max(order.limitPrice, candle.open);
      const issues = this.validateOrderForState(
        draft,
        this.orderToInput(order),
        fillPrice,
      );
      if (issues.length > 0) {
        this.rejectOrder(draft, order.id, issues, timestamp);
      } else {
        this.applyFill(draft, order.id, fillPrice, timestamp);
        const filledOrder = draft.orders.find((item) => item.id === order.id);
        if (filledOrder) filled.push({ ...filledOrder });
      }
    }

    draft.marketPrices[normalizedSymbol] = candle.close;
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

  restore(state: PaperTradingState): void {
    if (!isPaperTradingState(state)) {
      throw new Error("Invalid paper trading state snapshot.");
    }
    this.commit(clonePaperTradingState(state));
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
  ): PaperTradingValidationIssue[] {
    const issues = validateOrderShape(input, this.config.minQuantity ?? 0);
    if (issues.length > 0) return issues;

    let validationPrice: number;
    if (input.type === "market") {
      if (marketPrice == null) {
        return [
          {
            code: "market-price-required",
            message: "A current market price is required for market orders.",
          },
        ];
      }
      if (!isPositiveFinite(marketPrice)) {
        return [
          {
            code: "invalid-price",
            message: "Market price must be a positive finite number.",
          },
        ];
      }
      validationPrice = normalizePrice(
        this.marketExecutionPrice(input.side, marketPrice),
      );
    } else {
      const useMarketablePrice =
        isPositiveFinite(marketPrice) &&
        this.isLimitMarketable(input.side, input.limitPrice, marketPrice);
      validationPrice = useMarketablePrice ? marketPrice : input.limitPrice;
    }

    const position =
      state.positions.find((candidate) => candidate.symbol === input.symbol) ?? null;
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

    return issues;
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
  }

  private rejectOrder(
    draft: PaperTradingStateDraft,
    orderId: string,
    issues: readonly PaperTradingValidationIssue[],
    timestamp: number,
  ): void {
    const index = draft.orders.findIndex((order) => order.id === orderId);
    if (index < 0) return;
    draft.orders[index] = {
      ...draft.orders[index],
      status: "rejected",
      updatedAt: timestamp,
      rejectionReason: issues.map((issue) => issue.message).join(" "),
    };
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
    return input.type === "market"
      ? { ...input, symbol }
      : { ...input, symbol };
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
    return order.type === "market"
      ? {
          type: "market",
          symbol: order.symbol,
          side: order.side,
          quantity: order.quantity,
        }
      : {
          type: "limit",
          symbol: order.symbol,
          side: order.side,
          quantity: order.quantity,
          limitPrice: order.limitPrice ?? 0,
        };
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
