/**
 * Shared domain types for stateful feature hooks (`useAlerts`, `useMeasure`,
 * `useReplay`).
 *
 * These live in a neutral module so they can be referenced both by the
 * provider store (`KlinechartsUIState` / actions in `./types`) and by the
 * hooks, without creating a circular import between the two. The hooks
 * re-export them so the public API surface (consumed via the package root)
 * stays unchanged.
 */

import type { AlertLineExtendData } from "../extensions/overlays/alertLine";

// --- Alerts -----------------------------------------------------------------

export type AlertCondition =
  | "crossing_up"
  | "crossing_down"
  | "crossing"
  | "greater_than"
  | "less_than"
  | "entering_channel"
  | "leaving_channel";

/** How often an alert may fire. `"once"` is the backwards-compatible default. */
export type AlertFrequency = "once" | "repeating";

/** Derived user-facing state of an alert. */
export type AlertStatus = "active" | "triggered" | "disabled";

/** Direction of a threshold crossing or edge transition. */
export type AlertTriggerDirection = "up" | "down";

/** Candle-derived targets supported by the browser-local evaluator. */
export type AlertCandleMetric = "percent_move" | "volume";

/**
 * Which candle supplies a candle-derived target. `"live"` is the newest candle
 * even while it is still forming; `"completed"` deliberately skips that
 * forming candle and uses the newest candle whose period end has passed.
 */
export type AlertCandleSource = "live" | "completed";

/** One recorded firing of an alert. */
export interface AlertTrigger {
  /** Wall-clock time of the firing (ms epoch). */
  timestamp: number;
  /** Observed target value at the firing. */
  value: number;
  /** Timestamp of the chart bar whose observation fired the alert. */
  barTimestamp?: number;
  /** Crossing direction, used to suppress duplicate wick signals in one bar. */
  direction?: AlertTriggerDirection;
}

/** Maximum stored trigger events per alert; the count itself is unbounded. */
export const MAX_ALERT_TRIGGER_HISTORY = 20;
/** Maximum lookback accepted for a candle percentage-move target. */
export const MAX_ALERT_LOOKBACK_BARS = 500;
/** Maximum length of target identifiers/figure keys accepted through public APIs. */
export const MAX_ALERT_TARGET_TEXT_CHARS = 128;
/** Sanity bound for percentage-move thresholds (percent, not a ratio). */
export const MAX_ALERT_PERCENT_THRESHOLD = 10_000;
/** Sanity bound for volume thresholds in base volume units. */
export const MAX_ALERT_VOLUME_THRESHOLD = 1e15;

/**
 * Lower/upper bounds for channel alerts. Bounds are inclusive when evaluating
 * whether a value is inside the channel.
 */
export interface AlertChannel {
  lower: number;
  upper: number;
}

/**
 * What an alert watches. Defaults to a price level on the main symbol; an
 * `indicator` target watches a specific figure series value (e.g. RSI
 * crossing 70, MACD signal crossover). A `candle` target watches a derived
 * value of the latest live/completed candle (percentage move or volume).
 */
export type AlertTarget =
  | { type: "price" }
  | {
      type: "indicator";
      /** Indicator id as registered with klinecharts (e.g. `sub_RSI_TV`). */
      indicatorId: string;
      /** Figure key whose value is compared (e.g. `rsi`, `macd`, `signal`). */
      figureKey: string;
    }
  | {
      type: "candle";
      /** Candle-derived series to observe. */
      metric: AlertCandleMetric;
      /** Whether to include the forming candle or skip to the completed one. */
      source: AlertCandleSource;
      /**
       * Bars between the comparison close and the observed close for
       * `percent_move`. Defaults to 1. Ignored — and rejected when present —
       * for `volume` so imported definitions cannot silently change meaning.
       */
      lookbackBars?: number;
    };

export interface Alert {
  id: string;
  /**
   * The threshold the target is compared against. For a `price` target this is
   * a price level; for an `indicator` target it is the indicator value to
   * cross; for candle targets it is a percent (`percent_move`) or volume
   * (`volume`) threshold. Channel conditions use `channel` instead, while
   * this field remains a finite backwards-compatible display/ordering value.
   */
  price: number;
  condition: AlertCondition;
  message?: string;
  triggered: boolean;
  /**
   * What the alert watches. Omit / `"price"` for the classic price-crossing
   * behaviour; use `"indicator"` for indicator-value crossing; use `"candle"`
   * for candle-derived percentage-move/volume observations.
   */
  target?: AlertTarget;
  /** Inclusive lower/upper bounds required by entering/leaving-channel alerts. */
  channel?: AlertChannel;
  /**
   * Arming time (ms epoch), set by `useAlerts.addAlert`. Price bars that
   * OPENED before this moment carry pre-arming price action, so their wicks
   * cannot fire the alert (a mid-bar-created alert must not fire for a touch
   * that predates it). Absent on alerts hydrated from storage — those are
   * treated as always-armed.
   */
  createdAt?: number;
  /**
   * Whether the alert is armed. Optional for backwards compatibility with
   * alerts persisted before enable/disable existed; `undefined` means enabled.
   */
  enabled?: boolean;
  /**
   * One-shot or repeating behaviour. Optional for backwards compatibility;
   * `undefined` means `"once"`.
   */
  frequency?: AlertFrequency;
  /** Total number of times this alert has fired. */
  triggerCount?: number;
  /** Wall-clock time of the most recent firing (ms epoch). */
  lastTriggeredAt?: number;
  /** Observed target value at the most recent firing. */
  lastTriggerValue?: number;
  /** Chart bar whose observation most recently fired the alert. */
  lastTriggerBarTimestamp?: number;
  /** Direction of the most recent firing. */
  lastTriggerDirection?: AlertTriggerDirection;
  /** Most recent trigger events, capped at MAX_ALERT_TRIGGER_HISTORY. */
  triggerHistory?: AlertTrigger[];
  /**
   * Visual style for the alert line overlay (color, label text, line/mark
   * styling, bell marker). Persisted in the store so it survives undo/redo
   * and layout presets.
   */
  extendData?: AlertLineExtendData;
}

/** True unless the alert has explicitly been disabled. */
export function isAlertEnabled(alert: Alert): boolean {
  return alert.enabled !== false;
}

/** Frequency with backwards-compatible defaulting for persisted alerts. */
export function getAlertFrequency(alert: Alert): AlertFrequency {
  return alert.frequency === "repeating" ? "repeating" : "once";
}

/** Derive the display status without trusting stale denormalized fields. */
export function getAlertStatus(alert: Alert): AlertStatus {
  if (!isAlertEnabled(alert)) return "disabled";
  if (alert.triggered && getAlertFrequency(alert) === "once") return "triggered";
  return "active";
}

/** True for the two inclusive price/indicator channel conditions. */
export function isAlertChannelCondition(condition: AlertCondition): boolean {
  return condition === "entering_channel" || condition === "leaving_channel";
}

/** Runtime guard for channel bounds. */
export function isValidAlertChannel(value: unknown): value is AlertChannel {
  if (!value || typeof value !== "object") return false;
  const keys = Object.keys(value).sort();
  if (keys.join("\0") !== ["lower", "upper"].join("\0")) return false;
  const channel = value as { lower?: unknown; upper?: unknown };
  return (
    typeof channel.lower === "number" &&
    Number.isFinite(channel.lower) &&
    typeof channel.upper === "number" &&
    Number.isFinite(channel.upper) &&
    channel.lower < channel.upper
  );
}

/** Runtime guard for alert frequency values. */
export function isValidAlertFrequency(value: unknown): value is AlertFrequency {
  return value === "once" || value === "repeating";
}

function isBoundedTargetText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= MAX_ALERT_TARGET_TEXT_CHARS
  );
}

/** Runtime guard for price/indicator/candle alert targets. */
export function isValidAlertTarget(value: unknown): value is AlertTarget {
  if (!value || typeof value !== "object") return false;
  const target = value as {
    type?: unknown;
    indicatorId?: unknown;
    figureKey?: unknown;
    metric?: unknown;
    source?: unknown;
    lookbackBars?: unknown;
  };
  const keys = new Set(Object.keys(value));
  if (target.type === "price") return keys.size === 1 && keys.has("type");
  if (target.type === "indicator") {
    return (
      keys.size === 3 &&
      keys.has("type") &&
      keys.has("indicatorId") &&
      keys.has("figureKey") &&
      isBoundedTargetText(target.indicatorId) &&
      isBoundedTargetText(target.figureKey)
    );
  }
  if (target.type !== "candle") return false;
  if (!keys.has("type") || !keys.has("metric") || !keys.has("source")) return false;
  if (target.metric === "volume" && keys.size !== 3) return false;
  if (target.metric === "percent_move" && (keys.size < 3 || keys.size > 4)) return false;
  for (const key of keys) {
    if (!["type", "metric", "source", "lookbackBars"].includes(key)) return false;
  }
  if (target.metric !== "percent_move" && target.metric !== "volume") return false;
  if (target.source !== "live" && target.source !== "completed") return false;
  if (target.metric === "volume") return target.lookbackBars === undefined;
  if (target.lookbackBars === undefined) return true;
  return (
    typeof target.lookbackBars === "number" &&
    Number.isInteger(target.lookbackBars) &&
    target.lookbackBars >= 1 &&
    target.lookbackBars <= MAX_ALERT_LOOKBACK_BARS
  );
}

export interface AlertSpecValidationInput {
  price?: unknown;
  condition?: unknown;
  frequency?: unknown;
  target?: unknown;
  channel?: unknown;
}

/**
 * Strict structural/semantic validation for an alert definition. Returned
 * strings are stable machine-readable reason codes (the UI localizes them).
 * Legacy omitted `target`/`frequency` values are valid; supplied invalid
 * values are not.
 */
export function validateAlertSpec(input: AlertSpecValidationInput): string[] {
  const errors: string[] = [];
  if (
    typeof input.price !== "number" ||
    !Number.isFinite(input.price)
  ) {
    errors.push("price_finite");
  }
  if (
    input.condition !== "crossing_up" &&
    input.condition !== "crossing_down" &&
    input.condition !== "crossing" &&
    input.condition !== "greater_than" &&
    input.condition !== "less_than" &&
    input.condition !== "entering_channel" &&
    input.condition !== "leaving_channel"
  ) {
    errors.push("condition_invalid");
  }
  if (
    input.frequency !== undefined &&
    !isValidAlertFrequency(input.frequency)
  ) {
    errors.push("frequency_invalid");
  }
  if (input.target !== undefined && !isValidAlertTarget(input.target)) {
    errors.push("target_invalid");
  }

  const condition = input.condition as AlertCondition;
  const target = input.target as AlertTarget | undefined;
  const channelCondition = isAlertChannelCondition(condition);
  if (channelCondition) {
    if (input.channel === undefined) {
      errors.push("channel_required");
    } else if (!isValidAlertChannel(input.channel)) {
      errors.push("channel_invalid");
    }
    if (target?.type === "candle") {
      errors.push("channel_target_invalid");
    }
  } else if (input.channel !== undefined) {
    // Rejecting an unused channel is deliberate: otherwise an import could
    // look like a channel alert while behaving as a single-threshold alert.
    errors.push("channel_unexpected");
  }

  if (
    target?.type === "candle" &&
    typeof input.price === "number" &&
    Number.isFinite(input.price)
  ) {
    if (target.metric === "volume") {
      if (input.price < 0 || input.price > MAX_ALERT_VOLUME_THRESHOLD) {
        errors.push("volume_threshold_range");
      }
    } else if (Math.abs(input.price) > MAX_ALERT_PERCENT_THRESHOLD) {
      errors.push("percent_threshold_range");
    }
  }
  return errors;
}

/** Convenience target-kind label used for filtering, display, and tests. */
export function getAlertTargetKind(
  alert: Pick<Alert, "target">,
): "price" | "indicator" | AlertCandleMetric {
  const target = alert.target ?? { type: "price" as const };
  if (target.type === "indicator") return "indicator";
  if (target.type === "candle") return target.metric;
  return "price";
}

/**
 * Return only the trigger-owned fields for one firing. The evaluator merges
 * this patch with UPDATE_ALERT rather than replacing whole alerts, so a user
 * edit/remove racing the evaluator cannot be resurrected or overwritten.
 */
export function getAlertTriggerPatch(
  alert: Alert,
  trigger: AlertTrigger,
): Partial<Omit<Alert, "id">> {
  const triggerHistory = [
    ...(Array.isArray(alert.triggerHistory) ? alert.triggerHistory : []),
    trigger,
  ].slice(-MAX_ALERT_TRIGGER_HISTORY);
  return {
    triggered: getAlertFrequency(alert) === "once",
    triggerCount: (alert.triggerCount ?? 0) + 1,
    lastTriggeredAt: trigger.timestamp,
    lastTriggerValue: trigger.value,
    lastTriggerBarTimestamp: trigger.barTimestamp,
    lastTriggerDirection: trigger.direction,
    triggerHistory,
  };
}

/**
 * Return a copy of `alert` updated for one firing.
 *
 * One-shot alerts become `triggered`; repeating alerts remain armed. The full
 * count is monotonic while the event list is bounded so persisted alerts do
 * not grow without limit.
 */
export function applyAlertTrigger(
  alert: Alert,
  trigger: AlertTrigger,
): Alert {
  return { ...alert, ...getAlertTriggerPatch(alert, trigger) };
}

/**
 * True when `trigger` repeats the same directional observation on the same
 * bar. A price wick remains inside the forming bar after the first firing, so
 * without this guard a repeating alert would fire once per poll for what was
 * actually one touch.
 */
export function isDuplicateAlertTrigger(
  alert: Alert,
  trigger: AlertTrigger,
): boolean {
  return (
    trigger.barTimestamp !== undefined &&
    trigger.direction !== undefined &&
    alert.lastTriggerBarTimestamp === trigger.barTimestamp &&
    alert.lastTriggerDirection === trigger.direction
  );
}

/** Visual data for an alert overlay, muting disabled alerts without mutating the saved style. */
export function getAlertLineExtendData(
  alert: Alert,
): AlertLineExtendData | undefined {
  if (isAlertEnabled(alert)) return alert.extendData;
  return {
    ...alert.extendData,
    color: "#6b7280",
    showBell: false,
  };
}

/** Suffix of the companion lower-bound overlay used by channel alerts. */
export const ALERT_CHANNEL_LOWER_OVERLAY_SUFFIX = "::channel-lower";

export interface AlertOverlayLineSpec {
  id: string;
  price: number;
  role: "primary" | "channel_upper" | "channel_lower";
}

/**
 * Price-line overlays that represent an alert on the main price pane.
 * Candle-derived alerts deliberately have no price line: a volume/percent
 * threshold drawn on the price axis would be false precision. Channel alerts
 * use two lines; the upper bound keeps the exact alert id so legacy
 * add/remove semantics continue to hit the primary overlay.
 */
export function getAlertOverlayLines(alert: Alert): AlertOverlayLineSpec[] {
  const target = alert.target ?? { type: "price" as const };
  if (target.type === "candle") return [];
  if (isAlertChannelCondition(alert.condition)) {
    if (!isValidAlertChannel(alert.channel)) return [];
    return [
      { id: alert.id, price: alert.channel.upper, role: "channel_upper" },
      {
        id: `${alert.id}${ALERT_CHANNEL_LOWER_OVERLAY_SUFFIX}`,
        price: alert.channel.lower,
        role: "channel_lower",
      },
    ];
  }
  if (!Number.isFinite(alert.price)) return [];
  return [{ id: alert.id, price: alert.price, role: "primary" }];
}

// --- Pure browser-local evaluation ------------------------------------------

export interface AlertEvaluationBar {
  timestamp: number;
  open?: number;
  high?: number;
  low?: number;
  close: number;
  volume?: number;
}

export interface AlertEvaluationPeriod {
  span: number;
  type: string;
}

export interface AlertEvaluationInput {
  bars: AlertEvaluationBar[];
  /** Latest previously sampled target value for this alert, when available. */
  previousValue?: number | null;
  /** Chart period, needed to decide whether the newest candle is complete. */
  period?: AlertEvaluationPeriod;
  /** Wall-clock evaluation time (ms epoch). */
  now: number;
  /** Reads an indicator figure at the observed latest bar. */
  readIndicatorValue?: (indicatorId: string, figureKey: string) => number | null;
}

export type AlertEvaluationSkip =
  | "invalid"
  | "no_data"
  | "disabled"
  | "already_triggered"
  | "no_baseline"
  | "condition_not_met"
  | null;

export interface AlertEvaluationResult {
  /** Observed target value, even when the alert is inactive or does not fire. */
  value: number | null;
  /** Baseline value used for edge/crossing detection. */
  baseline: number | null;
  /** Bar whose observation was evaluated. */
  barTimestamp?: number;
  /** Firing details when the edge condition was met, otherwise null. */
  trigger: AlertTrigger | null;
  /** Machine-readable reason no trigger was produced. */
  skipped: AlertEvaluationSkip;
}

function emptyEvaluation(skip: AlertEvaluationSkip): AlertEvaluationResult {
  return { value: null, baseline: null, trigger: null, skipped: skip };
}

/** Duration of one chart bar in milliseconds, using calendar months/years. */
export function getAlertPeriodDurationMs(
  period: AlertEvaluationPeriod | undefined,
  barTimestamp: number,
): number | null {
  if (
    !period ||
    typeof period.span !== "number" ||
    !Number.isFinite(period.span) ||
    period.span <= 0
  ) {
    return null;
  }
  const span = period.span;
  switch (period.type) {
    case "minute":
      return span * 60_000;
    case "hour":
      return span * 3_600_000;
    case "day":
      return span * 86_400_000;
    case "week":
      return span * 7 * 86_400_000;
    case "month": {
      const date = new Date(barTimestamp);
      if (Number.isNaN(date.getTime())) return null;
      date.setUTCMonth(date.getUTCMonth() + span);
      return date.getTime() - barTimestamp;
    }
    case "year": {
      const date = new Date(barTimestamp);
      if (Number.isNaN(date.getTime())) return null;
      date.setUTCFullYear(date.getUTCFullYear() + span);
      return date.getTime() - barTimestamp;
    }
    default:
      return null;
  }
}

/**
 * Conservative completeness check. Unknown period shapes are treated as
 * forming, so a `"completed"` candle alert falls back to the prior candle
 * rather than pretending a partial candle is final.
 */
export function isAlertBarComplete(
  barTimestamp: number,
  period: AlertEvaluationPeriod | undefined,
  now: number,
): boolean {
  const duration = getAlertPeriodDurationMs(period, barTimestamp);
  return duration !== null && barTimestamp + duration <= now;
}

function candleMetricValue(
  bars: AlertEvaluationBar[],
  index: number,
  target: Extract<AlertTarget, { type: "candle" }>,
): number | null {
  const bar = bars[index];
  if (!bar) return null;
  if (target.metric === "volume") {
    return typeof bar.volume === "number" && Number.isFinite(bar.volume)
      ? bar.volume
      : null;
  }
  const lookback = target.lookbackBars ?? 1;
  const base = bars[index - lookback];
  if (!base || !Number.isFinite(base.close) || base.close === 0) return null;
  if (!Number.isFinite(bar.close)) return null;
  return ((bar.close - base.close) / base.close) * 100;
}

/**
 * Evaluate one alert once against the currently loaded bars.
 *
 * Crossing conditions preserve the original price-wick behaviour: a touch
 * inside the forming bar can fire even when the latest close has retraced.
 * Greater/less-than conditions are edge-triggered (they re-arm for repeating
 * alerts only after the condition becomes false), while channel transitions
 * deliberately use closes because a high/low range alone cannot prove the
 * ordering of intra-bar entry and exit. Candle metrics are read from the
 * newest live candle or the newest completed candle as requested.
 */
export function evaluateAlert(
  alert: Alert,
  input: AlertEvaluationInput,
): AlertEvaluationResult {
  if (
    validateAlertSpec({
      price: alert.price,
      condition: alert.condition,
      frequency: alert.frequency,
      target: alert.target,
      channel: alert.channel,
    }).length > 0
  ) {
    return emptyEvaluation("invalid");
  }
  const bars = input.bars;
  if (!bars.length) return emptyEvaluation("no_data");

  const target = alert.target ?? { type: "price" as const };
  let observedIndex = bars.length - 1;
  if (target.type === "candle" && target.source === "completed") {
    const newest = bars[observedIndex];
    if (!isAlertBarComplete(newest.timestamp, input.period, input.now)) {
      observedIndex -= 1;
    }
  }
  const bar = bars[observedIndex];
  if (!bar) return emptyEvaluation("no_data");

  let value: number | null = null;
  if (target.type === "indicator") {
    value = input.readIndicatorValue?.(target.indicatorId, target.figureKey) ?? null;
  } else if (target.type === "candle") {
    value = candleMetricValue(bars, observedIndex, target);
  } else {
    value = Number.isFinite(bar.close) ? bar.close : null;
  }
  if (value === null || !Number.isFinite(value)) {
    return { value: null, baseline: null, barTimestamp: bar.timestamp, trigger: null, skipped: "no_data" };
  }

  const isPriceTarget = target.type === "price";
  const barPredatesAlert =
    alert.createdAt != null && bar.timestamp < alert.createdAt;
  const previousBar = observedIndex > 0 ? bars[observedIndex - 1] : null;
  const previousBarClose =
    previousBar && Number.isFinite(previousBar.close) ? previousBar.close : null;
  let baseline = input.previousValue ?? null;
  // Preserve the original price-crossing baseline: the prior FINAL bar close
  // is the far side of the crossing, while the forming bar's high/low supplies
  // the intrabar touch signal. Indicator and candle series use their sampled
  // value so they cannot fire for history that predates the evaluator.
  if (!barPredatesAlert && isPriceTarget && previousBarClose !== null) {
    baseline = previousBarClose;
  }

  const inactiveSkip: AlertEvaluationSkip = !isAlertEnabled(alert)
    ? "disabled"
    : alert.triggered
      ? "already_triggered"
      : null;
  if (inactiveSkip) {
    return { value, baseline, barTimestamp: bar.timestamp, trigger: null, skipped: inactiveSkip };
  }
  if (baseline === null || !Number.isFinite(baseline)) {
    return { value, baseline, barTimestamp: bar.timestamp, trigger: null, skipped: "no_baseline" };
  }

  const barHigh =
    isPriceTarget && typeof bar.high === "number" && Number.isFinite(bar.high)
      ? bar.high
      : null;
  const barLow =
    isPriceTarget && typeof bar.low === "number" && Number.isFinite(bar.low)
      ? bar.low
      : null;
  const touched =
    !barPredatesAlert &&
    barLow !== null &&
    barHigh !== null &&
    barLow <= alert.price &&
    barHigh >= alert.price;

  let direction: AlertTriggerDirection | null = null;
  switch (alert.condition) {
    case "crossing_up":
      if (baseline < alert.price && (value >= alert.price || touched)) direction = "up";
      break;
    case "crossing_down":
      if (baseline > alert.price && (value <= alert.price || touched)) direction = "down";
      break;
    case "crossing":
      if (baseline < alert.price && (value >= alert.price || touched)) direction = "up";
      else if (baseline > alert.price && (value <= alert.price || touched)) direction = "down";
      break;
    case "greater_than": {
      const wickActive = barHigh !== null && !barPredatesAlert && barHigh > alert.price;
      const active = value > alert.price || wickActive;
      if (!(baseline > alert.price) && active) direction = "up";
      break;
    }
    case "less_than": {
      const wickActive = barLow !== null && !barPredatesAlert && barLow < alert.price;
      const active = value < alert.price || wickActive;
      if (!(baseline < alert.price) && active) direction = "down";
      break;
    }
    case "entering_channel":
    case "leaving_channel": {
      const channel = alert.channel;
      if (!isValidAlertChannel(channel)) break;
      const valueInside = value >= channel.lower && value <= channel.upper;
      const baselineInside = baseline >= channel.lower && baseline <= channel.upper;
      const entered = !baselineInside && valueInside;
      const left = baselineInside && !valueInside;
      if (
        (alert.condition === "entering_channel" && entered) ||
        (alert.condition === "leaving_channel" && left)
      ) {
        direction = value >= baseline ? "up" : "down";
      }
      break;
    }
  }

  if (direction === null) {
    return {
      value,
      baseline,
      barTimestamp: bar.timestamp,
      trigger: null,
      skipped: "condition_not_met",
    };
  }
  return {
    value,
    baseline,
    barTimestamp: bar.timestamp,
    trigger: {
      timestamp: input.now,
      value,
      barTimestamp: bar.timestamp,
      direction,
    },
    skipped: null,
  };
}

// --- Cross-cell duplicate-fire claims ---------------------------------------

const ALERT_TRIGGER_CLAIM_TTL_MS = 6 * 60 * 60 * 1000;
const ALERT_TRIGGER_CLAIM_MAX_ENTRIES = 500;
const alertTriggerClaims = new Map<string, number>();

function pruneAlertTriggerClaims(now: number): void {
  for (const [key, timestamp] of alertTriggerClaims) {
    if (now - timestamp > ALERT_TRIGGER_CLAIM_TTL_MS) alertTriggerClaims.delete(key);
  }
  if (alertTriggerClaims.size <= ALERT_TRIGGER_CLAIM_MAX_ENTRIES) return;
  const overflow = alertTriggerClaims.size - ALERT_TRIGGER_CLAIM_MAX_ENTRIES;
  let removed = 0;
  for (const key of alertTriggerClaims.keys()) {
    alertTriggerClaims.delete(key);
    removed += 1;
    if (removed >= overflow) break;
  }
}

/**
 * Claim one firing in page-wide memory before notifying listeners. Several
 * workspace cells can hydrate the same persisted alert list and evaluate it at
 * the same time; because JavaScript evaluation is single-threaded this Map is
 * an atomic-enough compare-and-set for the browser tab. The key includes the
 * pre-fire trigger count, so resetting/re-arming can fire again while exact
 * simultaneous duplicates remain suppressed. It cannot coordinate separate
 * browser tabs or devices — that requires a backend.
 */
export function claimAlertTrigger(
  alert: Alert,
  trigger: AlertTrigger,
  now = trigger.timestamp,
): boolean {
  pruneAlertTriggerClaims(now);
  const key = [
    alert.id,
    alert.triggerCount ?? 0,
    trigger.barTimestamp ?? 0,
    trigger.direction ?? "none",
  ].join(":");
  if (alertTriggerClaims.has(key)) return false;
  alertTriggerClaims.set(key, now);
  return true;
}

// --- Measure ----------------------------------------------------------------

export interface MeasurePoint {
  price: number;
  timestamp: number;
  barIndex: number;
}

export interface MeasureResult {
  from: MeasurePoint;
  to: MeasurePoint;
  /** Absolute price difference */
  priceDiff: number;
  /** Percentage change from → to */
  pricePercent: number;
  /** Number of bars between the two points */
  bars: number;
  /** Time difference in milliseconds */
  timeDiff: number;
}

export interface MeasureState {
  /** Whether measure mode is active (waiting for clicks) */
  isActive: boolean;
  /** First point (set after first click) */
  fromPoint: MeasurePoint | null;
  /** Current measurement result (null until both points are set) */
  result: MeasureResult | null;
}

// --- Replay -----------------------------------------------------------------

export type ReplaySpeed = 1 | 2 | 5 | 10;

export interface ReplayState {
  /** Whether a replay session is active */
  isReplaying: boolean;
  /** Whether the replay is currently paused */
  isPaused: boolean;
  /** Current playback speed multiplier */
  speed: ReplaySpeed;
  /** Current bar index in the replay */
  barIndex: number;
  /** Total number of bars in the saved data */
  totalBars: number;
}
