import type { FormatExtendText, Period, YAxisOverride } from "klinecharts";
import {
  CANDLE_TYPES,
  COMPARE_RULES,
  PRICE_AXIS_TYPES,
  TOOLTIP_SHOW_RULES,
  YAXIS_POSITIONS,
  type CompareRule,
  type PriceAxisType,
  type TooltipShowRule,
  type YAxisPosition,
} from "../data/candle-types";

/** Zoom anchoring modes exposed by klinecharts v10 (`chart.setZoomAnchor`). */
export const CHART_ZOOM_ANCHORS = ["cursor", "last_bar"] as const;
export type ChartZoomAnchor = (typeof CHART_ZOOM_ANCHORS)[number];

/**
 * The original v1 settings slice. These keys are intentionally kept apart
 * from the additive interaction settings below: the terminal backup format
 * validates this object strictly, so persistence must never leak additive
 * keys into the legacy `settings` record.
 */
export interface LegacyKlinechartsUISettings {
  candleType: string;
  candleUpColor: string;
  candleDownColor: string;
  compareRule: CompareRule;
  showLastPrice: boolean;
  showLastPriceLine: boolean;
  showHighPrice: boolean;
  showLowPrice: boolean;
  showIndicatorLastValue: boolean;
  priceAxisType: PriceAxisType;
  yAxisPosition: YAxisPosition;
  yAxisInside: boolean;
  reverseCoordinate: boolean;
  showTimeAxis: boolean;
  showGrid: boolean;
  showCrosshair: boolean;
  showCandleTooltip: boolean;
  showIndicatorTooltip: boolean;
  tooltipShowRule: TooltipShowRule;
}

/** Additive chart interaction/display settings, persisted in a sidecar key. */
export interface ExtendedKlinechartsUISettings {
  showPriceAxisLabels: boolean;
  showTimeAxisLabels: boolean;
  showHorizontalGrid: boolean;
  showVerticalGrid: boolean;
  showCrosshairHorizontalLine: boolean;
  showCrosshairVerticalLine: boolean;
  showCrosshairPriceLabel: boolean;
  showCrosshairTimeLabel: boolean;
  showBarCountdown: boolean;
  scrollEnabled: boolean;
  zoomEnabled: boolean;
  zoomAnchor: ChartZoomAnchor;
}

export interface KlinechartsUISettingsState
  extends LegacyKlinechartsUISettings,
    ExtendedKlinechartsUISettings {}

export const DEFAULT_KLINECHARTS_UI_SETTINGS: KlinechartsUISettingsState = {
  candleType: "candle_solid",
  candleUpColor: "#2DC08E",
  candleDownColor: "#F92855",
  compareRule: "current_open",
  showLastPrice: true,
  showLastPriceLine: true,
  showHighPrice: true,
  showLowPrice: true,
  showIndicatorLastValue: true,
  priceAxisType: "normal",
  yAxisPosition: "right",
  yAxisInside: false,
  reverseCoordinate: false,
  showTimeAxis: true,
  showGrid: true,
  showCrosshair: true,
  showCandleTooltip: true,
  showIndicatorTooltip: true,
  tooltipShowRule: "always",
  showPriceAxisLabels: true,
  showTimeAxisLabels: true,
  showHorizontalGrid: true,
  showVerticalGrid: true,
  showCrosshairHorizontalLine: true,
  showCrosshairVerticalLine: true,
  showCrosshairPriceLabel: true,
  showCrosshairTimeLabel: true,
  showBarCountdown: false,
  scrollEnabled: true,
  zoomEnabled: true,
  zoomAnchor: "cursor",
};

export const LEGACY_SETTINGS_KEYS = [
  "candleType",
  "candleUpColor",
  "candleDownColor",
  "compareRule",
  "showLastPrice",
  "showLastPriceLine",
  "showHighPrice",
  "showLowPrice",
  "showIndicatorLastValue",
  "priceAxisType",
  "yAxisPosition",
  "yAxisInside",
  "reverseCoordinate",
  "showTimeAxis",
  "showGrid",
  "showCrosshair",
  "showCandleTooltip",
  "showIndicatorTooltip",
  "tooltipShowRule",
] as const satisfies readonly (keyof LegacyKlinechartsUISettings)[];

export const EXTENDED_SETTINGS_KEYS = [
  "showPriceAxisLabels",
  "showTimeAxisLabels",
  "showHorizontalGrid",
  "showVerticalGrid",
  "showCrosshairHorizontalLine",
  "showCrosshairVerticalLine",
  "showCrosshairPriceLabel",
  "showCrosshairTimeLabel",
  "showBarCountdown",
  "scrollEnabled",
  "zoomEnabled",
  "zoomAnchor",
] as const satisfies readonly (keyof ExtendedKlinechartsUISettings)[];

/** Suffix appended to the legacy settings key for the additive settings slice. */
export const EXTENDED_SETTINGS_STORAGE_SUFFIX = ".interaction";

export function extendedSettingsStorageKey(legacySettingsKey: string): string {
  return `${legacySettingsKey}${EXTENDED_SETTINGS_STORAGE_SUFFIX}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function enumValue<const Values extends readonly string[]>(
  value: unknown,
  values: Values,
): Values[number] | null {
  return typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as Values[number])
    : null;
}

function booleanValue(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function colorValue(value: unknown): string | null {
  // Keep this deliberately compatible with the backup validator: CSS colors
  // are not reinterpreted here, only bounded so corrupt payloads cannot grow
  // the persistence record without limit.
  return typeof value === "string" && value.length <= 64 ? value : null;
}

/**
 * Normalize a persisted settings payload field-by-field. Unknown keys are
 * dropped and invalid values fall back to `base` (defaults for a fresh
 * profile, or the previously migrated value when overlaying a sidecar). This
 * keeps old v1 records readable without trusting enum/boolean payloads that
 * are corrupt or from an incompatible future version.
 */
export function normalizeKlinechartsUISettings(
  input: unknown,
  base: KlinechartsUISettingsState = DEFAULT_KLINECHARTS_UI_SETTINGS,
): KlinechartsUISettingsState {
  const source = isRecord(input) ? input : {};
  const bool = (value: unknown) => booleanValue(value);

  return {
    candleType:
      enumValue(source.candleType, CANDLE_TYPES.map((type) => type.key)) ?? base.candleType,
    candleUpColor: colorValue(source.candleUpColor) ?? base.candleUpColor,
    candleDownColor: colorValue(source.candleDownColor) ?? base.candleDownColor,
    compareRule: enumValue(source.compareRule, COMPARE_RULES) ?? base.compareRule,
    showLastPrice: bool(source.showLastPrice) ?? base.showLastPrice,
    showLastPriceLine: bool(source.showLastPriceLine) ?? base.showLastPriceLine,
    showHighPrice: bool(source.showHighPrice) ?? base.showHighPrice,
    showLowPrice: bool(source.showLowPrice) ?? base.showLowPrice,
    showIndicatorLastValue: bool(source.showIndicatorLastValue) ?? base.showIndicatorLastValue,
    priceAxisType: enumValue(source.priceAxisType, PRICE_AXIS_TYPES) ?? base.priceAxisType,
    yAxisPosition: enumValue(source.yAxisPosition, YAXIS_POSITIONS) ?? base.yAxisPosition,
    yAxisInside: bool(source.yAxisInside) ?? base.yAxisInside,
    reverseCoordinate: bool(source.reverseCoordinate) ?? base.reverseCoordinate,
    showTimeAxis: bool(source.showTimeAxis) ?? base.showTimeAxis,
    showGrid: bool(source.showGrid) ?? base.showGrid,
    showCrosshair: bool(source.showCrosshair) ?? base.showCrosshair,
    showCandleTooltip: bool(source.showCandleTooltip) ?? base.showCandleTooltip,
    showIndicatorTooltip: bool(source.showIndicatorTooltip) ?? base.showIndicatorTooltip,
    tooltipShowRule: enumValue(source.tooltipShowRule, TOOLTIP_SHOW_RULES) ?? base.tooltipShowRule,
    showPriceAxisLabels: bool(source.showPriceAxisLabels) ?? base.showPriceAxisLabels,
    showTimeAxisLabels: bool(source.showTimeAxisLabels) ?? base.showTimeAxisLabels,
    showHorizontalGrid: bool(source.showHorizontalGrid) ?? base.showHorizontalGrid,
    showVerticalGrid: bool(source.showVerticalGrid) ?? base.showVerticalGrid,
    showCrosshairHorizontalLine:
      bool(source.showCrosshairHorizontalLine) ?? base.showCrosshairHorizontalLine,
    showCrosshairVerticalLine:
      bool(source.showCrosshairVerticalLine) ?? base.showCrosshairVerticalLine,
    showCrosshairPriceLabel: bool(source.showCrosshairPriceLabel) ?? base.showCrosshairPriceLabel,
    showCrosshairTimeLabel: bool(source.showCrosshairTimeLabel) ?? base.showCrosshairTimeLabel,
    showBarCountdown: bool(source.showBarCountdown) ?? base.showBarCountdown,
    scrollEnabled: bool(source.scrollEnabled) ?? base.scrollEnabled,
    zoomEnabled: bool(source.zoomEnabled) ?? base.zoomEnabled,
    zoomAnchor: enumValue(source.zoomAnchor, CHART_ZOOM_ANCHORS) ?? base.zoomAnchor,
  };
}

function pickKeys<T extends object, Key extends keyof T>(
  source: T,
  keys: readonly Key[],
): Pick<T, Key> {
  const output = {} as Pick<T, Key>;
  for (const key of keys) output[key] = source[key];
  return output;
}

/**
 * Split a complete settings object for persistence. The legacy half retains
 * the exact v1 key set expected by backup validation; additive interaction
 * settings go to a separate sidecar key instead of weakening that contract.
 */
export function splitKlinechartsUISettingsForPersistence(
  settings: KlinechartsUISettingsState,
): {
  legacy: LegacyKlinechartsUISettings;
  extended: ExtendedKlinechartsUISettings;
} {
  return {
    legacy: pickKeys(settings, LEGACY_SETTINGS_KEYS),
    extended: pickKeys(settings, EXTENDED_SETTINGS_KEYS),
  };
}

function countdownExtendText(show: boolean): Record<string, unknown> {
  // klinecharts merges arrays by index rather than replacing them. Always
  // supplying one complete item is therefore deliberate: writing `show:false`
  // reliably disables a previously written countdown item, while an empty
  // array would leave the old index in place.
  return {
    show,
    position: "below_price",
    updateInterval: 1_000,
    style: "fill",
    size: 11,
    paddingLeft: 4,
    paddingTop: 2,
    paddingRight: 4,
    paddingBottom: 2,
    borderColor: "transparent",
    borderStyle: "solid",
    borderSize: 0,
    borderDashedValue: [2, 2],
    color: "#FFFFFF",
    family: "Helvetica Neue",
    weight: "normal",
    borderRadius: 2,
    backgroundColor: null,
  };
}

/**
 * Every setting that maps onto a klinecharts style, as one nested object.
 * Kept pure so persistence migration and behavior mapping can be tested
 * without a canvas implementation.
 */
export function buildKlinechartsSettingsStyles(
  settings: KlinechartsUISettingsState,
): Record<string, unknown> {
  const horizontalCrosshairVisible =
    settings.showCrosshairHorizontalLine || settings.showCrosshairPriceLabel;
  const verticalCrosshairVisible =
    settings.showCrosshairVerticalLine || settings.showCrosshairTimeLabel;

  return {
    candle: {
      type: settings.candleType,
      bar: {
        upColor: settings.candleUpColor,
        upBorderColor: settings.candleUpColor,
        upWickColor: settings.candleUpColor,
        downColor: settings.candleDownColor,
        downBorderColor: settings.candleDownColor,
        downWickColor: settings.candleDownColor,
        compareRule: settings.compareRule,
      },
      priceMark: {
        last: {
          show: settings.showLastPrice,
          line: { show: settings.showLastPriceLine },
          extendTexts: [countdownExtendText(settings.showBarCountdown)],
        },
        high: { show: settings.showHighPrice },
        low: { show: settings.showLowPrice },
      },
      tooltip: {
        show: settings.showCandleTooltip,
        showRule: settings.tooltipShowRule,
      },
    },
    indicator: {
      // klinecharts defaults lastValueMark.show to false, while our default
      // settings keep it on — the explicit write keeps chart and UI in sync.
      lastValueMark: { show: settings.showIndicatorLastValue },
      tooltip: {
        show: settings.showIndicatorTooltip,
        showRule: settings.tooltipShowRule,
      },
    },
    grid: {
      show: settings.showGrid,
      horizontal: { show: settings.showHorizontalGrid },
      vertical: { show: settings.showVerticalGrid },
    },
    xAxis: {
      show: settings.showTimeAxis,
      tickText: { show: settings.showTimeAxisLabels },
    },
    yAxis: {
      tickText: { show: settings.showPriceAxisLabels },
    },
    crosshair: {
      show: settings.showCrosshair,
      horizontal: {
        show: horizontalCrosshairVisible,
        line: { show: settings.showCrosshairHorizontalLine },
        text: { show: settings.showCrosshairPriceLabel },
      },
      vertical: {
        show: verticalCrosshairVisible,
        line: { show: settings.showCrosshairVerticalLine },
        text: { show: settings.showCrosshairTimeLabel },
      },
    },
  };
}

/**
 * Complete deterministic price-axis override. Unlike a series of one-field
 * overrides this cannot drop sibling settings when klinecharts recreates the
 * axis for a normal/percentage/logarithm scale-type change.
 */
export function buildPriceAxisOverride(
  settings: KlinechartsUISettingsState,
): YAxisOverride {
  return {
    paneId: "candle_pane",
    name: settings.priceAxisType,
    reverse: settings.reverseCoordinate,
    position: settings.yAxisPosition,
    inside: settings.yAxisInside,
  };
}

export interface ChartInteractionBehavior {
  scrollEnabled: boolean;
  zoomEnabled: boolean;
  zoomAnchor: ChartZoomAnchor;
  cursor: "crosshair" | "default";
}

export function buildChartInteractionBehavior(
  settings: KlinechartsUISettingsState,
): ChartInteractionBehavior {
  return {
    scrollEnabled: settings.scrollEnabled,
    zoomEnabled: settings.zoomEnabled,
    zoomAnchor: settings.zoomAnchor,
    // klinecharts hard-codes `cursor: crosshair` on its root element. Showing
    // that cursor while the crosshair itself is hidden is misleading, so the
    // visible state and pointer affordance are kept in sync.
    cursor: settings.showCrosshair ? "crosshair" : "default",
  };
}

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

const FIXED_PERIOD_UNIT_MS: Partial<Record<Period["type"], number>> = {
  second: SECOND_MS,
  minute: MINUTE_MS,
  hour: HOUR_MS,
  day: DAY_MS,
  week: WEEK_MS,
};

function daysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addUtcMonths(timestamp: number, months: number): number {
  const date = new Date(timestamp);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const targetMonthSerial = year * 12 + month + months;
  const targetYear = Math.floor(targetMonthSerial / 12);
  const targetMonth = ((targetMonthSerial % 12) + 12) % 12;
  const targetDay = Math.min(date.getUTCDate(), daysInUtcMonth(targetYear, targetMonth));
  return Date.UTC(
    targetYear,
    targetMonth,
    targetDay,
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
}

function isValidCountdownPeriod(period: Period): boolean {
  return Number.isSafeInteger(period.span) && period.span > 0;
}

/** Add one chart period to a bar open timestamp (UTC month/year semantics). */
export function addChartPeriod(timestamp: number, period: Period): number | null {
  if (!Number.isFinite(timestamp) || !isValidCountdownPeriod(period)) return null;
  const fixedUnit = FIXED_PERIOD_UNIT_MS[period.type];
  if (fixedUnit !== undefined) return timestamp + fixedUnit * period.span;
  const months = period.type === "month" ? period.span : period.span * 12;
  return addUtcMonths(timestamp, months);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatCountdownDuration(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1_000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const hhmmss = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  if (days > 0) return `${days}d ${hhmmss}`;
  if (hours > 0) return hhmmss;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function barCountdownText(
  barOpenTimestamp: number,
  period: Period,
  now: number,
): string {
  if (!Number.isFinite(now)) return "";
  const closeTimestamp = addChartPeriod(barOpenTimestamp, period);
  if (closeTimestamp === null) return "";
  return formatCountdownDuration(closeTimestamp - now);
}

/**
 * Build the klinecharts `formatExtendText` implementation used for the
 * last-price countdown. Unsupported parameters and other extend-text indexes
 * are delegated to the chart's previous formatter, so enabling the feature
 * does not erase a host-supplied formatter.
 */
export function createBarCountdownFormatter({
  enabled,
  period,
  fallback,
  now = () => Date.now(),
}: {
  enabled: boolean;
  period: Period;
  fallback: FormatExtendText;
  now?: () => number;
}): FormatExtendText {
  return (params) => {
    if (!enabled || params.type !== "last_price" || params.index !== 0) {
      return fallback(params);
    }
    const text = barCountdownText(params.data.timestamp, period, now());
    return text.length > 0 ? text : fallback(params);
  };
}
