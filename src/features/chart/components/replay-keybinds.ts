/**
 * Pure replay keyboard logic, extracted so the keypress → action mapping is
 * unit-testable without mounting the chart or the playback interval.
 *
 * Bindings (active only while a replay session is active):
 * - Space            toggle play/pause
 * - ArrowRight/Left  seek one bar forward/backward (Shift: 10 bars)
 * - Home/End         seek to the first/last revealed position
 *
 * Seeking always pauses playback (the `seekTo` contract), matching
 * TradingView's bar-replay behavior where manual navigation interrupts
 * playback.
 */

/** Bars jumped per arrow keypress with and without Shift. */
export const REPLAY_ARROW_STEP = 1;
export const REPLAY_ARROW_STEP_SHIFT = 10;

export type ReplayKeyAction =
  | { type: "togglePause" }
  | { type: "seek"; index: number };

export interface ReplayKeyContext {
  /** Current replay position (number of leading bars revealed). */
  barIndex: number;
  /** Total bars in the replay buffer. */
  totalBars: number;
  /** Whether Shift was held — widens arrow seeks. */
  shiftKey?: boolean;
}

function clampTarget(index: number, totalBars: number): number {
  return Math.max(0, Math.min(totalBars, index));
}

/**
 * Resolve a keypress to a replay action, or `null` when the key is not a
 * replay binding. Returns `null` as well when the action would be a no-op
 * (seeking to the current position), so callers can skip `preventDefault`
 * and let the browser handle the key normally.
 */
export function resolveReplayKeypress(
  key: string,
  context: ReplayKeyContext,
): ReplayKeyAction | null {
  const { barIndex, totalBars, shiftKey } = context;

  if (key === " ") {
    return { type: "togglePause" };
  }

  const step = shiftKey ? REPLAY_ARROW_STEP_SHIFT : REPLAY_ARROW_STEP;

  if (key === "ArrowRight" || key === "ArrowLeft") {
    const delta = key === "ArrowRight" ? step : -step;
    const target = clampTarget(barIndex + delta, totalBars);
    if (target === barIndex) return null;
    return { type: "seek", index: target };
  }

  if (key === "Home") {
    if (barIndex === 0) return null;
    return { type: "seek", index: 0 };
  }

  if (key === "End") {
    if (barIndex === totalBars) return null;
    return { type: "seek", index: totalBars };
  }

  return null;
}

/** Keys claimed by the replay bindings — used by the conflict audit. */
export const REPLAY_KEYPRESS_KEYS = [
  " ",
  "ArrowRight",
  "ArrowLeft",
  "Home",
  "End",
] as const;

/**
 * Whether the key is owned by the replay bindings at all. Callers use this to
 * `preventDefault` even when {@link resolveReplayKeypress} reports a no-op
 * (e.g. Home at the first bar) so the browser does not scroll the page.
 */
export function isReplayKeypress(key: string): boolean {
  return (REPLAY_KEYPRESS_KEYS as readonly string[]).includes(key);
}
