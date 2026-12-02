import { useEffect } from "react";
import {
  formatAlertNotification,
  getAlertNotificationPermission,
  useAlerts,
} from "@/core/headless";

let sharedAudioContext: AudioContext | null = null;

export function playAlertSound() {
  void (async () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      sharedAudioContext ??= new Ctx();
      const ctx = sharedAudioContext;
      if (ctx.state === "suspended") {
        // Browsers may require a prior user gesture. Failure here is expected
        // and leaves the visual alert/history as the fallback.
        await ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.start();
      osc.stop(ctx.currentTime + 0.42);
    } catch {
      /* audio unavailable */
    }
  })();
}

function showBrowserNotification(alert: Parameters<typeof formatAlertNotification>[0]) {
  try {
    if (getAlertNotificationPermission() !== "granted") return;
    const { title, body } = formatAlertNotification(alert);
    const notification = new window.Notification(title, {
      body,
      tag: alert.id,
      silent: true,
    });
    notification.onclick = () => window.focus();
  } catch {
    /* notifications unavailable or blocked */
  }
}

/** Raise one explicit user-initiated test notification. Returns false when unavailable. */
export function testAlertNotification(title: string, body: string): boolean {
  try {
    if (getAlertNotificationPermission() !== "granted") return false;
    const notification = new window.Notification(title, {
      body,
      tag: "tickharbor-alert-test",
      silent: true,
    });
    notification.onclick = () => window.focus();
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a short beep and, when permission was explicitly granted in the alerts
 * dialog, raises a browser notification whenever a price alert fires.
 * Renders nothing. Sound remains the graceful fallback when notifications are
 * unsupported, denied, or blocked by the browser.
 */
export function AlertSound() {
  const { onAlertTriggered } = useAlerts();

  useEffect(
    () =>
      onAlertTriggered((alert) => {
        playAlertSound();
        showBrowserNotification(alert);
      }),
    [onAlertTriggered],
  );

  return null;
}
