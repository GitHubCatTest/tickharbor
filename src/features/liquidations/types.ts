export type LiquidationOrderSide = "BUY" | "SELL";
export type LiquidatedPositionSide = "LONG" | "SHORT";
export type LiquidationSource = "binance" | "synthetic";

/** Normalized liquidation-order event consumed by the aggregation/UI layers. */
export interface LiquidationEvent {
  id: string;
  source: LiquidationSource;
  symbol: string;
  pair?: string;
  /** Side of the forced closing order reported by the exchange. */
  orderSide: LiquidationOrderSide;
  /** Position side inferred from the forced order: SELL closes a long, BUY closes a short. */
  positionSide: LiquidatedPositionSide;
  status: string;
  price: number;
  averagePrice: number;
  quantity: number;
  filledQuantity: number;
  /** Executed notional in the market's quote currency, USD for USDⓈ-M markets. */
  notional: number;
  eventTime: number;
  tradeTime: number;
  synthetic?: boolean;
}

export type LiquidationFeedStatus =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "error"
  | "closed"
  | "unsupported"
  | "demo";

export interface LiquidationDiagnostics {
  unsupportedEvents: number;
  malformedMessages: number;
  lastError?: string;
}
