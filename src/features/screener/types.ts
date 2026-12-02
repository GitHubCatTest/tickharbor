export type ScreenerSourceId =
  | "binance"
  | "bybit"
  | "okx"
  | "bitget"
  | "synthetic";

export interface ScreenerTicker {
  /** Stable row id: `<source>:<ticker>`. */
  id: string;
  ticker: string;
  name: string;
  source: ScreenerSourceId;
  exchange: string;
  price: number;
  /** Signed 24h change in percent units (2.5 means +2.5%). */
  changePercent: number;
  /** 24h quote turnover as reported by the venue. */
  volume: number;
  high: number;
  low: number;
  updatedAt: number;
}

export interface ScreenerSnapshot {
  rows: ScreenerTicker[];
  errors: Partial<Record<ScreenerSourceId, string>>;
  /** True when every live venue failed and rows are generated locally. */
  isFallback: boolean;
  fetchedAt: number;
}

export interface ScreenerSymbolSelection {
  ticker: string;
  source: string;
  name?: string;
}

export type ScreenerSortKey =
  | "symbol"
  | "price"
  | "change"
  | "volume"
  | "high"
  | "low";

export type SortDirection = "asc" | "desc";

export interface ScreenerSort {
  key: ScreenerSortKey;
  direction: SortDirection;
}
