export type PaperOrderSide = "buy" | "sell";
export type PaperOrderType = "market" | "limit";
export type PaperOrderStatus = "open" | "filled" | "cancelled" | "rejected";
export type PaperPositionSide = "long" | "short";

export interface MarketPaperOrderInput {
  type: "market";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
}

export interface LimitPaperOrderInput {
  type: "limit";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  limitPrice: number;
}

export type PaperOrderInput = MarketPaperOrderInput | LimitPaperOrderInput;

export interface PaperTradingOrder {
  readonly id: string;
  readonly symbol: string;
  readonly side: PaperOrderSide;
  readonly type: PaperOrderType;
  readonly quantity: number;
  readonly limitPrice?: number;
  readonly status: PaperOrderStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly filledAt?: number;
  readonly filledQuantity: number;
  readonly averageFillPrice?: number;
  readonly fee: number;
  readonly rejectionReason?: string;
}

export interface PaperPosition {
  readonly id: string;
  readonly symbol: string;
  readonly side: PaperPositionSide;
  /** Absolute position size. Direction is carried by `side`. */
  readonly quantity: number;
  readonly averageEntryPrice: number;
  /** Entry fees still allocated to the open quantity. */
  readonly openEntryFees: number;
  /** Every fee attributed to this position over its lifetime. */
  readonly lifetimeFees: number;
  /** Realized price PnL before fees for portions already closed. */
  readonly grossRealizedPnl: number;
  /** Realized PnL after allocated entry and exit fees. */
  readonly netRealizedPnl: number;
  /** Margin reserved for short positions. Long positions are fully cash-funded. */
  readonly marginReserved: number;
  readonly openedAt: number;
  readonly updatedAt: number;
}

export type PaperPositionEventType = "opened" | "increased" | "reduced" | "closed";

export interface PaperPositionHistoryEntry {
  readonly id: string;
  readonly positionId: string;
  readonly symbol: string;
  readonly type: PaperPositionEventType;
  readonly timestamp: number;
  readonly price: number;
  /** Quantity associated with this event. */
  readonly quantity: number;
  readonly quantityBefore: number;
  readonly quantityAfter: number;
  readonly fee: number;
  readonly realizedPnlDelta: number;
}

export type PaperPositionEffect = "open" | "increase" | "reduce" | "close" | "reverse";

export interface PaperTrade {
  readonly id: string;
  readonly orderId: string;
  readonly symbol: string;
  readonly side: PaperOrderSide;
  readonly quantity: number;
  readonly price: number;
  readonly notional: number;
  readonly fee: number;
  readonly timestamp: number;
  readonly positionEffect: PaperPositionEffect;
  readonly grossRealizedPnl: number;
  readonly realizedPnl: number;
}

export interface PaperTradingState {
  readonly version: 1;
  readonly initialCashBalance: number;
  /** Free cash. Long purchases debit it; short margin reserves debit it. */
  readonly cashBalance: number;
  /** Net realized PnL after allocated entry and exit fees. */
  readonly realizedPnl: number;
  readonly totalFees: number;
  readonly orders: readonly PaperTradingOrder[];
  readonly positions: readonly PaperPosition[];
  readonly positionHistory: readonly PaperPositionHistoryEntry[];
  readonly trades: readonly PaperTrade[];
  /** Latest mark prices observed through order submission or price updates. */
  readonly marketPrices: Readonly<Record<string, number>>;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PaperTradingConfig {
  readonly initialCash: number;
  /** Fee rate as a decimal fraction of notional (0.001 = 0.1%). */
  readonly feeRate: number;
  /** Market-order slippage as a decimal fraction of price. */
  readonly slippageRate: number;
  /** Fraction of short notional reserved as margin (1 = fully collateralized). */
  readonly initialMarginRate: number;
  readonly allowShort: boolean;
  readonly minQuantity?: number;
  readonly maxOrderNotional?: number;
  readonly maxPositionNotional?: number;
}

export interface PaperAccountSummary {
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
}

export interface PaperPositionView {
  readonly position: PaperPosition;
  readonly markPrice: number;
  readonly marketValue: number;
  readonly notional: number;
  readonly unrealizedPnl: number;
  readonly unrealizedPnlPct: number;
}

export interface PaperTradingValidationIssue {
  readonly code:
    | "invalid-symbol"
    | "invalid-quantity"
    | "invalid-price"
    | "market-price-required"
    | "insufficient-funds"
    | "shorting-disabled"
    | "max-order-notional-exceeded"
    | "max-position-notional-exceeded";
  readonly message: string;
}

export interface PaperTradingPersistenceAdapter {
  load(): PaperTradingState | null;
  save(state: PaperTradingState): void;
  clear(): void;
}

export interface PaperTradingEngineOptions extends Partial<PaperTradingConfig> {
  readonly initialState?: PaperTradingState;
  readonly persistence?: PaperTradingPersistenceAdapter;
  readonly idFactory?: () => string;
  readonly now?: () => number;
}
