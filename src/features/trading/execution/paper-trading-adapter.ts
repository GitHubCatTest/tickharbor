import type { PaperTradingEngine, PaperTradingOrder, PaperTradingState } from "../engine";
import type {
  ExecutionAccountSnapshot,
  ExecutionCapabilities,
  ExecutionCandleInput,
  ExecutionEvent,
  ExecutionEventCause,
  ExecutionEventPayload,
  ExecutionEventSink,
  ExecutionOrderModifyPatch,
  ExecutionOrderRequest,
  ExecutionOrderSnapshot,
  ExecutionOrderUpdateKind,
  ExecutionPositionSnapshot,
  ExecutionPositionUpdateKind,
  ExecutionRequestContext,
  ExecutionTradeSnapshot,
  ExecutionValidationIssue,
  TradingAdapter,
  TradingAdapterDescriptor,
} from "./types";

export const PAPER_TRADING_ADAPTER_CAPABILITIES: ExecutionCapabilities = {
  marketOrders: true,
  limitOrders: true,
  stopOrders: true,
  takeProfitOrders: true,
  trailingStopOrders: true,
  reduceOnlyValidation: true,
  postOnlyValidation: true,
  parentChildOrders: true,
  ocoOrders: true,
  cancelOrder: true,
  modifyOrder: true,
  cancelReplaceOrder: false,
  orderEvents: true,
  positionEvents: true,
  accountSnapshots: true,
  marketDataProcessing: true,
  candleProcessing: true,
};

function copyOrder(order: PaperTradingOrder): ExecutionOrderSnapshot {
  return { ...order };
}

function copyPosition(position: ExecutionPositionSnapshot): ExecutionPositionSnapshot {
  return { ...position };
}

function copyTrade(trade: ExecutionTradeSnapshot): ExecutionTradeSnapshot {
  return { ...trade };
}

function flatRecordsEqual(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key]) return false;
  }
  return true;
}

function orderArraysHavePrefix(
  before: readonly { id: string }[],
  after: readonly { id: string }[],
): boolean {
  return before.length <= after.length && before.every((entry, index) => after[index]?.id === entry.id);
}

type ExecutionOrderEventPayload = Extract<ExecutionEventPayload, { type: "order" }>;
type ExecutionPositionEventPayload = Extract<ExecutionEventPayload, { type: "position" }>;
type ExecutionTradeEventPayload = Extract<ExecutionEventPayload, { type: "trade" }>;

function acceptedOrderSnapshot(order: ExecutionOrderSnapshot): ExecutionOrderSnapshot {
  return {
    ...order,
    status: "open",
    updatedAt: order.createdAt,
    filledAt: undefined,
    filledQuantity: 0,
    averageFillPrice: undefined,
    fee: 0,
    rejectionReason: undefined,
  };
}

export interface PaperTradingAdapterOptions {
  readonly id?: string;
  readonly name?: string;
  readonly now?: () => number;
}

export class PaperTradingAdapter implements TradingAdapter {
  readonly descriptor: TradingAdapterDescriptor;
  readonly capabilities = PAPER_TRADING_ADAPTER_CAPABILITIES;

  private readonly sinks = new Set<ExecutionEventSink>();
  private readonly now: () => number;
  private lastState: PaperTradingState;
  private sequence = 0;
  private operationDepth = 0;
  private readonly unsubscribeEngine: () => void;

  constructor(
    private readonly engine: PaperTradingEngine,
    options: PaperTradingAdapterOptions = {},
  ) {
    this.descriptor = {
      id: options.id ?? "tickharbor-paper",
      name: options.name ?? "TickHarbor Paper",
      venue: "paper",
      liveOrderRouting: false,
    };
    this.now = options.now ?? (() => Date.now());
    this.lastState = engine.getState();
    this.unsubscribeEngine = engine.subscribe(() => {
      if (this.operationDepth > 0) return;
      this.publishDiff({ operation: "external" });
    });
  }

  connect(sink: ExecutionEventSink): () => void {
    this.sinks.add(sink);
    const cause: ExecutionEventCause = { operation: "snapshot" };
    this.emit({
      type: "account",
      account: this.getAccountSnapshot(),
      cause,
    });
    for (const position of this.lastState.positions) {
      this.emit({
        type: "position",
        kind: "snapshot",
        position: copyPosition(position),
        cause,
      });
    }
    for (const order of this.lastState.orders.filter((candidate) => candidate.status === "open")) {
      this.emit({
        type: "order",
        kind: "snapshot",
        order: copyOrder(order),
        cause,
      });
    }
    return () => {
      this.sinks.delete(sink);
    };
  }

  validateOrder(
    request: ExecutionOrderRequest,
    context: ExecutionRequestContext = {},
  ): readonly ExecutionValidationIssue[] {
    return this.engine.validateOrder(request, context.markPrice);
  }

  getAccountSnapshot(
    markPriceOverrides: Readonly<Record<string, number>> = {},
  ): ExecutionAccountSnapshot {
    const summary = this.engine.getAccountSummary(markPriceOverrides);
    const state = this.engine.getState();
    return {
      adapterId: this.descriptor.id,
      venue: this.descriptor.venue,
      asOf: state.updatedAt,
      initialCashBalance: summary.initialCashBalance,
      cashBalance: summary.cashBalance,
      equity: summary.equity,
      totalProfitLoss: summary.totalProfitLoss,
      totalReturnPct: summary.totalReturnPct,
      realizedPnl: summary.realizedPnl,
      unrealizedPnl: summary.unrealizedPnl,
      totalFees: summary.totalFees,
      reservedMargin: summary.reservedMargin,
      longMarketValue: summary.longMarketValue,
      grossExposure: summary.grossExposure,
      openPositionsCount: summary.openPositionsCount,
      openOrdersCount: summary.openOrdersCount,
      marketPrices: { ...state.marketPrices },
      positions: state.positions.map(copyPosition),
      openOrders: state.orders
        .filter((order) => order.status === "open")
        .map(copyOrder),
    };
  }

  listOrders(symbol?: string): readonly ExecutionOrderSnapshot[] {
    const normalized = symbol?.trim().toUpperCase();
    return this.engine
      .getOrderHistory()
      .filter((order) => !normalized || order.symbol === normalized)
      .map(copyOrder);
  }

  listPositions(): readonly ExecutionPositionSnapshot[] {
    return this.engine.getState().positions.map(copyPosition);
  }

  listTrades(symbol?: string): readonly ExecutionTradeSnapshot[] {
    const normalized = symbol?.trim().toUpperCase();
    return this.engine
      .getTrades()
      .filter((trade) => !normalized || trade.symbol === normalized)
      .map(copyTrade);
  }

  async submitOrder(
    request: ExecutionOrderRequest,
    context: ExecutionRequestContext = {},
  ): Promise<ExecutionOrderSnapshot> {
    const order = this.runWithCause(
      { operation: "submit", source: context.source },
      () => this.engine.submitOrder(request, context.markPrice, context.timestamp ?? this.now()),
      (result) => ({
        operation: "submit" as const,
        orderId: result.id,
        symbol: result.symbol,
        source: context.source,
      }),
    );
    return copyOrder(order);
  }

  async cancelOrder(
    orderId: string,
    context: ExecutionRequestContext = {},
  ): Promise<ExecutionOrderSnapshot> {
    const order = this.runWithCause(
      { operation: "cancel", orderId, source: context.source },
      () => this.engine.cancelOrder(orderId, context.timestamp ?? this.now()),
    );
    return copyOrder(order);
  }

  async modifyOrder(
    orderId: string,
    patch: ExecutionOrderModifyPatch,
    context: ExecutionRequestContext = {},
  ): Promise<ExecutionOrderSnapshot> {
    const order = this.runWithCause(
      { operation: "modify", orderId, source: context.source },
      () =>
        this.engine.modifyOrder(
          orderId,
          patch,
          context.markPrice,
          context.timestamp ?? this.now(),
        ),
    );
    return copyOrder(order);
  }

  async processMarketPrice(
    symbol: string,
    price: number,
    context: ExecutionRequestContext = {},
  ): Promise<readonly ExecutionOrderSnapshot[]> {
    const filled = this.runWithCause(
      {
        operation: "market-data",
        symbol: symbol.trim().toUpperCase(),
        price,
        source: context.source,
      },
      () =>
        this.engine.processPriceUpdate(
          symbol,
          price,
          context.timestamp ?? this.now(),
        ),
    );
    return filled.map(copyOrder);
  }

  async processCandle(
    symbol: string,
    candle: ExecutionCandleInput,
    context: ExecutionRequestContext = {},
  ): Promise<readonly ExecutionOrderSnapshot[]> {
    const filled = this.runWithCause(
      {
        operation: "market-data",
        symbol: symbol.trim().toUpperCase(),
        price: candle.close,
        source: context.source,
      },
      () =>
        this.engine.processCandle(symbol, {
          ...candle,
          timestamp: candle.timestamp ?? context.timestamp ?? this.now(),
        }),
    );
    return filled.map(copyOrder);
  }

  async resetAccount(context: ExecutionRequestContext = {}): Promise<void> {
    this.runWithCause(
      { operation: "reset", source: context.source },
      () => this.engine.reset(context.timestamp ?? this.now()),
    );
  }

  dispose(): void {
    this.unsubscribeEngine();
    this.sinks.clear();
  }

  private runWithCause<T>(
    baseCause: ExecutionEventCause,
    operation: () => T,
    enrichCause?: (result: T) => ExecutionEventCause,
  ): T {
    this.operationDepth += 1;
    let result: T | undefined;
    let completed = false;
    try {
      result = operation();
      completed = true;
      return result;
    } finally {
      this.operationDepth -= 1;
      const cause =
        completed && enrichCause && result !== undefined
          ? enrichCause(result)
          : baseCause;
      this.publishDiff(cause);
    }
  }

  private publishDiff(cause: ExecutionEventCause): void {
    const before = this.lastState;
    const after = this.engine.getState();
    if (before === after) return;
    this.lastState = after;

    const orderEvents = this.collectOrderDiffs(before, after, cause);
    const tradeEvents = this.collectTradeDiffs(before, after, cause);
    const inferredOrderId =
      cause.orderId ??
      (tradeEvents.length === 1 ? tradeEvents[0].trade.orderId : undefined);
    const effectCause =
      inferredOrderId && inferredOrderId !== cause.orderId
        ? { ...cause, orderId: inferredOrderId }
        : cause;
    const positionEvents = this.collectPositionDiffs(before, after, effectCause);

    const isEffectOrderEvent = (event: ExecutionOrderEventPayload): boolean =>
      event.kind === "activated" ||
      (event.kind === "cancelled" && cause.operation !== "cancel");
    for (const event of orderEvents.filter((candidate) => !isEffectOrderEvent(candidate))) {
      this.emit(event);
    }
    for (const event of positionEvents) this.emit(event);
    for (const event of tradeEvents) this.emit(event);
    for (const event of orderEvents.filter(isEffectOrderEvent)) this.emit(event);
    this.emit({
      type: "account",
      account: this.getAccountSnapshot(),
      cause: effectCause,
    });
  }

  private collectOrderDiffs(
    before: PaperTradingState,
    after: PaperTradingState,
    cause: ExecutionEventCause,
  ): ExecutionOrderEventPayload[] {
    const beforeById = new Map(before.orders.map((order) => [order.id, order]));
    const afterById = new Map(after.orders.map((order) => [order.id, order]));
    const updates: ExecutionOrderEventPayload[] = [];

    for (const removed of before.orders) {
      if (afterById.has(removed.id)) continue;
      const removedCopy = copyOrder(removed);
      updates.push(this.orderUpdate("removed", removedCopy, cause, copyOrder(removed)));
    }

    for (const order of after.orders) {
      const previous = beforeById.get(order.id);
      if (previous && flatRecordsEqual(previous, order)) continue;
      const current = copyOrder(order);
      if (!previous) {
        if (order.status === "open") {
          updates.push(this.orderUpdate("accepted", current, cause));
        } else {
          updates.push(this.orderUpdate("accepted", acceptedOrderSnapshot(current), cause));
          updates.push(this.orderUpdate(order.status, current, cause));
        }
        continue;
      }

      const previousCopy = copyOrder(previous);
      let kind: ExecutionOrderUpdateKind = "updated";
      if (previous.status !== order.status) {
        kind = order.status === "open" ? "updated" : order.status;
      } else if (previous.workingAt == null && order.workingAt != null) {
        kind = "activated";
      } else if (previous.triggeredAt == null && order.triggeredAt != null) {
        kind = "triggered";
      }
      updates.push(this.orderUpdate(kind, current, cause, previousCopy));
    }

    const rank = (update: ExecutionOrderEventPayload): number => {
      if (update.order.id === cause.orderId) return 0;
      if (update.kind === "accepted") return 1;
      if (update.kind === "filled") return 2;
      if (update.kind === "activated" || update.kind === "triggered" || update.kind === "updated") return 3;
      return 4;
    };
    return updates.sort((a, b) => rank(a) - rank(b));
  }

  private collectPositionDiffs(
    before: PaperTradingState,
    after: PaperTradingState,
    cause: ExecutionEventCause,
  ): ExecutionPositionEventPayload[] {
    const events: ExecutionPositionEventPayload[] = [];
    if (orderArraysHavePrefix(before.positionHistory, after.positionHistory)) {
      const entries = after.positionHistory.slice(before.positionHistory.length);
      for (const entry of entries) {
        const current = after.positions.find((position) => position.id === entry.positionId);
        const previous = before.positions.find((position) => position.id === entry.positionId);
        events.push({
          type: "position",
          kind: entry.type,
          position: current ? copyPosition(current) : null,
          previousPosition: previous ? copyPosition(previous) : undefined,
          historyEntryId: entry.id,
          cause,
        });
      }
      return events;
    }

    const afterById = new Map(after.positions.map((position) => [position.id, position]));
    for (const previous of before.positions) {
      if (!afterById.has(previous.id)) {
        events.push({
          type: "position",
          kind: "closed",
          position: null,
          previousPosition: copyPosition(previous),
          cause,
        });
      }
    }
    const beforeById = new Map(before.positions.map((position) => [position.id, position]));
    for (const current of after.positions) {
      const previous = beforeById.get(current.id);
      if (previous && flatRecordsEqual(previous, current)) continue;
      let kind: ExecutionPositionUpdateKind = "opened";
      if (previous) {
        kind = current.quantity > previous.quantity ? "increased" : "reduced";
      }
      events.push({
        type: "position",
        kind,
        position: copyPosition(current),
        previousPosition: previous ? copyPosition(previous) : undefined,
        cause,
      });
    }
    return events;
  }

  private collectTradeDiffs(
    before: PaperTradingState,
    after: PaperTradingState,
    cause: ExecutionEventCause,
  ): ExecutionTradeEventPayload[] {
    if (!orderArraysHavePrefix(before.trades, after.trades)) return [];
    return after.trades.slice(before.trades.length).map((trade) => ({
      type: "trade",
      trade: { ...trade },
      cause,
    }));
  }

  private orderUpdate(
    kind: ExecutionOrderUpdateKind,
    order: ExecutionOrderSnapshot,
    cause: ExecutionEventCause,
    previousOrder?: ExecutionOrderSnapshot,
  ): ExecutionOrderEventPayload {
    return {
      type: "order",
      kind,
      order,
      previousOrder,
      cause,
    };
  }

  private emit(event: ExecutionEventPayload): void {
    const sequenced = {
      ...event,
      sequence: ++this.sequence,
      at: this.now(),
      adapterId: this.descriptor.id,
      venue: this.descriptor.venue,
    } as ExecutionEvent;
    for (const sink of this.sinks) {
      try {
        sink.onExecutionEvent(sequenced);
      } catch {
      }
    }
  }
}

export function createPaperTradingAdapter(
  engine: PaperTradingEngine,
  options: PaperTradingAdapterOptions = {},
): PaperTradingAdapter {
  return new PaperTradingAdapter(engine, options);
}
