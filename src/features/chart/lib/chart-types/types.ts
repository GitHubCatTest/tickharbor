import type { KLineData } from "@/core/klinechart";

// Range bars are deliberately absent from this price-based transform set.
// Correct range-bar construction requires intra-bar trade ordering (or a data
// source that already emits range bars); OHLC candles do not record whether
// the high or low was reached first. Inferring that path would produce bars
// that look plausible but are mathematically wrong, so the type is excluded
// rather than emulated.
export const ADVANCED_CHART_TYPE_KEYS = [
  "renko",
  "line_break",
  "kagi",
  "point_figure",
] as const;

export type AdvancedChartTypeKey = (typeof ADVANCED_CHART_TYPE_KEYS)[number];

export interface RenkoConfig {
  boxSize: number;
  reversalAmount: number;
}

export interface LineBreakConfig {
  reversalAmount: number;
}

export interface KagiConfig {
  reversalAmount: number;
}

export interface PointFigureConfig {
  boxSize: number;
  reversalAmount: number;
}

export interface AdvancedChartTypeConfigs {
  renko: RenkoConfig;
  line_break: LineBreakConfig;
  kagi: KagiConfig;
  point_figure: PointFigureConfig;
}

export const DEFAULT_ADVANCED_CHART_TYPE_CONFIGS: AdvancedChartTypeConfigs = {
  renko: { boxSize: 1, reversalAmount: 2 },
  line_break: { reversalAmount: 3 },
  kagi: { reversalAmount: 1 },
  point_figure: { boxSize: 1, reversalAmount: 3 },
};

export type ChartTransformRequest =
  | { kind: "heikin" }
  | {
      kind: "advanced";
      type: AdvancedChartTypeKey;
      configs: AdvancedChartTypeConfigs;
    }
  | null;

export interface TransformContext {
  closeTimestamp?: number;
}

export interface ChartTypeTransformer {
  processBar(bar: KLineData, context?: TransformContext): KLineData[];
}

export function isAdvancedChartTypeKey(key: string): key is AdvancedChartTypeKey {
  return (ADVANCED_CHART_TYPE_KEYS as readonly string[]).includes(key);
}

export function usesBoxSize(key: AdvancedChartTypeKey): boolean {
  return key === "renko" || key === "point_figure";
}
