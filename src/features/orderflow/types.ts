import type {
  DepthLevel,
  DepthSnapshot,
  PartialSymbolInfo,
} from "@/features/chart/datafeed";

export type { DepthLevel, DepthSnapshot };

export type OrderflowSymbol = PartialSymbolInfo;
export type OrderBookSide = "bid" | "ask";

export interface LadderRow {
  price: number;
  size: number;
  total: number;
}

export interface OrderBookImbalance {
  bidVolume: number;
  askVolume: number;
  topBidVolume: number;
  topAskVolume: number;
  /** Bid share of all visible book volume, 0..1. */
  bidShare: number;
  /** Ask share of all visible book volume, 0..1. */
  askShare: number;
  /** Visible bid volume divided by visible ask volume. */
  volumeRatio: number | null;
  /** Signed total-volume imbalance, -1 (all ask)..1 (all bid). */
  totalImbalance: number;
  /** Signed imbalance over the inside levels, -1..1. */
  topImbalance: number;
  /** Blend of total and inside-level imbalance, -1..1. */
  pressure: number;
  weightedBidPrice: number | null;
  weightedAskPrice: number | null;
  /** Microprice weighted by opposite best-of-book size. */
  microprice: number | null;
  /** Microprice distance from mid in basis points. */
  micropriceDeltaBps: number | null;
}

export interface LadderModel {
  asks: LadderRow[];
  bids: LadderRow[];
  maxSize: number;
  maxTotal: number;
  bestAsk: number | null;
  bestBid: number | null;
  spread: number | null;
  spreadPct: number | null;
  mid: number | null;
  imbalance: OrderBookImbalance | null;
}

export interface DepthCurvePoint {
  price: number;
  total: number;
}

export interface DepthCurveModel {
  bids: DepthCurvePoint[];
  asks: DepthCurvePoint[];
  maxTotal: number;
  minPrice: number;
  maxPrice: number;
  mid: number | null;
}

export type TradeSide = "buy" | "sell";

export interface TradePrint {
  id: string;
  price: number;
  size: number;
  side: TradeSide;
  /** Unix epoch milliseconds. */
  timestamp: number;
}

export interface TapeModel {
  /** Newest first, capped by the tape reducer. */
  trades: TradePrint[];
  /** Bounded id ring used to reject venue snapshot/reconnect duplicates. */
  recentIds: string[];
  /** Session-scoped cumulative signed volume. Not a venue-wide historical CVD. */
  cvd: number;
  buyVolume: number;
  sellVolume: number;
  lastPrice: number | null;
}

export type TapePhase = "idle" | "connecting" | "streaming" | "error";
export type TapeFallbackReason =
  | "simulated-source"
  | "no-live-adapter"
  | "live-unavailable";

export interface TradeTapeStatus {
  mode: "live" | "synthetic" | null;
  phase: TapePhase;
  reason?: TapeFallbackReason;
}

export interface TradeTapeState extends TapeModel {
  status: TradeTapeStatus;
}
