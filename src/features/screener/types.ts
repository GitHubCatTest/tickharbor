import type { PartialSymbolInfo } from "@/core/headless";

export type ScreenerSourceId =
  | "binance"
  | "bybit"
  | "okx"
  | "bitget"
  | "synthetic";

export interface ScreenerTicker {
  id: string;
  ticker: string;
  name: string;
  source: ScreenerSourceId;
  exchange: string;
  price: number;
  changePercent: number;
  volume: number;
  high: number;
  low: number;
  updatedAt: number;
}

export interface ScreenerSnapshot {
  rows: ScreenerTicker[];
  errors: Partial<Record<ScreenerSourceId, string>>;
  isFallback: boolean;
  fetchedAt: number;
}

export interface ScreenerSymbolSelection extends PartialSymbolInfo {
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

export type ScreenerExportColumnKey =
  | ScreenerSortKey
  | "name"
  | "source"
  | "exchange"
  | "updatedAt";

export type SortDirection = "asc" | "desc";

export interface ScreenerSort {
  key: ScreenerSortKey;
  direction: SortDirection;
}
