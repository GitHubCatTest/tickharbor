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

export type AlertCondition = "crossing_up" | "crossing_down" | "crossing";

/** How often an alert may fire. `"once"` is the backwards-compatible default. */
export type AlertFrequency = "once" | "repeating";

/** Derived user-facing state of an alert. */
export type AlertStatus = "active" | "triggered" | "disabled";

/** Direction of a threshold crossing. */
export type AlertTriggerDirection = "up" | "down";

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

/**
 * What an alert watches. Defaults to a price level on the main symbol; an
 * `indicator` target watches a specific figure series value (e.g. RSI
 * crossing 70, MACD signal crossover).
 */
export type AlertTarget =
  | { type: "price" }
  | {
      type: "indicator";
      /** Indicator id as registered with klinecharts (e.g. `sub_RSI_TV`). */
      indicatorId: string;
      /** Figure key whose value is compared (e.g. `rsi`, `macd`, `signal`). */
      figureKey: string;
    };

export interface Alert {
  id: string;
  /**
   * The threshold the target is compared against. For a `price` target this is
   * a price level; for an `indicator` target it is the indicator value to
   * cross (e.g. 70 for RSI overbought).
   */
  price: number;
  condition: AlertCondition;
  message?: string;
  triggered: boolean;
  /**
   * What the alert watches. Omit / `"price"` for the classic price-crossing
   * behaviour; use `"indicator"` for indicator-value crossing.
   */
  target?: AlertTarget;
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
  const triggerHistory = [
    ...(Array.isArray(alert.triggerHistory) ? alert.triggerHistory : []),
    trigger,
  ].slice(-MAX_ALERT_TRIGGER_HISTORY);
  return {
    ...alert,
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
