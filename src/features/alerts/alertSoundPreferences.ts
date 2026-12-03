import { useCallback, useSyncExternalStore } from "react";

export type AlertSoundPreset = "beep" | "chime" | "pulse";

export interface AlertSoundPreferences {
  /** Master browser-local sound switch. Visual/in-app notifications are unaffected. */
  enabled: boolean;
  preset: AlertSoundPreset;
  /** Linear gain multiplier in the inclusive range 0..1. */
  volume: number;
}

export const DEFAULT_ALERT_SOUND_PREFERENCES: AlertSoundPreferences = {
  enabled: true,
  preset: "beep",
  volume: 0.8,
};

const ALERT_SOUND_STORAGE_KEY = "tickharbor:alert-sound:v1";

let cachedPreferences = DEFAULT_ALERT_SOUND_PREFERENCES;
let preferencesLoaded = false;
const preferenceListeners = new Set<() => void>();

function isValidSoundPreset(value: unknown): value is AlertSoundPreset {
  return value === "beep" || value === "chime" || value === "pulse";
}

function clampSoundVolume(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : DEFAULT_ALERT_SOUND_PREFERENCES.volume;
}

function normalizeSoundPreferences(value: unknown): AlertSoundPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return DEFAULT_ALERT_SOUND_PREFERENCES;
  }
  const candidate = value as Partial<AlertSoundPreferences>;
  return {
    enabled: candidate.enabled !== false,
    preset: isValidSoundPreset(candidate.preset)
      ? candidate.preset
      : DEFAULT_ALERT_SOUND_PREFERENCES.preset,
    volume: clampSoundVolume(candidate.volume),
  };
}

function readStoredSoundPreferences(): AlertSoundPreferences {
  if (!preferencesLoaded) {
    preferencesLoaded = true;
    try {
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(ALERT_SOUND_STORAGE_KEY);
        cachedPreferences = raw
          ? normalizeSoundPreferences(JSON.parse(raw))
          : DEFAULT_ALERT_SOUND_PREFERENCES;
      }
    } catch {
      cachedPreferences = DEFAULT_ALERT_SOUND_PREFERENCES;
    }
  }
  return cachedPreferences;
}

/** Read the browser-local sound preference object (stable until saved). */
export function getAlertSoundPreferences(): AlertSoundPreferences {
  return readStoredSoundPreferences();
}

function notifySoundPreferenceListeners(): void {
  preferenceListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Listener errors must not prevent other alert UI instances from updating.
    }
  });
}

/** Persist sound preferences locally; no backend or secret-bearing setting is involved. */
export function setAlertSoundPreferences(next: AlertSoundPreferences): void {
  cachedPreferences = normalizeSoundPreferences(next);
  preferencesLoaded = true;
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ALERT_SOUND_STORAGE_KEY, JSON.stringify(cachedPreferences));
    }
  } catch {
    // Quota/private-mode failure is non-fatal: the in-memory preference still
    // applies consistently for this page load.
  }
  notifySoundPreferenceListeners();
}

/** Subscribe to same-tab and cross-tab sound preference changes. */
export function subscribeAlertSoundPreferences(listener: () => void): () => void {
  preferenceListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== ALERT_SOUND_STORAGE_KEY) return;
    preferencesLoaded = false;
    readStoredSoundPreferences();
    listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    preferenceListeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** React accessor used by the alert center. */
export function useAlertSoundPreferences(): {
  preferences: AlertSoundPreferences;
  updatePreferences: (patch: Partial<AlertSoundPreferences>) => void;
} {
  const preferences = useSyncExternalStore(
    subscribeAlertSoundPreferences,
    getAlertSoundPreferences,
    getAlertSoundPreferences,
  );
  const updatePreferences = useCallback(
    (patch: Partial<AlertSoundPreferences>) => {
      setAlertSoundPreferences({ ...getAlertSoundPreferences(), ...patch });
    },
    [],
  );
  return { preferences, updatePreferences };
}
