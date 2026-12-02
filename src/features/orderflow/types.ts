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
  bidShare: number;
  askShare: number;
  volumeRatio: number | null;
  totalImbalance: number;
  topImbalance: number;
  pressure: number;
  weightedBidPrice: number | null;
  weightedAskPrice: number | null;
  microprice: number | null;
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
  timestamp: number;
}

export interface TapeModel {
  trades: TradePrint[];
  recentIds: string[];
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
