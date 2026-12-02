export type PaperOrderSide = "buy" | "sell";
export type PaperOrderType =
  | "market"
  | "limit"
  | "stop-market"
  | "stop-limit"
  | "take-profit-market"
  | "take-profit-limit"
  | "trailing-stop-market";
export type PaperOrderStatus = "open" | "filled" | "cancelled" | "rejected";
export type PaperPositionSide = "long" | "short";

/**
 * Local-only execution modifiers. They are validation and simulation hints for
 * TickHarbor's paper account; they do not represent exchange instructions,
 * order-book queue position, liquidity availability, or a venue enforcement
 * guarantee.
 */
export interface PaperOrderExecutionOptions {
  /** Reject the order if a complete fill would not reduce an existing opposite net position. */
  readonly reduceOnly?: boolean;
  /**
   * Local post-only-like validation for resting limit prices. Plain post-only
   * limits are rejected when already marketable at the supplied mark price;
   * triggered post-only limits rest instead of filling on the activating tick.
   */
  readonly postOnly?: boolean;
  /** Orders sharing this group are cancelled when the first group member reaches a terminal state. */
  readonly ocoGroupId?: string;
  /** Child orders become triggerable only after this parent order fills. */
  readonly parentOrderId?: string;
}

export interface MarketPaperOrderInput extends PaperOrderExecutionOptions {
  type: "market";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
}

export interface LimitPaperOrderInput extends PaperOrderExecutionOptions {
  type: "limit";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  limitPrice: number;
}

/**
 * Stop trigger semantics used by the local simulator:
 * - a sell stop triggers when price falls to or below `triggerPrice`;
 * - a buy stop triggers when price rises to or above `triggerPrice`.
 * Once triggered, stop-market fills are approximated as marketable flow with
 * configured adverse slippage. No exchange matching behavior is implied.
 */
export interface StopMarketPaperOrderInput extends PaperOrderExecutionOptions {
  type: "stop-market";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  triggerPrice: number;
}

/** A stop-limit activates only after the stop trigger above, then rests at `limitPrice`. */
export interface StopLimitPaperOrderInput extends PaperOrderExecutionOptions {
  type: "stop-limit";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  triggerPrice: number;
  limitPrice: number;
}

/**
 * Take-profit trigger semantics used by the local simulator:
 * - a sell take-profit triggers when price rises to or above `triggerPrice`;
 * - a buy take-profit triggers when price falls to or below `triggerPrice`.
 * These are side-based trigger rules, not inferred position intent.
 */
export interface TakeProfitMarketPaperOrderInput extends PaperOrderExecutionOptions {
  type: "take-profit-market";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  triggerPrice: number;
}

/** A take-profit limit activates at its trigger and then rests at `limitPrice`. */
export interface TakeProfitLimitPaperOrderInput extends PaperOrderExecutionOptions {
  type: "take-profit-limit";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  triggerPrice: number;
  limitPrice: number;
}

/**
 * Local trailing-stop-market semantics. Exactly one offset form is required.
 * Sell orders trail below the most favorable (highest) observed price; buy
 * orders trail above the most favorable (lowest) observed price. Exact price
 * updates ratchet immediately. Candle processing conservatively tests the
 * adverse extreme before updating the favorable extreme because OHLC data does
 * not reveal intra-bar sequencing.
 */
export interface TrailingStopMarketPaperOrderInput extends PaperOrderExecutionOptions {
  type: "trailing-stop-market";
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  /** Absolute quote-currency distance from the trailing extreme. */
  readonly trailingAmount?: number;
  /** Fractional distance from the trailing extreme (0.02 = 2%). */
  readonly trailingPercent?: number;
}

export type PaperOrderInput =
  | MarketPaperOrderInput
  | LimitPaperOrderInput
  | StopMarketPaperOrderInput
  | StopLimitPaperOrderInput
  | TakeProfitMarketPaperOrderInput
  | TakeProfitLimitPaperOrderInput
  | TrailingStopMarketPaperOrderInput;

export interface PaperOrderModifyPatch {
  readonly quantity?: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingAmount?: number | null;
  readonly trailingPercent?: number | null;
}

export interface PaperTradingOrder {
  readonly id: string;
  readonly symbol: string;
  readonly side: PaperOrderSide;
  readonly type: PaperOrderType;
  readonly quantity: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingAmount?: number;
  readonly trailingPercent?: number;
  /** Most favorable exact/candle price observed while the trailing order is active. */
  readonly trailingReferencePrice?: number;
  /** Current derived trailing trigger. It moves only in the favorable direction. */
  readonly trailingStopPrice?: number;
  /** Time at which a stop/take-profit limit order activated its resting limit. */
  readonly triggeredAt?: number;
  /** Time at which a parent-linked child became eligible to trigger. */
  readonly workingAt?: number;
  readonly reduceOnly?: boolean;
  readonly postOnly?: boolean;
  readonly ocoGroupId?: string;
  readonly parentOrderId?: string;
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
  readonly version: 2;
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
  /** Latest candle start timestamp processed per symbol; used to reject out-of-order replay input. */
  readonly latestCandleTimestamps: Readonly<Record<string, number>>;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Version-1 persisted accounts preceded advanced orders and candle replay metadata. */
export type PaperTradingStateV1 = Omit<
  PaperTradingState,
  "version" | "latestCandleTimestamps"
> & {
  readonly version: 1;
};

export type PersistedPaperTradingState = PaperTradingState | PaperTradingStateV1;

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
  readonly message: string;
}

export interface PaperTradingPersistenceAdapter {
  load(): PersistedPaperTradingState | null;
  save(state: PaperTradingState): void;
  clear(): void;
}

export interface PaperTradingEngineOptions extends Partial<PaperTradingConfig> {
  readonly initialState?: PersistedPaperTradingState;
  readonly persistence?: PaperTradingPersistenceAdapter;
  readonly idFactory?: () => string;
  readonly now?: () => number;
}
