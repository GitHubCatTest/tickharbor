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

/**
 * How often an alert may fire. `"once"` is the backwards-compatible default.
 * `"once_per_bar"` remains armed like a repeating alert but suppresses every
 * additional crossing observed on the same chart bar, regardless of direction.
 */
export type AlertFrequency = "once" | "once_per_bar" | "repeating";

/**
 * When an alert is evaluated. `"intrabar"` is the backwards-compatible default
 * and uses live-bar touch evidence; `"bar_close"` waits for a completed bar and
 * evaluates closes only, at most once for that bar.
 */
export type AlertEvaluationGranularity = "intrabar" | "bar_close";

/** Derived user-facing state of an alert. */
export type AlertStatus = "active" | "triggered" | "disabled" | "expired";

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
  /**
   * User message with supported placeholders rendered at firing time. Missing
   * values render as empty strings; unknown placeholders remain literal text.
   */
  message?: string;
}

/** Maximum stored trigger events per alert; the count itself is unbounded. */
export const MAX_ALERT_TRIGGER_HISTORY = 20;
/** Maximum aggregated notification-center entries persisted per provider. */
export const MAX_ALERT_NOTIFICATION_HISTORY = 100;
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
    }
  | {
      type: "drawing";
      /**
       * Id of a supported horizontal/trend drawing overlay. The drawing supplies
       * the comparison level dynamically, so moving the drawing moves the alert.
       */
      overlayId: string;
    };

/**
 * Optional dynamic series compared with the observed target. Omitting this
 * field preserves the legacy fixed numeric `price` threshold. The initial
 * browser-local implementation supports an indicator figure because the chart
 * already exposes aligned figure values for every loaded bar.
 */
export type AlertComparison = {
  type: "indicator";
  /** Indicator id as registered with klinecharts (or a bare indicator name). */
  indicatorId: string;
  /** Figure key whose value supplies the moving comparison level. */
  figureKey: string;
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
  /**
   * Optional moving comparison series. When present, `price` remains only the
   * finite backwards-compatible display/ordering value and is not the level
   * used by crossing/edge evaluation. Dynamic comparisons are intentionally
   * disallowed for channel conditions and drawing targets.
   */
  comparison?: AlertComparison;
  /** Inclusive lower/upper bounds required by entering/leaving-channel alerts. */
  channel?: AlertChannel;
  /**
   * Expiration time (ms epoch). `undefined` and `null` are open-ended. An
   * expired alert remains visible/persisted but does not evaluate or fire.
   */
  expiresAt?: number | null;
  /**
   * Intrabar or once-per-bar-close evaluation. Optional for backwards
   * compatibility; `undefined` means `"intrabar"`.
   */
  evaluation?: AlertEvaluationGranularity;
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
  return alert.frequency === "repeating" || alert.frequency === "once_per_bar"
    ? alert.frequency
    : "once";
}

/** Evaluation granularity with backwards-compatible defaulting. */
export function getAlertEvaluationGranularity(alert: Alert): AlertEvaluationGranularity {
  return alert.evaluation === "bar_close" ? "bar_close" : "intrabar";
}

/** True once an explicit expiration time has passed. Open-ended alerts never expire. */
export function isAlertExpired(alert: Pick<Alert, "expiresAt">, now = Date.now()): boolean {
  return (
    typeof alert.expiresAt === "number" &&
    Number.isFinite(alert.expiresAt) &&
    alert.expiresAt <= now
  );
}

/** Derive the display status without trusting stale denormalized fields. */
export function getAlertStatus(alert: Alert, now = Date.now()): AlertStatus {
  if (isAlertExpired(alert, now)) return "expired";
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
  return value === "once" || value === "once_per_bar" || value === "repeating";
}

/** Runtime guard for dynamic comparison series. */
export function isValidAlertComparison(value: unknown): value is AlertComparison {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  if (keys.join("\0") !== ["figureKey", "indicatorId", "type"].join("\0")) return false;
  const comparison = value as Partial<AlertComparison>;
  return (
    comparison.type === "indicator" &&
    isBoundedTargetText(comparison.indicatorId) &&
    isBoundedTargetText(comparison.figureKey)
  );
}

/** Runtime guard for evaluation granularity values. */
export function isValidAlertEvaluationGranularity(
  value: unknown,
): value is AlertEvaluationGranularity {
  return value === "intrabar" || value === "bar_close";
}

/**
 * Runtime guard for expiration values. Past finite times are valid — they are
 * simply expired — while non-finite/non-positive timestamps cannot represent a
 * meaningful datetime in this product surface.
 */
export function isValidAlertExpiration(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value > 0)
  );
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
  if (target.type === "drawing") {
    return (
      keys.size === 2 &&
      keys.has("type") &&
      keys.has("overlayId") &&
      isBoundedTargetText((target as { overlayId?: unknown }).overlayId)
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
  comparison?: unknown;
  channel?: unknown;
  evaluation?: unknown;
  expiresAt?: unknown;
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
  if (input.comparison !== undefined && !isValidAlertComparison(input.comparison)) {
    errors.push("comparison_invalid");
  }
  if (
    input.evaluation !== undefined &&
    !isValidAlertEvaluationGranularity(input.evaluation)
  ) {
    errors.push("evaluation_invalid");
  }
  if (input.expiresAt !== undefined && !isValidAlertExpiration(input.expiresAt)) {
    errors.push("expiration_invalid");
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
    if (target?.type === "candle" || target?.type === "drawing") {
      errors.push("channel_target_invalid");
    }
  } else if (input.channel !== undefined) {
    // Rejecting an unused channel is deliberate: otherwise an import could
    // look like a channel alert while behaving as a single-threshold alert.
    errors.push("channel_unexpected");
  }

  if (input.comparison !== undefined) {
    if (channelCondition) {
      // A channel is already a two-sided dynamic range; combining it with a
      // moving comparison would make the persisted definition ambiguous.
      errors.push("comparison_unexpected");
    }
    if (target?.type === "drawing") {
      // A drawing target already means "price versus this moving drawing"; a
      // second moving comparison cannot be represented honestly.
      errors.push("comparison_target_invalid");
    }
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
): "price" | "indicator" | "drawing" | AlertCandleMetric {
  const target = alert.target ?? { type: "price" as const };
  if (target.type === "indicator") return "indicator";
  if (target.type === "drawing") return "drawing";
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
  if (trigger.barTimestamp === undefined) return false;
  if (alert.lastTriggerBarTimestamp !== trigger.barTimestamp) return false;
  // Bar-close granularity means one evaluation opportunity per bar, regardless
  // of direction. The explicit once-per-bar frequency applies the same cap to
  // intrabar evaluation. Plain repeating intrabar alerts keep the historical
  // directional signature so a real opposite-direction crossing inside the
  // same forming bar can still fire.
  if (
    getAlertEvaluationGranularity(alert) === "bar_close" ||
    getAlertFrequency(alert) === "once_per_bar"
  ) {
    return true;
  }
  return (
    trigger.direction !== undefined &&
    alert.lastTriggerDirection === trigger.direction
  );
}

// --- Safe alert-message placeholders -----------------------------------------

export interface AlertPlaceholderContext {
  /** Symbol ticker, when the hosting chart exposes one. */
  ticker?: string | null;
  /** Close of the observed chart bar. */
  close?: number | null;
  /** Observed bar timestamp or firing time (ms epoch). */
  time?: number | null;
  /** Observed target value. */
  value?: number | null;
  /** Observed indicator figure value. */
  figure?: number | null;
  /** Observed dynamic-comparison value. */
  comparison?: number | null;
  /** Symbol/display precision used for numeric placeholders. */
  precision?: number | null;
}

const ALERT_PLACEHOLDER_RE = /\{\{\s*(ticker|close|time|value|figure|comparison)\s*\}\}/gi;

function formatPlaceholderNumber(value: number, precision: number | null | undefined): string {
  if (!Number.isFinite(value)) return "";
  const digits =
    typeof precision === "number" && Number.isFinite(precision)
      ? Math.max(0, Math.min(8, Math.floor(precision)))
      : 2;
  // Fixed first, then trim only insignificant zeroes. This is deterministic
  // across locales while preserving useful precision for crypto price pairs.
  return value.toFixed(digits).replace(/(?:\.0+|(\.\d*?)0+)$/, "$1");
}

/**
 * Render a small, explicit placeholder vocabulary. This is deliberately a
 * replacement-only mechanism — no expressions, property lookup, or eval — so a
 * persisted/imported message cannot execute code. Supported placeholders with
 * missing values render as an empty string; unsupported placeholder-shaped text
 * is left untouched, making both behaviours deterministic.
 */
export function renderAlertMessage(
  message: string,
  context: AlertPlaceholderContext,
): string {
  return message.replace(ALERT_PLACEHOLDER_RE, (_match, rawName: string) => {
    const name = rawName.toLowerCase();
    if (name === "ticker") return context.ticker ?? "";
    if (name === "close") return formatPlaceholderNumber(context.close ?? Number.NaN, context.precision);
    if (name === "value") return formatPlaceholderNumber(context.value ?? Number.NaN, context.precision);
    if (name === "figure") {
      return formatPlaceholderNumber(context.figure ?? Number.NaN, context.precision);
    }
    if (name === "comparison") {
      return formatPlaceholderNumber(context.comparison ?? Number.NaN, context.precision);
    }
    const time = context.time;
    if (typeof time !== "number" || !Number.isFinite(time)) return "";
    const date = new Date(time);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  });
}

// --- Aggregated in-app alert notifications ------------------------------------

export type AlertNotificationKind = "trigger" | "test";

/** One entry in the provider-owned, persisted notification center. */
export interface AlertNotificationEntry {
  id: string;
  kind: AlertNotificationKind;
  /** Source alert for real firings; omitted for explicit test entries. */
  alertId?: string;
  timestamp: number;
  title: string;
  message: string;
  value?: number;
  barTimestamp?: number;
  direction?: AlertTriggerDirection;
  /**
   * Wall-clock time when the user marked the entry read. Omitted means unread;
   * optional so notification histories written before status management remain
   * valid without migration.
   */
  readAt?: number;
}

const MAX_ALERT_NOTIFICATION_TEXT_CHARS = 500;

function isBoundedNotificationText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ALERT_NOTIFICATION_TEXT_CHARS
  );
}

/** Strict shape guard used when hydrating persisted notification history. */
export function isValidAlertNotificationEntry(
  value: unknown,
): value is AlertNotificationEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const allowedKeys = new Set([
    "id",
    "kind",
    "alertId",
    "timestamp",
    "title",
    "message",
    "value",
    "barTimestamp",
    "direction",
    "readAt",
  ]);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) return false;
  const entry = value as Partial<AlertNotificationEntry>;
  if (!isBoundedNotificationText(entry.id)) return false;
  if (entry.kind !== "trigger" && entry.kind !== "test") return false;
  if (entry.kind === "trigger" && !isBoundedNotificationText(entry.alertId)) return false;
  if (
    typeof entry.timestamp !== "number" ||
    !Number.isFinite(entry.timestamp) ||
    entry.timestamp < 0
  ) {
    return false;
  }
  if (!isBoundedNotificationText(entry.title)) return false;
  if (typeof entry.message !== "string" || entry.message.length > MAX_ALERT_NOTIFICATION_TEXT_CHARS) {
    return false;
  }
  if (
    entry.value !== undefined &&
    (typeof entry.value !== "number" || !Number.isFinite(entry.value))
  ) return false;
  if (
    entry.barTimestamp !== undefined &&
    (typeof entry.barTimestamp !== "number" || !Number.isFinite(entry.barTimestamp))
  ) return false;
  if (
    entry.readAt !== undefined &&
    (typeof entry.readAt !== "number" || !Number.isFinite(entry.readAt) || entry.readAt < 0)
  ) return false;
  return entry.direction === undefined || entry.direction === "up" || entry.direction === "down";
}

/** Deterministic id for one alert firing; duplicate simultaneous firings collapse. */
export function getAlertNotificationId(alert: Alert, trigger: AlertTrigger): string {
  return [
    "alert",
    alert.id,
    // The post-fire count makes re-armed future firings unique while remaining
    // independent of wall-clock milliseconds (which can differ across cells).
    (alert.triggerCount ?? 0) + 1,
    trigger.barTimestamp ?? 0,
    trigger.direction ?? "none",
  ].join(":");
}

/** Build the persisted notification-center representation of one firing. */
export function createAlertNotificationEntry(
  alert: Alert,
  trigger: AlertTrigger,
  title = "Price alert",
): AlertNotificationEntry {
  return {
    id: getAlertNotificationId(alert, trigger),
    kind: "trigger",
    alertId: alert.id,
    timestamp: trigger.timestamp,
    title,
    message: trigger.message ?? alert.message?.trim() ?? "",
    ...(Number.isFinite(trigger.value) ? { value: trigger.value } : {}),
    ...(trigger.barTimestamp !== undefined ? { barTimestamp: trigger.barTimestamp } : {}),
    ...(trigger.direction !== undefined ? { direction: trigger.direction } : {}),
  };
}

/**
 * Append an entry in newest-first order, collapse a duplicate id, and enforce
 * the persisted cap. Sorting by timestamp makes hydration plus out-of-order
 * test entries deterministic instead of insertion-order dependent.
 */
export function appendAlertNotification(
  entries: readonly AlertNotificationEntry[],
  entry: AlertNotificationEntry,
): AlertNotificationEntry[] {
  return [entry, ...entries.filter((item) => item.id !== entry.id)]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_ALERT_NOTIFICATION_HISTORY);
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
  if (target.type === "candle" || target.type === "drawing") return [];
  // A dynamic comparison has no fixed price-axis level. Drawing `price` here
  // would be especially misleading because that legacy field is only retained
  // for finite backwards-compatible ordering/display.
  if (alert.comparison !== undefined) return [];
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
  /**
   * Latest previously sampled dynamic-comparison value for this alert. This is
   * required for indicator/candle targets because those series are armed from
   * the evaluator's first observation rather than retroactively from history.
   */
  previousComparisonValue?: number | null;
  /** Chart period, needed to decide whether the newest candle is complete. */
  period?: AlertEvaluationPeriod;
  /** Wall-clock evaluation time (ms epoch). */
  now: number;
  /**
   * Reads an indicator figure at the observed bar. Implementations that do not
   * accept the optional index are still compatible with intrabar evaluation.
   */
  readIndicatorValue?: (
    indicatorId: string,
    figureKey: string,
    barIndex?: number,
  ) => number | null;
  /**
   * Reads the price level of a supported horizontal/trend drawing at the
   * observed bar. Returning null means the drawing is absent or not applicable.
   */
  readDrawingValue?: (overlayId: string, barTimestamp: number, barIndex: number) => number | null;
}

export type AlertEvaluationSkip =
  | "invalid"
  | "no_data"
  | "disabled"
  | "expired"
  | "already_triggered"
  | "no_baseline"
  | "condition_not_met"
  | null;

export interface AlertEvaluationResult {
  /** Observed target value, even when the alert is inactive or does not fire. */
  value: number | null;
  /** Baseline value used for edge/crossing detection. */
  baseline: number | null;
  /** Observed dynamic-comparison value when the alert uses one. */
  comparison?: number | null;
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
      comparison: alert.comparison,
      channel: alert.channel,
      evaluation: alert.evaluation,
      expiresAt: alert.expiresAt,
    }).length > 0
  ) {
    return emptyEvaluation("invalid");
  }
  const bars = input.bars;
  if (!bars.length) return emptyEvaluation("no_data");

  const target = alert.target ?? { type: "price" as const };
  const granularity = getAlertEvaluationGranularity(alert);
  let observedIndex = bars.length - 1;
  // Bar-close evaluation deliberately uses only a completed bar. A candle
  // target marked `"completed"` has the same requirement even when the alert
  // otherwise uses the legacy intrabar granularity.
  const requiresCompletedBar =
    granularity === "bar_close" ||
    (target.type === "candle" && target.source === "completed");
  if (requiresCompletedBar) {
    const newest = bars[observedIndex];
    if (!isAlertBarComplete(newest.timestamp, input.period, input.now)) {
      observedIndex -= 1;
    }
  }
  const bar = bars[observedIndex];
  if (!bar) return emptyEvaluation("no_data");

  // Dynamic comparison values are cached within this single evaluation so the
  // current level and (when applicable) the baseline level do not query the
  // chart twice for the same bar.
  const comparisonCache = new Map<number, number | null>();
  const comparisonAt = (index: number): number | null => {
    if (comparisonCache.has(index)) return comparisonCache.get(index) ?? null;
    const levelBar = bars[index];
    const raw = alert.comparison && levelBar
      ? input.readIndicatorValue?.(
          alert.comparison.indicatorId,
          alert.comparison.figureKey,
          index,
        ) ?? null
      : null;
    const valueAtIndex =
      typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    comparisonCache.set(index, valueAtIndex);
    return valueAtIndex;
  };

  const levelAt = (index: number): number | null => {
    if (target.type === "drawing") {
      const levelBar = bars[index];
      if (!levelBar) return null;
      const level = input.readDrawingValue?.(target.overlayId, levelBar.timestamp, index) ?? null;
      return typeof level === "number" && Number.isFinite(level) ? level : null;
    }
    if (alert.comparison) return comparisonAt(index);
    return alert.price;
  };

  let value: number | null = null;
  if (target.type === "indicator") {
    value = input.readIndicatorValue?.(target.indicatorId, target.figureKey, observedIndex) ?? null;
  } else if (target.type === "candle") {
    value = candleMetricValue(bars, observedIndex, target);
  } else {
    // Drawing targets still observe the main-symbol price; the drawing supplies
    // the moving comparison level rather than the observed series.
    value = Number.isFinite(bar.close) ? bar.close : null;
  }
  // Keep refreshing the comparison baseline even when the observed target is
  // unavailable or the alert is inactive. Re-enabling/resetting therefore
  // starts from the latest inactive-period observation rather than a stale one.
  const comparisonValue = alert.comparison ? comparisonAt(observedIndex) : undefined;
  const comparisonResult: Pick<AlertEvaluationResult, "comparison"> =
    alert.comparison ? { comparison: comparisonValue ?? null } : {};
  if (value === null || !Number.isFinite(value)) {
    return { value: null, baseline: null, ...comparisonResult, barTimestamp: bar.timestamp, trigger: null, skipped: "no_data" };
  }

  const usesPriceSeries = target.type === "price" || target.type === "drawing";
  const barPredatesAlert =
    alert.createdAt != null && bar.timestamp < alert.createdAt;
  const previousBar = observedIndex > 0 ? bars[observedIndex - 1] : null;
  const previousBarClose =
    previousBar && Number.isFinite(previousBar.close) ? previousBar.close : null;
  let baseline = input.previousValue ?? null;
  // Preserve the original price-crossing baseline: the prior FINAL bar close
  // is the far side of the crossing, while the forming bar's high/low supplies
  // the intrabar touch signal. Drawing targets use the same price series.
  // Indicator and candle series use their sampled value so they cannot fire
  // for history that predates the evaluator.
  if (!barPredatesAlert && usesPriceSeries && previousBarClose !== null) {
    baseline = previousBarClose;
  }

  const inactiveSkip: AlertEvaluationSkip = !isAlertEnabled(alert)
    ? "disabled"
    : isAlertExpired(alert, input.now)
      ? "expired"
      : alert.triggered
        ? "already_triggered"
        : null;
  if (inactiveSkip) {
    return { value, baseline, ...comparisonResult, barTimestamp: bar.timestamp, trigger: null, skipped: inactiveSkip };
  }
  if (baseline === null || !Number.isFinite(baseline)) {
    return { value, baseline, ...comparisonResult, barTimestamp: bar.timestamp, trigger: null, skipped: "no_baseline" };
  }

  const level = levelAt(observedIndex);
  // Price observations are anchored to the prior bar close, so their dynamic
  // comparison baseline is also read at the prior bar. Indicator/candle series
  // deliberately use the evaluator's previous samples instead: reading prior
  // indicator history here would let a newly armed alert fire retroactively.
  const baselineLevel = target.type === "drawing"
    ? levelAt(observedIndex - 1)
    : alert.comparison
      ? usesPriceSeries
        ? comparisonAt(observedIndex - 1)
        : input.previousComparisonValue ?? null
      : alert.price;
  if (level === null || baselineLevel === null || !Number.isFinite(baselineLevel)) {
    return { value, baseline, ...comparisonResult, barTimestamp: bar.timestamp, trigger: null, skipped: "no_data" };
  }

  // Wick evidence is intrabar-only by design. Bar-close alerts answer "did the
  // close cross?" and therefore ignore a touch that retraced before the close.
  const useWickEvidence = usesPriceSeries && granularity === "intrabar";
  const barHigh =
    useWickEvidence && typeof bar.high === "number" && Number.isFinite(bar.high)
      ? bar.high
      : null;
  const barLow =
    useWickEvidence && typeof bar.low === "number" && Number.isFinite(bar.low)
      ? bar.low
      : null;
  const touched =
    !barPredatesAlert &&
    barLow !== null &&
    barHigh !== null &&
    barLow <= level &&
    barHigh >= level;

  let direction: AlertTriggerDirection | null = null;
  switch (alert.condition) {
    case "crossing_up":
      if (baseline < baselineLevel && (value >= level || touched)) direction = "up";
      break;
    case "crossing_down":
      if (baseline > baselineLevel && (value <= level || touched)) direction = "down";
      break;
    case "crossing":
      if (baseline < baselineLevel && (value >= level || touched)) direction = "up";
      else if (baseline > baselineLevel && (value <= level || touched)) direction = "down";
      break;
    case "greater_than": {
      const wickActive = barHigh !== null && !barPredatesAlert && barHigh > level;
      const active = value > level || wickActive;
      if (!(baseline > baselineLevel) && active) direction = "up";
      break;
    }
    case "less_than": {
      const wickActive = barLow !== null && !barPredatesAlert && barLow < level;
      const active = value < level || wickActive;
      if (!(baseline < baselineLevel) && active) direction = "down";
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
      ...comparisonResult,
      barTimestamp: bar.timestamp,
      trigger: null,
      skipped: "condition_not_met",
    };
  }
  return {
    value,
    baseline,
    ...comparisonResult,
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
