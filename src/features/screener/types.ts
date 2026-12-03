import type { PartialSymbolInfo } from "@/core/headless";

export type ScreenerSourceId =
  | "binance"
  | "bybit"
  | "okx"
  | "bitget"
  | "yahoo"
  | "synthetic";

export interface ScreenerTicker {
  id: string;
  ticker: string;
  name: string;
  source: ScreenerSourceId;
  exchange: string;
  price: number;
  changePercent: number;
  /** Raw 24h base-asset volume when the venue reports it. */
  volume: number;
  /** Reported 24h quote-currency turnover, when available. */
  quoteVolume?: number;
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
  | "changeAbs"
  | "volume"
  | "volumeValue"
  | "high"
  | "low"
  | "rangePercent"
  | "distanceFromHigh"
  | "distanceFromLow"
  | "volatilityProxy"
  | "source"
  | "exchange";

export type ScreenerExportColumnKey =
  | ScreenerSortKey
  | "name"
  | "updatedAt";

export type SortDirection = "asc" | "desc";

export interface ScreenerSort {
  key: ScreenerSortKey;
  direction: SortDirection;
}

/**
 * Browser-local table layout. `order` contains every known column (including
 * hidden columns) so unhiding a column restores its previous position rather
 * than moving it to the end.
 */
export interface ScreenerColumnLayout {
  order: ScreenerSortKey[];
  hidden: ScreenerSortKey[];
  widths: Partial<Record<ScreenerSortKey, number>>;
}

export type ScreenerHeatmapSizeMetric = "volumeValue" | "volume";

export type ScreenerHeatmapColorMetric =
  | "change"
  | "rangePercent"
  | "volatilityProxy"
  | "volumeValue";

export interface ScreenerHeatmapSettings {
  sizeMetric: ScreenerHeatmapSizeMetric;
  colorMetric: ScreenerHeatmapColorMetric;
}

export type ScreenerNumericFilterField = Exclude<
  ScreenerSortKey,
  "symbol" | "source" | "exchange"
>;

export type ScreenerNumericFilterOperator =
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between"
  | "topN"
  | "bottomN";

export interface ScreenerNumericFilterRule {
  id: string;
  field: ScreenerNumericFilterField;
  operator: ScreenerNumericFilterOperator;
  enabled: boolean;
  value?: number;
  min?: number;
  max?: number;
  count?: number;
}

export interface ScreenerAdvancedFilterState {
  numericRules: ScreenerNumericFilterRule[];
  includeText: string;
  excludeText: string;
  /** Empty means every source. Values are lowercase source ids. */
  sources: string[];
  /** Empty means every exchange. Values are case-insensitive fragments. */
  exchanges: string[];
}

export interface ScreenerFilterState {
  query: string;
  source: string;
  advanced: ScreenerAdvancedFilterState;
}

export interface ScreenerFilterPreset {
  id: string;
  name: string;
  state: ScreenerFilterState;
  updatedAt: number;
}
