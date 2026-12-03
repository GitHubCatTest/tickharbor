import { useCallback, useEffect, useRef } from "react";
import {
  useKlinechartsUI,
  useKlinechartsUIDispatch,
} from "../provider/ChartTerminalContext";
import type { ReplaySpeed } from "../provider/featureTypes";

export type { ReplaySpeed } from "../provider/featureTypes";

/**
 * Upper bound on `chart.resetData()` calls per second during playback.
 *
 * klinecharts v10 exposes no incremental data API (only `setDataLoader` +
 * `resetData`), so every replayed bar costs a full O(n) reload: slice the
 * buffer, rebuild the data list, recalculate every indicator, redraw. A
 * session therefore does O(n²) work. Playback above this rate advances several
 * bars per tick instead, which cuts the total proportionally while keeping the
 * wall-clock pace (and, at these speeds, the visible result) the same.
 */
const MAX_RELOADS_PER_SECOND = 6;

/**
 * Clamp a replay window position to the deterministic range [0, totalBars].
 * Non-finite input is treated as the start rather than producing NaN state.
 */
export function clampReplayIndex(index: number, totalBars: number): number {
  const total = Number.isFinite(totalBars) ? Math.max(0, Math.floor(totalBars)) : 0;
  if (!Number.isFinite(index)) return 0;
  return Math.min(total, Math.max(0, Math.floor(index)));
}

/** Number of bars advanced on each playback tick for a speed multiplier. */
export function replayBarsPerTick(
  speed: number,
  maxReloadsPerSecond = MAX_RELOADS_PER_SECOND,
): number {
  const normalizedSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const cap =
    Number.isFinite(maxReloadsPerSecond) && maxReloadsPerSecond > 0
      ? maxReloadsPerSecond
      : MAX_RELOADS_PER_SECOND;
  return Math.max(1, Math.ceil(normalizedSpeed / cap));
}

/** Interval that preserves wall-clock pace for grouped playback ticks. */
export function replayTickIntervalMs(
  speed: number,
  maxReloadsPerSecond = MAX_RELOADS_PER_SECOND,
): number {
  const normalizedSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  return (1000 * replayBarsPerTick(speed, maxReloadsPerSecond)) / normalizedSpeed;
}

export interface ReplayAdvanceStep {
  /** Clamped index the window should move to. */
  nextIndex: number;
  /** True when the step reveals the final bar of the buffer. */
  reachedEnd: boolean;
  /**
   * True when there is nothing to render — either the session already reached
   * the end or the clamped index equals the current one. Callers must skip
   * the O(n) chart reload in this case.
   */
  noOp: boolean;
}

/**
 * Pure state-machine step for forward playback: given the current window
 * index, a requested bar count and the buffer length, decide the next index.
 * Extracted so the boundary behavior (clamp at the end, no-op detection,
 * non-finite input normalization) is unit-testable without a chart.
 */
export function replayAdvanceStep(
  currentIndex: number,
  count: number,
  totalBars: number,
): ReplayAdvanceStep {
  const total = Number.isFinite(totalBars) ? Math.max(0, Math.floor(totalBars)) : 0;
  const idx = clampReplayIndex(currentIndex, total);
  if (idx >= total) {
    return { nextIndex: idx, reachedEnd: true, noOp: true };
  }
  const step = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
  const next = clampReplayIndex(idx + step, total);
  return {
    nextIndex: next,
    reachedEnd: next === total,
    noOp: next === idx,
  };
}

/**
 * Whether a new session may re-save the chart data. Starting mid-playback
 * would overwrite the saved buffer with the truncated (partially played)
 * chart data, permanently losing the unplayed tail — but a session that ran
 * to completion shows the full buffer, so re-saving it loses nothing.
 */
export function replayStartWouldLoseData(
  isReplaying: boolean,
  savedLength: number,
  currentIndex: number,
): boolean {
  if (!isReplaying) return false;
  const finishedNaturally = savedLength > 0 && currentIndex >= savedLength;
  return !finishedNaturally;
}

export interface UseReplayOptions {
  /**
   * Replay at most the last N bars of the loaded history (opt-in).
   *
   * Per-bar cost grows with the buffer size, so capping it is the only way to
   * keep very long histories smooth. The bars before the window never appear —
   * they are not skipped, they are outside the replayed range.
   */
  maxBars?: number;
}

export interface UseReplayReturn {
  /** Whether a replay session is active */
  isReplaying: boolean;
  /** Whether the replay is currently paused */
  isPaused: boolean;
  /** Current playback speed multiplier */
  speed: ReplaySpeed;
  /** Current replay position: number of leading bars revealed (0..totalBars) */
  barIndex: number;
  /** Total number of bars in the saved data */
  totalBars: number;
  /**
   * Timestamp (ms epoch) of the newest revealed bar, or `null` before the
   * first bar is revealed / outside a session. Derived from the provider-owned
   * saved buffer, so it stays correct no matter which mounted instance drove
   * the last advance.
   */
  currentBarTimestamp: number | null;
  /** Start replaying from the beginning */
  startReplay: () => void;
  /** Stop replay and restore original data */
  stopReplay: () => void;
  /** Toggle play/pause */
  togglePause: () => void;
  /** Advance one bar while paused */
  stepForward: () => void;
  /** Go back one bar while paused */
  stepBackward: () => void;
  /** Seek to a replay position (number of leading bars revealed). Pauses playback. */
  seekTo: (index: number) => void;
  /** Change the playback speed */
  setSpeed: (speed: ReplaySpeed) => void;
}

/**
 * Headless hook for historical data replay (bar-by-bar playback).
 *
 * Loads the current chart data, clears the chart, then progressively adds
 * bars back one at a time at the configured speed.
 *
 * Replay control state lives in the shared provider store and the playback
 * interval + data buffers are owned by the provider (accessed through stable
 * refs). This guarantees a single playback session even when `useReplay()` is
 * mounted in several components (e.g. toolbar + bottom controls + status bar):
 * starting in one and stepping in another drives the same timer and buffer.
 */
export function useReplay(options?: UseReplayOptions): UseReplayReturn {
  const maxBars = options?.maxBars;
  const { state, dispatch } = useKlinechartsUI();
  const { replayIntervalRef, replaySavedDataRef, replayIndexRef, replayActiveRef } =
    useKlinechartsUIDispatch();

  const { isReplaying, isPaused, speed, barIndex, totalBars } = state.replay;

  const clearInterval_ = useCallback(() => {
    if (replayIntervalRef.current !== null) {
      clearInterval(replayIntervalRef.current);
      replayIntervalRef.current = null;
    }
  }, [replayIntervalRef]);

  // Продвинуть окно реплея на `count` баров (по умолчанию 1).
  //
  // klinecharts v10 owns data through the DataLoader; the imperative
  // updateData/clearData API was removed. The replay-aware DataLoader
  // (createDataLoader, wired by ChartCanvas) serves the saved buffer truncated
  // to [0, replayIndexRef.current), so advancing the index and asking the chart
  // to reload renders the next bar(s). One reload costs O(n) (slice + full
  // indicator recalc), so advancing several bars per tick is what keeps fast
  // playback affordable — see MAX_RELOADS_PER_SECOND.
  const advanceBars = useCallback(
    (count: number) => {
      if (!state.chart) return;

      const data = replaySavedDataRef.current;
      const idx = replayIndexRef.current;

      const { nextIndex, reachedEnd, noOp } = replayAdvanceStep(idx, count, data.length);
      if (noOp) {
        if (reachedEnd) {
          // Replay finished — stop the interval but keep replay state
          clearInterval_();
          dispatch({ type: "SET_REPLAY", replay: { isPaused: true } });
        }
        // Nothing to render — skip the reload (a no-op resetData still
        // rebuilds the whole dataList and recalculates every indicator).
        return;
      }

      replayIndexRef.current = nextIndex;
      state.chart.resetData();
      if (reachedEnd) clearInterval_();
      dispatch({
        type: "SET_REPLAY",
        replay: { barIndex: nextIndex, ...(reachedEnd ? { isPaused: true } : {}) },
      });
    },
    [state.chart, clearInterval_, replaySavedDataRef, replayIndexRef, dispatch],
  );

  const addNextBar = useCallback(() => {
    advanceBars(1);
  }, [advanceBars]);

  // Indirection ref so the interval closure always calls the current
  // `advanceBars` without restarting playback when its deps change.
  const advanceBarsRef = useRef(advanceBars);
  useEffect(() => {
    advanceBarsRef.current = advanceBars;
  });

  const startInterval = useCallback(
    (currentSpeed: ReplaySpeed) => {
      clearInterval_();
      // Cap the reload rate: each tick costs O(n) (DataLoader slice + full
      // indicator recalculation), and a session performs n / barsPerTick ticks —
      // i.e. O(n²) work with barsPerTick = 1. Above MAX_RELOADS_PER_SECOND the
      // eye cannot resolve single bars anyway, so advance in groups and keep
      // the wall-clock pace (interval = barsPerTick / speed) identical.
      const barsPerTick = replayBarsPerTick(currentSpeed);
      replayIntervalRef.current = setInterval(
        () => advanceBarsRef.current(barsPerTick),
        replayTickIntervalMs(currentSpeed),
      );
    },
    [clearInterval_, replayIntervalRef],
  );

  const startReplay = useCallback(() => {
    if (!state.chart) return;
    // Guard against double-start: re-saving mid-playback would truncate the
    // buffer (see replayStartWouldLoseData).
    if (
      replayStartWouldLoseData(
        isReplaying,
        replaySavedDataRef.current.length,
        replayIndexRef.current,
      )
    ) {
      return;
    }

    const dataList = state.chart.getDataList();
    if (!dataList || dataList.length === 0) return;

    // Save a copy of the original data, optionally trimmed to the last
    // `maxBars` (see UseReplayOptions.maxBars).
    replaySavedDataRef.current =
      maxBars !== undefined && maxBars > 0 && dataList.length > maxBars
        ? dataList.slice(-maxBars)
        : [...dataList];
    replayIndexRef.current = 0;

    // Activate the replay-aware DataLoader intercept synchronously (before
    // resetData) so it serves the saved buffer instead of hitting the live
    // datafeed. With index 0 the slice is empty, rendering a cleared chart.
    replayActiveRef.current = true;
    dispatch({
      type: "SET_REPLAY",
      replay: {
        totalBars: replaySavedDataRef.current.length,
        barIndex: 0,
        isReplaying: true,
        isPaused: false,
      },
    });

    state.chart.resetData();

    // Start the playback interval
    startInterval(speed);
  }, [state.chart, state.symbol, state.period, speed, startInterval, isReplaying, replaySavedDataRef, replayIndexRef, replayActiveRef, maxBars, dispatch]);

  // Stop the replay session automatically when the symbol or period changes.
  // The dataLoader reloads the chart with the new symbol's bars, but without
  // this guard the playback interval keeps replaying the OLD symbol's saved
  // data on top of it, silently mixing two symbols' candles.
  useEffect(() => {
    if (isReplaying) {
      stopReplay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.symbol, state.period]);

  const stopReplay = useCallback(() => {
    if (!state.chart) return;

    clearInterval_();

    // Restore original data. Flip the replay flag BEFORE resetData() so the
    // replay-aware DataLoader delegates to the live datafeed, which reloads the
    // original bars. (replayActiveRef is synced from state via an effect, which
    // runs too late here, so we set it synchronously.)
    replayActiveRef.current = false;
    if (replaySavedDataRef.current.length > 0) {
      state.chart.resetData();
    }

    replaySavedDataRef.current = [];
    replayIndexRef.current = 0;

    dispatch({
      type: "SET_REPLAY",
      replay: { isReplaying: false, isPaused: false, barIndex: 0, totalBars: 0 },
    });
  }, [state.chart, clearInterval_, replaySavedDataRef, replayIndexRef, replayActiveRef, dispatch]);

  const togglePause = useCallback(() => {
    if (!isReplaying) return;

    if (isPaused) {
      // Resume
      startInterval(speed);
      dispatch({ type: "SET_REPLAY", replay: { isPaused: false } });
    } else {
      // Pause
      clearInterval_();
      dispatch({ type: "SET_REPLAY", replay: { isPaused: true } });
    }
  }, [isReplaying, isPaused, speed, startInterval, clearInterval_, dispatch]);

  const stepForward = useCallback(() => {
    if (!isReplaying || !isPaused) return;
    addNextBar();
  }, [isReplaying, isPaused, addNextBar]);

  const stepBackward = useCallback(() => {
    if (!isReplaying || !isPaused || !state.chart) return;
    const idx = replayIndexRef.current;
    const next = clampReplayIndex(idx - 1, replaySavedDataRef.current.length);
    if (next === idx) return;

    // Shrink the replay window by one and reload — the replay-aware DataLoader
    // serves [0, next) from the saved buffer.
    replayIndexRef.current = next;
    state.chart.resetData();
    dispatch({ type: "SET_REPLAY", replay: { barIndex: next } });
  }, [isReplaying, isPaused, state.chart, replaySavedDataRef, replayIndexRef, dispatch]);

  const seekTo = useCallback(
    (targetIndex: number) => {
      if (!isReplaying || !state.chart) return;
      const data = replaySavedDataRef.current;
      const clamped = clampReplayIndex(targetIndex, data.length);

      // Pause if playing
      clearInterval_();

      // Jump the replay window to the target index and reload.
      replayIndexRef.current = clamped;
      state.chart.resetData();
      dispatch({
        type: "SET_REPLAY",
        replay: { isPaused: true, barIndex: clamped },
      });
    },
    [isReplaying, state.chart, clearInterval_, replaySavedDataRef, replayIndexRef, dispatch],
  );

  const setSpeed = useCallback(
    (newSpeed: ReplaySpeed) => {
      if (!Number.isFinite(newSpeed) || newSpeed <= 0) return;
      dispatch({ type: "SET_REPLAY", replay: { speed: newSpeed } });

      // If currently playing, restart the interval with the new speed
      if (isReplaying && !isPaused) {
        startInterval(newSpeed);
      }
    },
    [isReplaying, isPaused, startInterval, dispatch],
  );

  // barIndex is reducer state, so this recomputes exactly when the revealed
  // window changes; the saved buffer itself is immutable during a session.
  const currentBarTimestamp =
    isReplaying && barIndex > 0
      ? replaySavedDataRef.current[barIndex - 1]?.timestamp ?? null
      : null;

  return {
    isReplaying,
    isPaused,
    speed,
    barIndex,
    totalBars,
    currentBarTimestamp,
    startReplay,
    stopReplay,
    togglePause,
    stepForward,
    stepBackward,
    seekTo,
    setSpeed,
  };
}
