import { useEffect } from "react";
import {
  formatAlertNotification,
  getAlertNotificationPermission,
  useAlerts,
} from "@/core/headless";

import {
  getAlertSoundPreferences,
  type AlertSoundPreset,
  type AlertSoundPreferences,
} from "@/features/alerts/alertSoundPreferences";

let sharedAudioContext: AudioContext | null = null;

interface AlertToneSpec {
  frequency: number;
  start: number;
  duration: number;
  type: OscillatorType;
}

function clampPlaybackVolume(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

const ALERT_SOUND_PATTERNS: Record<AlertSoundPreset, readonly AlertToneSpec[]> = {
  beep: [{ frequency: 880, start: 0, duration: 0.4, type: "sine" }],
  chime: [
    { frequency: 659.25, start: 0, duration: 0.12, type: "sine" },
    { frequency: 880, start: 0.12, duration: 0.12, type: "sine" },
    { frequency: 1318.5, start: 0.24, duration: 0.18, type: "sine" },
  ],
  pulse: [
    { frequency: 740, start: 0, duration: 0.09, type: "square" },
    { frequency: 740, start: 0.13, duration: 0.09, type: "square" },
    { frequency: 988, start: 0.26, duration: 0.12, type: "square" },
  ],
};

/** Play the configured alert tone. Browser autoplay rejection is non-fatal. */
export function playAlertSound(preferences = getAlertSoundPreferences()) {
  if (!preferences.enabled || preferences.volume <= 0) return;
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
      const peakGain = 0.25 * clampPlaybackVolume(preferences.volume);
      for (const tone of ALERT_SOUND_PATTERNS[preferences.preset]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = ctx.currentTime + tone.start;
        const end = start + tone.duration;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = tone.type;
        osc.frequency.setValueAtTime(tone.frequency, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, end);
        osc.start(start);
        osc.stop(end + 0.02);
      }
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
 * Plays the configured browser-local sound and, when permission was explicitly
 * granted in the alerts dialog, raises a browser notification whenever an
 * alert fires. Renders nothing. Sound remains the graceful fallback when
 * notifications are unsupported, denied, or blocked by the browser.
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
