export interface CandleTypeOption {
  key: string;
  localeKey: string;
}

export const CANDLE_TYPES: CandleTypeOption[] = [
  { key: "candle_solid", localeKey: "candle_solid" },
  { key: "candle_stroke", localeKey: "candle_stroke" },
  { key: "candle_up_stroke", localeKey: "candle_up_stroke" },
  { key: "candle_down_stroke", localeKey: "candle_down_stroke" },
  { key: "ohlc", localeKey: "ohlc" },
  { key: "area", localeKey: "area" },
];

/**
 * Time-based chart renderings implemented above klinecharts' native candle
 * types. klinecharts v10 itself exposes only the six `CANDLE_TYPES` entries
 * above; these keys therefore never reach the library as `candle.type`.
 */
export const TIME_SERIES_CHART_TYPE_KEYS = [
  "line",
  "line_with_markers",
  "step_line",
  "baseline",
  "columns",
  "high_low",
  "hlc_bars",
  "hlc_area",
] as const;

export type TimeSeriesChartTypeKey = (typeof TIME_SERIES_CHART_TYPE_KEYS)[number];

export const TIME_SERIES_CHART_TYPES: CandleTypeOption[] = TIME_SERIES_CHART_TYPE_KEYS.map(
  (key) => ({ key, localeKey: key }),
);

export function isTimeSeriesChartTypeKey(key: unknown): key is TimeSeriesChartTypeKey {
  return (
    typeof key === "string" &&
    (TIME_SERIES_CHART_TYPE_KEYS as readonly string[]).includes(key)
  );
}

/**
 * Whether a display type is painted by the chart feature's canvas renderer.
 * The renderer is used even for `line` so every time-series type shares the
 * same geometric semantics (including the single-visible-point edge case);
 * the underlying native series remains hidden and only supplies scale/input
 * data, never a substitute visual representation.
 */
export function usesCustomTimeSeriesRenderer(key: unknown): key is TimeSeriesChartTypeKey {
  return isTimeSeriesChartTypeKey(key);
}

/**
 * Select the native klinecharts renderer that supplies the correct x/y axis
 * semantics underneath each display type. Close-only series use `area` because
 * klinecharts deliberately scales that type from `area.value` rather than the
 * candles' high/low range. Range-based renderings use hidden candle bars so
 * their scale continues to include high and low.
 */
export function nativeCandleTypeForChartType(key: string): string {
  switch (key) {
    case "line":
    case "line_with_markers":
    case "step_line":
    case "baseline":
    case "columns":
      return "area";
    case "high_low":
    case "hlc_bars":
    case "hlc_area":
      return "candle_solid";
    default:
      return key;
  }
}

export const CHART_TYPE_RENDERER_INDICATOR_NAME = "__chart_type_renderer";

export function isChartTypeRendererIndicator(indicator: {
  id?: string;
  name?: string;
}): boolean {
  return (
    indicator.name === CHART_TYPE_RENDERER_INDICATOR_NAME ||
    indicator.id === CHART_TYPE_RENDERER_INDICATOR_NAME
  );
}

export const PRICE_AXIS_TYPES = ["normal", "percentage", "logarithm"] as const;
export type PriceAxisType = (typeof PRICE_AXIS_TYPES)[number];

export const YAXIS_POSITIONS = ["left", "right"] as const;
export type YAxisPosition = (typeof YAXIS_POSITIONS)[number];

export const COMPARE_RULES = ["current_open", "previous_close"] as const;
export type CompareRule = (typeof COMPARE_RULES)[number];

export const TOOLTIP_SHOW_RULES = ["always", "follow_cross", "none"] as const;
export type TooltipShowRule = (typeof TOOLTIP_SHOW_RULES)[number];
