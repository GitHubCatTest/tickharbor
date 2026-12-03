export type TradingVenueKind = "paper" | "testnet";
export type ExecutionOrderSide = "buy" | "sell";
export type ExecutionOrderType =
  | "market"
  | "limit"
  | "stop-market"
  | "stop-limit"
  | "take-profit-market"
  | "take-profit-limit"
  | "trailing-stop-market";
export type ExecutionOrderStatus = "open" | "filled" | "cancelled" | "rejected";
export type ExecutionPositionSide = "long" | "short";

export interface TradingAdapterDescriptor {
  readonly id: string;
  readonly name: string;
  readonly venue: TradingVenueKind;
  readonly liveOrderRouting: false;
}

export interface ExecutionCapabilities {
  readonly marketOrders: boolean;
  readonly limitOrders: boolean;
  readonly stopOrders: boolean;
  readonly takeProfitOrders: boolean;
  readonly trailingStopOrders: boolean;
  readonly reduceOnlyValidation: boolean;
  readonly postOnlyValidation: boolean;
  readonly parentChildOrders: boolean;
  readonly ocoOrders: boolean;
  readonly cancelOrder: boolean;
  readonly modifyOrder: boolean;
  readonly cancelReplaceOrder: boolean;
  readonly orderEvents: boolean;
  readonly positionEvents: boolean;
  readonly accountSnapshots: boolean;
  readonly marketDataProcessing: boolean;
  readonly candleProcessing: boolean;
}

export interface ExecutionOrderRequestOptions {
  readonly reduceOnly?: boolean;
  readonly postOnly?: boolean;
  readonly ocoGroupId?: string;
  readonly parentOrderId?: string;
}

export interface MarketExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "market";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
}

export interface LimitExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "limit";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly limitPrice: number;
}

export interface StopMarketExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "stop-market";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly triggerPrice: number;
}

export interface StopLimitExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "stop-limit";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly triggerPrice: number;
  readonly limitPrice: number;
}

export interface TakeProfitMarketExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "take-profit-market";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly triggerPrice: number;
}

export interface TakeProfitLimitExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "take-profit-limit";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly triggerPrice: number;
  readonly limitPrice: number;
}

export interface TrailingStopMarketExecutionOrderRequest extends ExecutionOrderRequestOptions {
  readonly type: "trailing-stop-market";
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly trailingAmount?: number;
  readonly trailingPercent?: number;
}

export type ExecutionOrderRequest =
  | MarketExecutionOrderRequest
  | LimitExecutionOrderRequest
  | StopMarketExecutionOrderRequest
  | StopLimitExecutionOrderRequest
  | TakeProfitMarketExecutionOrderRequest
  | TakeProfitLimitExecutionOrderRequest
  | TrailingStopMarketExecutionOrderRequest;

export type ExecutionValidationIssueCode =
  | "invalid-symbol"
  | "invalid-quantity"
  | "invalid-price"
  | "invalid-trigger-price"
  | "invalid-trailing-offset"
  | "invalid-order-flag"
  | "invalid-oco-group"
  | "invalid-parent-order"
  | "market-price-required"
  | "insufficient-funds"
  | "shorting-disabled"
  | "reduce-only-violation"
  | "post-only-violation"
  | "max-order-notional-exceeded"
  | "max-position-notional-exceeded";

export interface ExecutionValidationIssue {
  readonly code: ExecutionValidationIssueCode;
  readonly message: string;
}

export interface ExecutionOrderSnapshot {
  readonly id: string;
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly type: ExecutionOrderType;
  readonly quantity: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingAmount?: number;
  readonly trailingPercent?: number;
  readonly trailingReferencePrice?: number;
  readonly trailingStopPrice?: number;
  readonly triggeredAt?: number;
  readonly workingAt?: number;
  readonly reduceOnly?: boolean;
  readonly postOnly?: boolean;
  readonly ocoGroupId?: string;
  readonly parentOrderId?: string;
  readonly status: ExecutionOrderStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly filledAt?: number;
  readonly filledQuantity: number;
  readonly averageFillPrice?: number;
  readonly fee: number;
  readonly rejectionReason?: string;
}

export interface ExecutionPositionSnapshot {
  readonly id: string;
  readonly symbol: string;
  readonly side: ExecutionPositionSide;
  readonly quantity: number;
  readonly averageEntryPrice: number;
  readonly openEntryFees: number;
  readonly lifetimeFees: number;
  readonly grossRealizedPnl: number;
  readonly netRealizedPnl: number;
  readonly marginReserved: number;
  readonly openedAt: number;
  readonly updatedAt: number;
}

export type ExecutionPositionEffect = "open" | "increase" | "reduce" | "close" | "reverse";

export interface ExecutionTradeSnapshot {
  readonly id: string;
  readonly orderId: string;
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly quantity: number;
  readonly price: number;
  readonly notional: number;
  readonly fee: number;
  readonly timestamp: number;
  readonly positionEffect: ExecutionPositionEffect;
  readonly grossRealizedPnl: number;
  readonly realizedPnl: number;
}

export interface ExecutionAccountSnapshot {
  readonly adapterId: string;
  readonly venue: TradingVenueKind;
  readonly asOf: number;
  readonly initialCashBalance: number;
  readonly cashBalance: number;
  readonly equity: number;
  readonly totalProfitLoss: number;
  readonly totalReturnPct: number;
  readonly realizedPnl: number;
  readonly unrealizedPnl: number;
  readonly totalFees: number;
  readonly reservedMargin: number;
  readonly longMarketValue: number;
  readonly grossExposure: number;
  readonly openPositionsCount: number;
  readonly openOrdersCount: number;
  readonly marketPrices: Readonly<Record<string, number>>;
  readonly positions: readonly ExecutionPositionSnapshot[];
  readonly openOrders: readonly ExecutionOrderSnapshot[];
}

export interface ExecutionCandleInput {
  readonly timestamp?: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

export interface ExecutionRequestContext {
  readonly markPrice?: number;
  readonly timestamp?: number;
  readonly source?: string;
}

export interface ExecutionOrderModifyPatch {
  readonly quantity?: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingAmount?: number | null;
  readonly trailingPercent?: number | null;
}

export type ExecutionEventOperation =
  | "snapshot"
  | "submit"
  | "cancel"
  | "modify"
  | "market-data"
  | "reset"
  | "restore"
  | "external";

export interface ExecutionEventCause {
  readonly operation: ExecutionEventOperation;
  readonly orderId?: string;
  readonly symbol?: string;
  readonly price?: number;
  readonly source?: string;
}

interface ExecutionEventBase {
  readonly sequence: number;
  readonly at: number;
  readonly adapterId: string;
  readonly venue: TradingVenueKind;
  readonly cause: ExecutionEventCause;
}

export type ExecutionOrderUpdateKind =
  | "snapshot"
  | "accepted"
  | "updated"
  | "activated"
  | "triggered"
  | "filled"
  | "cancelled"
  | "rejected"
  | "removed";

export interface ExecutionOrderUpdate extends ExecutionEventBase {
  readonly type: "order";
  readonly kind: ExecutionOrderUpdateKind;
  readonly order: ExecutionOrderSnapshot;
  readonly previousOrder?: ExecutionOrderSnapshot;
}

export type ExecutionPositionUpdateKind =
  | "snapshot"
  | "opened"
  | "increased"
  | "reduced"
  | "closed";

export interface ExecutionPositionUpdate extends ExecutionEventBase {
  readonly type: "position";
  readonly kind: ExecutionPositionUpdateKind;
  readonly position: ExecutionPositionSnapshot | null;
  readonly previousPosition?: ExecutionPositionSnapshot;
  readonly historyEntryId?: string;
}

export interface ExecutionTradeUpdate extends ExecutionEventBase {
  readonly type: "trade";
  readonly trade: ExecutionTradeSnapshot;
}

export interface ExecutionAccountUpdate extends ExecutionEventBase {
  readonly type: "account";
  readonly account: ExecutionAccountSnapshot;
}

export type ExecutionEvent =
  | ExecutionOrderUpdate
  | ExecutionPositionUpdate
  | ExecutionTradeUpdate
  | ExecutionAccountUpdate;

export type ExecutionEventPayload =
  | Omit<ExecutionOrderUpdate, "sequence" | "at" | "adapterId" | "venue">
  | Omit<ExecutionPositionUpdate, "sequence" | "at" | "adapterId" | "venue">
  | Omit<ExecutionTradeUpdate, "sequence" | "at" | "adapterId" | "venue">
  | Omit<ExecutionAccountUpdate, "sequence" | "at" | "adapterId" | "venue">;

export interface ExecutionEventSink {
  onExecutionEvent(event: ExecutionEvent): void;
}

export interface TradingAdapter {
  readonly descriptor: TradingAdapterDescriptor;
  readonly capabilities: ExecutionCapabilities;
  connect(sink: ExecutionEventSink): () => void;
  validateOrder(
    request: ExecutionOrderRequest,
    context?: ExecutionRequestContext,
  ): readonly ExecutionValidationIssue[];
  getAccountSnapshot(
    markPriceOverrides?: Readonly<Record<string, number>>,
  ): ExecutionAccountSnapshot;
  listOrders(symbol?: string): readonly ExecutionOrderSnapshot[];
  listPositions(): readonly ExecutionPositionSnapshot[];
  listTrades(symbol?: string): readonly ExecutionTradeSnapshot[];
  submitOrder(
    request: ExecutionOrderRequest,
    context?: ExecutionRequestContext,
  ): Promise<ExecutionOrderSnapshot>;
  cancelOrder(
    orderId: string,
    context?: ExecutionRequestContext,
  ): Promise<ExecutionOrderSnapshot>;
  modifyOrder(
    orderId: string,
    patch: ExecutionOrderModifyPatch,
    context?: ExecutionRequestContext,
  ): Promise<ExecutionOrderSnapshot>;
  processMarketPrice(
    symbol: string,
    price: number,
    context?: ExecutionRequestContext,
  ): Promise<readonly ExecutionOrderSnapshot[]>;
  processCandle(
    symbol: string,
    candle: ExecutionCandleInput,
    context?: ExecutionRequestContext,
  ): Promise<readonly ExecutionOrderSnapshot[]>;
  resetAccount(context?: ExecutionRequestContext): Promise<void>;
}
