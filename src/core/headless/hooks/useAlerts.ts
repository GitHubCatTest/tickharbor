import { useCallback, useState } from "react";
import type { Chart } from "klinecharts";
import {
  useKlinechartsUI,
  useKlinechartsUIDispatch,
} from "../provider/ChartTerminalContext";
import {
  getAlertEvaluationGranularity,
  getAlertFrequency,
  getAlertLineExtendData,
  getAlertOverlayLines,
  isAlertChannelCondition,
  isAlertEnabled,
  isAlertExpired,
  isValidAlertFrequency,
  isValidAlertTarget,
  validateAlertSpec,
  ALERT_CHANNEL_LOWER_OVERLAY_SUFFIX,
  type Alert,
  type AlertChannel,
  type AlertCondition,
  type AlertFrequency,
  type AlertEvaluationGranularity,
  type AlertTarget,
  type AlertComparison,
} from "../provider/featureTypes";
import { ensureAlertLineRegistered } from "../extensions";
import type { AlertLineExtendData } from "../extensions/overlays/alertLine";
import { removeOverlayScoped } from "../utils/overlays";

export type {
  Alert,
  AlertChannel,
  AlertCandleMetric,
  AlertCandleSource,
  AlertComparison,
  AlertCondition,
  AlertEvaluationBar,
  AlertEvaluationGranularity,
  AlertEvaluationInput,
  AlertEvaluationPeriod,
  AlertEvaluationResult,
  AlertEvaluationSkip,
  AlertFrequency,
  AlertOverlayLineSpec,
  AlertPlaceholderContext,
  AlertStatus,
  AlertTarget,
  AlertTrigger,
  AlertTriggerDirection,
} from "../provider/featureTypes";
export {
  applyAlertTrigger,
  claimAlertTrigger,
  evaluateAlert,
  getAlertEvaluationGranularity,
  getAlertFrequency,
  getAlertOverlayLines,
  getAlertPeriodDurationMs,
  getAlertStatus,
  getAlertTargetKind,
  getAlertTriggerPatch,
  isAlertBarComplete,
  isAlertChannelCondition,
  isAlertEnabled,
  isAlertExpired,
  isDuplicateAlertTrigger,
  isValidAlertChannel,
  isValidAlertComparison,
  isValidAlertEvaluationGranularity,
  isValidAlertExpiration,
  isValidAlertFrequency,
  isValidAlertTarget,
  renderAlertMessage,
  validateAlertSpec,
  MAX_ALERT_LOOKBACK_BARS,
  MAX_ALERT_PERCENT_THRESHOLD,
  MAX_ALERT_TARGET_TEXT_CHARS,
  MAX_ALERT_TRIGGER_HISTORY,
  MAX_ALERT_VOLUME_THRESHOLD,
} from "../provider/featureTypes";
export type { AlertLineExtendData } from "../extensions/overlays/alertLine";

export interface AddAlertOptions {
  /** Defaults to enabled. */
  enabled?: boolean;
  /** Defaults to one-shot (`"once"`). */
  frequency?: AlertFrequency;
  /** Inclusive lower/upper bounds, required by entering/leaving-channel alerts. */
  channel?: AlertChannel;
  /** Optional moving comparison series; omitted means the fixed `price` threshold. */
  comparison?: AlertComparison;
  /** Defaults to intrabar evaluation. */
  evaluation?: AlertEvaluationGranularity;
  /** Expiration time in ms epoch; null/undefined means open-ended. */
  expiresAt?: number | null;
}

/** Editable alert fields. Price/condition/target/channel/frequency edits re-arm the alert. */
export interface AlertUpdate {
  price?: number;
  condition?: AlertCondition;
  message?: string;
  enabled?: boolean;
  frequency?: AlertFrequency;
  extendData?: AlertLineExtendData;
  target?: AlertTarget;
  comparison?: AlertComparison;
  channel?: AlertChannel;
  evaluation?: AlertEvaluationGranularity;
  expiresAt?: number | null;
}

export type AlertNotificationPermission = NotificationPermission | "unsupported";

export interface UseAlertsReturn {
  alerts: Alert[];
  /**
   * Returns the new alert id, or "" when the input is invalid (the call is
   * ignored — a NaN/Infinity alert could never fire).
   */
  addAlert: (
    price: number,
    condition: AlertCondition,
    message?: string,
    extendData?: AlertLineExtendData,
    /** Alert target: price (default), an indicator figure value, or a candle metric. */
    target?: AlertTarget,
    options?: AddAlertOptions,
  ) => string;
  /**
   * Patch an existing alert. Returns false when the id is unknown or a supplied
   * value fails validation. Editing price/condition/target/channel/frequency re-arms it.
   */
  updateAlert: (id: string, updates: AlertUpdate) => boolean;
  /** Enable or disable an alert without deleting its history. */
  setAlertEnabled: (id: string, enabled: boolean) => boolean;
  /** Re-arm a fired one-shot alert while retaining its trigger history. */
  resetAlert: (id: string) => boolean;
  removeAlert: (id: string) => void;
  clearAlerts: () => void;
  /**
   * Register a callback fired when any alert crosses its target. Returns an
   * unsubscribe function. Multiple components can register simultaneously —
   * every registered listener is invoked on each firing (no longer
   * last-writer-wins).
   */
  onAlertTriggered: (callback: (alert: Alert) => void) => () => void;
  /** Current browser Notification permission, or "unsupported". */
  notificationPermission: AlertNotificationPermission;
  /**
   * Ask the browser for notification permission. Never throws; denied or
   * unsupported environments simply keep the in-app/sound fallback.
   */
  requestNotificationPermission: () => Promise<AlertNotificationPermission>;
}

// Ids carry a per-page-load session tag: a bare module counter restarts at 1
// on every reload and collided with the alerts hydrated from storage (same
// React key, and two overlays sharing one id — removing one hit both).
const ALERT_ID_SESSION = Math.random().toString(36).slice(2, 8);
let alertCounter = 0;

const ALERT_CONDITIONS: readonly AlertCondition[] = [
  "crossing_up",
  "crossing_down",
  "crossing",
  "greater_than",
  "less_than",
  "entering_channel",
  "leaving_channel",
];

/** Runtime guard for values arriving through imperative/public APIs. */
export function isValidAlertCondition(value: unknown): value is AlertCondition {
  return ALERT_CONDITIONS.includes(value as AlertCondition);
}

/** Read Notification permission without assuming the browser supports it. */
export function getAlertNotificationPermission(): AlertNotificationPermission {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return "unsupported";
    }
    return window.Notification.permission;
  } catch {
    return "unsupported";
  }
}

/** Default overlay text for an alert: explicit message, then formatted price. */
export function getAlertDefaultText(
  price: number,
  message?: string,
  precision = 2,
): string {
  if (message?.trim()) return message.trim();
  const digits =
    Number.isFinite(precision) && precision >= 0
      ? Math.min(20, Math.floor(precision))
      : 2;
  return price.toFixed(digits);
}

/** Default overlay text for the full definition, including channels and units. */
export function getAlertDefinitionDefaultText(
  spec: {
    price: number;
    condition: AlertCondition;
    target?: AlertTarget;
    comparison?: AlertComparison;
    channel?: AlertChannel;
  },
  message?: string,
  precision = 2,
): string {
  if (message?.trim()) return message.trim();
  const digits =
    Number.isFinite(precision) && precision >= 0
      ? Math.min(20, Math.floor(precision))
      : 2;
  const format = (value: number) => value.toFixed(digits);
  if (isAlertChannelCondition(spec.condition) && spec.channel) {
    return `${format(spec.channel.lower)}–${format(spec.channel.upper)}`;
  }
  if (spec.comparison) {
    return `${spec.comparison.indicatorId}.${spec.comparison.figureKey}`;
  }
  const base = format(spec.price);
  const unit = spec.target?.type === "candle" && spec.target.metric === "percent_move" ? "%" : "";
  if (spec.condition === "greater_than") return `> ${base}${unit}`;
  if (spec.condition === "less_than") return `< ${base}${unit}`;
  return `${base}${unit}`;
}

function notificationTargetText(alert: Alert): string {
  const target = alert.target ?? { type: "price" as const };
  if (target.type === "indicator") {
    return `${target.indicatorId} ${target.figureKey}`;
  }
  if (target.type === "drawing") {
    return "Drawing line";
  }
  if (target.type === "candle") {
    const source = target.source === "completed" ? "completed candle" : "live candle";
    const metric = target.metric === "volume" ? "volume" : "percent move";
    return `${source} ${metric}`;
  }
  return "Price";
}

function notificationConditionText(alert: Alert): string {
  switch (alert.condition) {
    case "crossing_up":
      return "crossed up";
    case "crossing_down":
      return "crossed down";
    case "crossing":
      return "crossed";
    case "greater_than":
      return "is above";
    case "less_than":
      return "is below";
    case "entering_channel":
      return "entered channel";
    case "leaving_channel":
      return "left channel";
  }
}

/** Build concise browser-notification content for a fired alert. */
export function formatAlertNotification(alert: Alert): {
  title: string;
  body: string;
} {
  const subject = notificationTargetText(alert);
  const condition = notificationConditionText(alert);
  const threshold = isAlertChannelCondition(alert.condition) && alert.channel
    ? `${alert.channel.lower}–${alert.channel.upper}`
    : alert.comparison
      ? `${alert.comparison.indicatorId}.${alert.comparison.figureKey}`
      : String(alert.price);
  return {
    title: "Price alert",
    body: alert.message?.trim() || `${subject} ${condition} ${threshold}`,
  };
}

function createAlertOverlay(chart: Chart, alert: Alert) {
  ensureAlertLineRegistered();
  for (const line of getAlertOverlayLines(alert)) {
    chart.createOverlay({
      name: "alertLine",
      id: line.id,
      groupId: "price_alerts",
      points: [{ value: line.price }],
      extendData: getAlertLineExtendData(alert),
      lock: true,
    });
  }
}

function removeAlertOverlays(chart: Chart, alertId: string) {
  // Remove both possible line ids rather than deriving them from the edited
  // alert: changing a channel alert into a threshold alert must not leave its
  // companion bound behind. Scoped removal keeps foreign overlays isolated.
  removeOverlayScoped(chart, { id: alertId, groupId: "price_alerts" });
  removeOverlayScoped(chart, {
    id: `${alertId}${ALERT_CHANNEL_LOWER_OVERLAY_SUFFIX}`,
    groupId: "price_alerts",
  });
}

/**
 * Headless hook for browser-local price, indicator, channel, and candle alerts.
 *
 * The alert list lives in the shared provider store, and the 1s crossing
 * poller + the `onAlertTriggered` listener are owned by the provider. This
 * means several `useAlerts()` instances (toolbar, list panel, sound trigger)
 * observe and mutate one synchronized list and share a single poller — they no
 * longer drift apart or each spawn their own interval.
 */
export function useAlerts(): UseAlertsReturn {
  const { state, dispatch } = useKlinechartsUI();
  const { alertTriggeredListenersRef } = useKlinechartsUIDispatch();
  const alerts = state.alerts;
  const [notificationPermission, setNotificationPermission] =
    useState<AlertNotificationPermission>(getAlertNotificationPermission);

  const addAlert = useCallback(
    (
      price: number,
      condition: AlertCondition,
      message?: string,
      extendData?: AlertLineExtendData,
      target?: AlertTarget,
      options?: AddAlertOptions,
    ): string => {
      // A non-finite price can never cross anything: the poller's comparisons
      // stay false forever and the overlay label renders "NaN". Ignore the
      // call instead of recording a dead alert. The full spec is validated as
      // one unit so condition/target/channel combinations cannot disagree.
      if (
        validateAlertSpec({
          price,
          condition,
          frequency: options?.frequency,
          target,
          comparison: options?.comparison,
          channel: options?.channel,
          evaluation: options?.evaluation,
          expiresAt: options?.expiresAt,
        }).length > 0
      ) {
        return "";
      }

      const id = `alert_${ALERT_ID_SESSION}_${++alertCounter}`;

      // Default label: explicit text → message → formatted definition (using
      // the symbol's precision when available).
      const precision = state.chart?.getSymbol()?.pricePrecision ?? 2;
      const resolvedExtendData: AlertLineExtendData = {
        ...extendData,
        text: extendData?.text ?? getAlertDefinitionDefaultText(
          { price, condition, target, comparison: options?.comparison, channel: options?.channel },
          message,
          precision,
        ),
      };

      const alert: Alert = {
        id,
        price,
        condition,
        message,
        triggered: false,
        // Arming time: the poller suppresses wick signals from bars that
        // opened before this moment (see Alert.createdAt).
        createdAt: Date.now(),
        extendData: resolvedExtendData,
        // Persist non-default behaviour only, so existing serialized alerts
        // stay compact and backwards compatible.
        ...(options?.enabled === false ? { enabled: false } : {}),
        ...(options?.frequency && options.frequency !== "once"
          ? { frequency: options.frequency }
          : {}),
        ...(options?.evaluation === "bar_close" ? { evaluation: "bar_close" } : {}),
        ...(typeof options?.expiresAt === "number" ? { expiresAt: options.expiresAt } : {}),
        // Persist the target only when it is non-default; omit the default
        // price target so existing serialized alerts stay compatible.
        ...(target && target.type !== "price" ? { target } : {}),
        ...(options?.comparison ? { comparison: { ...options.comparison } } : {}),
        ...(options?.channel ? { channel: { ...options.channel } } : {}),
      };

      // Use the granular ADD_ALERT action (not SET_ALERTS) so this append
      // composes with a concurrent trigger from the provider poller instead
      // of overwriting the list and reverting `triggered: true` flags.
      dispatch({ type: "ADD_ALERT", alert });

      if (state.chart) {
        createAlertOverlay(state.chart, alert);
      }

      return id;
    },
    [state.chart, dispatch],
  );

  const updateAlert = useCallback(
    (id: string, updates: AlertUpdate): boolean => {
      const current = state.alerts.find((a) => a.id === id);
      if (!current) return false;
      if (updates.enabled !== undefined && typeof updates.enabled !== "boolean") {
        return false;
      }

      const nextTarget = "target" in updates ? updates.target : current.target;
      const nextComparison = "comparison" in updates ? updates.comparison : current.comparison;
      const nextChannel = "channel" in updates ? updates.channel : current.channel;
      if (
        validateAlertSpec({
          price: updates.price ?? current.price,
          condition: updates.condition ?? current.condition,
          frequency: updates.frequency ?? current.frequency,
          target: nextTarget,
          comparison: nextComparison,
          channel: nextChannel,
          evaluation: updates.evaluation ?? current.evaluation,
          expiresAt: "expiresAt" in updates ? updates.expiresAt : current.expiresAt,
        }).length > 0
      ) {
        return false;
      }

      const patch: Partial<Omit<Alert, "id">> = {};
      if (updates.price !== undefined) patch.price = updates.price;
      if (updates.condition !== undefined) patch.condition = updates.condition;
      if ("message" in updates) patch.message = updates.message;
      if (updates.enabled !== undefined) patch.enabled = updates.enabled;
      if (updates.frequency !== undefined) patch.frequency = updates.frequency;
      if (updates.evaluation !== undefined) patch.evaluation = updates.evaluation;
      if ("expiresAt" in updates) patch.expiresAt = updates.expiresAt ?? undefined;
      if ("extendData" in updates) patch.extendData = updates.extendData;
      if ("channel" in updates) {
        patch.channel = updates.channel ? { ...updates.channel } : undefined;
      }
      if ("comparison" in updates) {
        patch.comparison = updates.comparison ? { ...updates.comparison } : undefined;
      }

      // Keep the overlay label in sync when editing the auto-generated inputs.
      // A custom extendData.text is preserved unless it exactly matches the old
      // generated value (the shape addAlert itself writes).
      if (
        !("extendData" in updates) &&
        (updates.price !== undefined ||
          updates.condition !== undefined ||
          "message" in updates ||
          "target" in updates ||
          "comparison" in updates ||
          "channel" in updates)
      ) {
        const precision = state.chart?.getSymbol()?.pricePrecision ?? 2;
        const oldGenerated = getAlertDefinitionDefaultText(
          {
            price: current.price,
            condition: current.condition,
            target: current.target,
            comparison: current.comparison,
            channel: current.channel,
          },
          current.message,
          precision,
        );
        if (!current.extendData?.text || current.extendData.text === oldGenerated) {
          patch.extendData = {
            ...current.extendData,
            text: getAlertDefinitionDefaultText(
              {
                price: updates.price ?? current.price,
                condition: updates.condition ?? current.condition,
                target: nextTarget,
                comparison: nextComparison,
                channel: nextChannel,
              },
              "message" in updates ? updates.message : current.message,
              precision,
            ),
          };
        }
      }
      if ("target" in updates) {
        patch.target =
          updates.target && updates.target.type !== "price"
            ? { ...updates.target }
            : undefined;
      }

      // Editing the observed level/direction is effectively creating a new
      // observation. Re-arm it while retaining the accumulated history.
      const rearm =
        updates.price !== undefined ||
        updates.condition !== undefined ||
        "target" in updates ||
        "comparison" in updates ||
        "channel" in updates ||
        (updates.frequency !== undefined &&
          updates.frequency !== getAlertFrequency(current)) ||
        (updates.evaluation !== undefined &&
          updates.evaluation !== getAlertEvaluationGranularity(current));
      if (rearm) {
        patch.triggered = false;
        // A changed definition must not inherit the previous level's same-bar
        // duplicate suppression signature.
        patch.lastTriggerBarTimestamp = undefined;
        patch.lastTriggerDirection = undefined;
      }

      dispatch({ type: "UPDATE_ALERT", id, updates: patch });

      const next: Alert = { ...current, ...patch, id };
      if (state.chart) {
        removeAlertOverlays(state.chart, id);
        createAlertOverlay(state.chart, next);
      }
      return true;
    },
    [state.alerts, state.chart, dispatch],
  );

  const setAlertEnabled = useCallback(
    (id: string, enabled: boolean) => updateAlert(id, { enabled }),
    [updateAlert],
  );

  const resetAlert = useCallback(
    (id: string): boolean => {
      if (!state.alerts.some((a) => a.id === id)) return false;
      dispatch({
        type: "UPDATE_ALERT",
        id,
        updates: {
          triggered: false,
          // Reset means the user deliberately re-arms the definition. Keeping
          // the same-bar signature would suppress the next legitimate touch.
          lastTriggerBarTimestamp: undefined,
          lastTriggerDirection: undefined,
        },
      });
      return true;
    },
    [state.alerts, dispatch],
  );

  const removeAlert = useCallback(
    (id: string) => {
      dispatch({ type: "REMOVE_ALERT", id });
      // Scoped removal: klinecharts v10 ignores groupId when id is set, so a
      // bare {id} could delete a foreign overlay on an id collision (see
      // utils/overlays).
      if (state.chart) {
        removeAlertOverlays(state.chart, id);
      }
    },
    [state.chart, dispatch],
  );

  const clearAlerts = useCallback(() => {
    // Remove every alert-line overlay at once via the shared groupId, then
    // clear the store. Avoids depending on `state.alerts` (which would make
    // this callback recreate whenever any alert changes).
    state.chart?.removeOverlay({ groupId: "price_alerts" });
    dispatch({ type: "CLEAR_ALERTS" });
  }, [state.chart, dispatch]);

  const onAlertTriggered = useCallback(
    (callback: (alert: Alert) => void) => {
      const set = alertTriggeredListenersRef.current;
      set.add(callback);
      return () => {
        set.delete(callback);
      };
    },
    [alertTriggeredListenersRef],
  );

  const requestNotificationPermission = useCallback(async () => {
    const initial = getAlertNotificationPermission();
    if (initial === "unsupported") return initial;
    try {
      const permission = await window.Notification.requestPermission();
      setNotificationPermission(permission);
      return permission;
    } catch {
      const current = getAlertNotificationPermission();
      setNotificationPermission(current);
      return current;
    }
  }, []);

  return {
    alerts,
    addAlert,
    updateAlert,
    setAlertEnabled,
    resetAlert,
    removeAlert,
    clearAlerts,
    onAlertTriggered,
    notificationPermission,
    requestNotificationPermission,
  };
}
