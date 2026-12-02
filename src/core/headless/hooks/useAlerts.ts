import { useCallback, useState } from "react";
import type { Chart } from "klinecharts";
import {
  useKlinechartsUI,
  useKlinechartsUIDispatch,
} from "../provider/ChartTerminalContext";
import {
  getAlertFrequency,
  getAlertLineExtendData,
  isAlertEnabled,
  type Alert,
  type AlertCondition,
  type AlertFrequency,
  type AlertTarget,
} from "../provider/featureTypes";
import { ensureAlertLineRegistered } from "../extensions";
import type { AlertLineExtendData } from "../extensions/overlays/alertLine";
import { removeOverlayScoped } from "../utils/overlays";

export type {
  Alert,
  AlertCondition,
  AlertFrequency,
  AlertStatus,
  AlertTarget,
  AlertTrigger,
  AlertTriggerDirection,
} from "../provider/featureTypes";
export {
  applyAlertTrigger,
  isDuplicateAlertTrigger,
  getAlertFrequency,
  getAlertStatus,
  isAlertEnabled,
  MAX_ALERT_TRIGGER_HISTORY,
} from "../provider/featureTypes";
export type { AlertLineExtendData } from "../extensions/overlays/alertLine";

export interface AddAlertOptions {
  /** Defaults to enabled. */
  enabled?: boolean;
  /** Defaults to one-shot (`"once"`). */
  frequency?: AlertFrequency;
}

/** Editable alert fields. Price/condition/target/frequency edits re-arm the alert. */
export interface AlertUpdate {
  price?: number;
  condition?: AlertCondition;
  message?: string;
  enabled?: boolean;
  frequency?: AlertFrequency;
  extendData?: AlertLineExtendData;
  target?: AlertTarget;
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
    /** Alert target: price (default) or an indicator figure value. */
    target?: AlertTarget,
    options?: AddAlertOptions,
  ) => string;
  /**
   * Patch an existing alert. Returns false when the id is unknown or a supplied
   * value fails validation. Editing price/condition/target/frequency re-arms it.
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
];

/** Runtime guard for values arriving through imperative/public APIs. */
export function isValidAlertCondition(value: unknown): value is AlertCondition {
  return ALERT_CONDITIONS.includes(value as AlertCondition);
}

/** Runtime guard for alert frequency values. */
export function isValidAlertFrequency(value: unknown): value is AlertFrequency {
  return value === "once" || value === "repeating";
}

/** Runtime guard for price/indicator alert targets. */
export function isValidAlertTarget(value: unknown): value is AlertTarget {
  if (!value || typeof value !== "object") return false;
  const target = value as {
    type?: unknown;
    indicatorId?: unknown;
    figureKey?: unknown;
  };
  if (target.type === "price") return true;
  return (
    target.type === "indicator" &&
    typeof target.indicatorId === "string" &&
    target.indicatorId.length > 0 &&
    typeof target.figureKey === "string" &&
    target.figureKey.length > 0
  );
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

/** Build concise browser-notification content for a fired alert. */
export function formatAlertNotification(alert: Alert): {
  title: string;
  body: string;
} {
  const subject =
    alert.target?.type === "indicator"
      ? `${alert.target.indicatorId} ${alert.target.figureKey}`
      : "Price";
  const condition =
    alert.condition === "crossing_up"
      ? "crossed up"
      : alert.condition === "crossing_down"
        ? "crossed down"
        : "crossed";
  return {
    title: "Price alert",
    body: alert.message?.trim() || `${subject} ${condition} ${alert.price}`,
  };
}

function createAlertOverlay(chart: Chart, alert: Alert) {
  ensureAlertLineRegistered();
  chart.createOverlay({
    name: "alertLine",
    id: alert.id,
    groupId: "price_alerts",
    points: [{ value: alert.price }],
    extendData: getAlertLineExtendData(alert),
    lock: true,
  });
}

/**
 * Headless hook for price-crossing alerts.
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
      // call instead of recording a dead alert.
      if (!Number.isFinite(price) || !isValidAlertCondition(condition)) return "";
      if (
        options?.frequency !== undefined &&
        !isValidAlertFrequency(options.frequency)
      ) {
        return "";
      }
      if (target !== undefined && !isValidAlertTarget(target)) return "";

      const id = `alert_${ALERT_ID_SESSION}_${++alertCounter}`;

      // Default label: explicit text → message → formatted price (using the
      // symbol's precision when available).
      const precision = state.chart?.getSymbol()?.pricePrecision ?? 2;
      const resolvedExtendData: AlertLineExtendData = {
        ...extendData,
        text: extendData?.text ?? getAlertDefaultText(price, message, precision),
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
        ...(options?.frequency === "repeating" ? { frequency: "repeating" } : {}),
        // Persist the target only when it's an indicator alert; omit for the
        // default price target so existing serialized alerts stay compatible.
        ...(target && target.type === "indicator" ? { target } : {}),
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
      if (updates.price !== undefined && !Number.isFinite(updates.price)) return false;
      if (
        updates.condition !== undefined &&
        !isValidAlertCondition(updates.condition)
      ) {
        return false;
      }
      if (
        updates.frequency !== undefined &&
        !isValidAlertFrequency(updates.frequency)
      ) {
        return false;
      }
      if (updates.enabled !== undefined && typeof updates.enabled !== "boolean") {
        return false;
      }
      if (updates.target !== undefined && !isValidAlertTarget(updates.target)) {
        return false;
      }

      const patch: Partial<Omit<Alert, "id">> = {};
      if (updates.price !== undefined) patch.price = updates.price;
      if (updates.condition !== undefined) patch.condition = updates.condition;
      if ("message" in updates) patch.message = updates.message;
      if (updates.enabled !== undefined) patch.enabled = updates.enabled;
      if (updates.frequency !== undefined) patch.frequency = updates.frequency;
      if ("extendData" in updates) patch.extendData = updates.extendData;

      // Keep the overlay label in sync when editing the auto-generated inputs.
      // A custom extendData.text is preserved unless it exactly matches the old
      // generated value (the shape addAlert itself writes).
      if (
        !("extendData" in updates) &&
        (updates.price !== undefined || "message" in updates)
      ) {
        const precision = state.chart?.getSymbol()?.pricePrecision ?? 2;
        const oldGenerated = getAlertDefaultText(
          current.price,
          current.message,
          precision,
        );
        if (!current.extendData?.text || current.extendData.text === oldGenerated) {
          patch.extendData = {
            ...current.extendData,
            text: getAlertDefaultText(
              updates.price ?? current.price,
              "message" in updates ? updates.message : current.message,
              precision,
            ),
          };
        }
      }
      if ("target" in updates) {
        patch.target =
          updates.target && updates.target.type === "indicator"
            ? updates.target
            : undefined;
      }

      // Editing the observed level/direction is effectively creating a new
      // observation. Re-arm it while retaining the accumulated history.
      const rearm =
        updates.price !== undefined ||
        updates.condition !== undefined ||
        "target" in updates ||
        (updates.frequency !== undefined &&
          updates.frequency !== getAlertFrequency(current));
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
        removeOverlayScoped(state.chart, { id, groupId: "price_alerts" });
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
      dispatch({ type: "UPDATE_ALERT", id, updates: { triggered: false } });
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
        removeOverlayScoped(state.chart, { id, groupId: "price_alerts" });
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
