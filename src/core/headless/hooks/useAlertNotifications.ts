import { useCallback } from "react";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import type { AlertNotificationEntry } from "../provider/featureTypes";
import { MAX_ALERT_NOTIFICATION_HISTORY } from "../provider/featureTypes";

export type { AlertNotificationEntry, AlertNotificationKind } from "../provider/featureTypes";
export {
  appendAlertNotification,
  createAlertNotificationEntry,
  isValidAlertNotificationEntry,
  MAX_ALERT_NOTIFICATION_HISTORY,
} from "../provider/featureTypes";

export interface UseAlertNotificationsReturn {
  /** Aggregated trigger/test entries, newest first, capped and persisted by the provider. */
  notifications: AlertNotificationEntry[];
  /** Remove every in-app notification entry without touching alert definitions. */
  clearNotifications: () => void;
  /** Remove one entry without touching its source alert or other history. */
  removeNotification: (id: string) => boolean;
  /** Mark one entry read (or unread when `read` is false). */
  setNotificationRead: (id: string, read?: boolean) => boolean;
  /** Mark every currently unread entry read at one shared timestamp. */
  markAllNotificationsRead: () => void;
  /**
   * Add an explicit user-initiated test entry. Returns false when title or
   * message is empty after trimming; no browser permission is required because
   * this is the in-app center rather than the Notification API.
   */
  addTestNotification: (title: string, message: string) => boolean;
}

const TEST_NOTIFICATION_SESSION = Math.random().toString(36).slice(2, 8);
let testNotificationCounter = 0;

/** Access the provider-owned aggregated browser-local notification center. */
export function useAlertNotifications(): UseAlertNotificationsReturn {
  const { state, dispatch } = useKlinechartsUI();
  const clearNotifications = useCallback(() => {
    dispatch({ type: "CLEAR_ALERT_NOTIFICATIONS" });
  }, [dispatch]);

  const removeNotification = useCallback(
    (id: string): boolean => {
      if (!state.alertNotifications.some((entry) => entry.id === id)) return false;
      dispatch({ type: "REMOVE_ALERT_NOTIFICATION", id });
      return true;
    },
    [state.alertNotifications, dispatch],
  );

  const setNotificationRead = useCallback(
    (id: string, read = true): boolean => {
      if (!state.alertNotifications.some((entry) => entry.id === id)) return false;
      dispatch({
        type: "SET_ALERT_NOTIFICATION_READ",
        id,
        readAt: read ? Date.now() : undefined,
      });
      return true;
    },
    [state.alertNotifications, dispatch],
  );

  const markAllNotificationsRead = useCallback(() => {
    dispatch({ type: "MARK_ALL_ALERT_NOTIFICATIONS_READ", readAt: Date.now() });
  }, [dispatch]);

  const addTestNotification = useCallback(
    (title: string, message: string): boolean => {
      const trimmedTitle = title.trim();
      const trimmedMessage = message.trim();
      if (!trimmedTitle || !trimmedMessage) return false;
      const timestamp = Date.now();
      dispatch({
        type: "ADD_ALERT_NOTIFICATION",
        entry: {
          id: `test_${TEST_NOTIFICATION_SESSION}_${++testNotificationCounter}`,
          kind: "test",
          timestamp,
          title: trimmedTitle.slice(0, 500),
          message: trimmedMessage.slice(0, 500),
        },
      });
      return true;
    },
    [dispatch],
  );

  return {
    notifications: state.alertNotifications.slice(0, MAX_ALERT_NOTIFICATION_HISTORY),
    clearNotifications,
    removeNotification,
    setNotificationRead,
    markAllNotificationsRead,
    addTestNotification,
  };
}
