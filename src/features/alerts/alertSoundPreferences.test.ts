import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ALERT_SOUND_PREFERENCES,
  getAlertSoundPreferences,
  setAlertSoundPreferences,
  subscribeAlertSoundPreferences,
} from "./alertSoundPreferences";

describe("alert sound preferences", () => {
  it("normalizes and round-trips browser-local preferences", () => {
    setAlertSoundPreferences({ enabled: false, preset: "pulse", volume: 0.35 });
    expect(getAlertSoundPreferences()).toEqual({ enabled: false, preset: "pulse", volume: 0.35 });

    setAlertSoundPreferences({
      enabled: true,
      preset: "invalid" as never,
      volume: 2,
    });
    expect(getAlertSoundPreferences()).toEqual({
      enabled: true,
      preset: DEFAULT_ALERT_SOUND_PREFERENCES.preset,
      volume: 1,
    });
  });

  it("clamps negative and non-finite volume values safely", () => {
    setAlertSoundPreferences({ enabled: true, preset: "beep", volume: -1 });
    expect(getAlertSoundPreferences().volume).toBe(0);
    setAlertSoundPreferences({ enabled: true, preset: "beep", volume: Number.NaN });
    expect(getAlertSoundPreferences().volume).toBe(DEFAULT_ALERT_SOUND_PREFERENCES.volume);
  });

  it("notifies same-tab subscribers exactly once per save", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAlertSoundPreferences(listener);
    setAlertSoundPreferences({ enabled: true, preset: "chime", volume: 0.5 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setAlertSoundPreferences(DEFAULT_ALERT_SOUND_PREFERENCES);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
