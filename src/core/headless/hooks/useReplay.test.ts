import { describe, expect, it } from "vitest";
import {
  clampReplayIndex,
  replayAdvanceStep,
  replayBarsPerTick,
  replayStartWouldLoseData,
  replayTickIntervalMs,
} from "./useReplay";

describe("clampReplayIndex", () => {
  it("clamps positions into the inclusive replay window", () => {
    expect(clampReplayIndex(-2, 10)).toBe(0);
    expect(clampReplayIndex(3, 10)).toBe(3);
    expect(clampReplayIndex(12, 10)).toBe(10);
  });

  it("normalizes fractional and non-finite input deterministically", () => {
    expect(clampReplayIndex(2.8, 10)).toBe(2);
    expect(clampReplayIndex(Number.NaN, 10)).toBe(0);
    expect(clampReplayIndex(Number.POSITIVE_INFINITY, 10)).toBe(0);
    expect(clampReplayIndex(3, Number.NaN)).toBe(0);
  });
});

describe("playback tick math", () => {
  it("uses one bar per tick at or below the reload cap", () => {
    expect(replayBarsPerTick(1)).toBe(1);
    expect(replayBarsPerTick(5)).toBe(1);
    expect(replayBarsPerTick(6)).toBe(1);
  });

  it("groups bars above the reload cap while preserving wall-clock pace", () => {
    expect(replayBarsPerTick(10)).toBe(2);
    expect(replayTickIntervalMs(1)).toBe(1000);
    expect(replayTickIntervalMs(10)).toBe(200);
  });

  it("normalizes invalid speeds to deterministic 1x playback", () => {
    expect(replayBarsPerTick(Number.NaN)).toBe(1);
    expect(replayBarsPerTick(0)).toBe(1);
    expect(replayTickIntervalMs(Number.NEGATIVE_INFINITY)).toBe(1000);
  });
});

describe("replayAdvanceStep", () => {
  it("advances within the buffer without reaching the end", () => {
    expect(replayAdvanceStep(3, 1, 10)).toEqual({
      nextIndex: 4,
      reachedEnd: false,
      noOp: false,
    });
  });

  it("clamps grouped ticks at the buffer end and flags completion", () => {
    expect(replayAdvanceStep(8, 5, 10)).toEqual({
      nextIndex: 10,
      reachedEnd: true,
      noOp: false,
    });
  });

  it("is a completed no-op once the index is at or past the end", () => {
    expect(replayAdvanceStep(10, 1, 10)).toEqual({
      nextIndex: 10,
      reachedEnd: true,
      noOp: true,
    });
    expect(replayAdvanceStep(12, 1, 10).noOp).toBe(true);
  });

  it("treats an empty buffer as already finished", () => {
    expect(replayAdvanceStep(0, 1, 0)).toEqual({
      nextIndex: 0,
      reachedEnd: true,
      noOp: true,
    });
  });

  it("normalizes non-finite counts to a single bar step", () => {
    expect(replayAdvanceStep(3, Number.NaN, 10).nextIndex).toBe(4);
    expect(replayAdvanceStep(3, 0, 10).nextIndex).toBe(4);
    expect(replayAdvanceStep(3, 2.9, 10).nextIndex).toBe(5);
  });

  it("clamps out-of-range current indexes before stepping", () => {
    expect(replayAdvanceStep(-5, 1, 10).nextIndex).toBe(1);
    expect(replayAdvanceStep(Number.NaN, 1, 10).nextIndex).toBe(1);
  });
});

describe("replayStartWouldLoseData", () => {
  it("allows starting when no session is active", () => {
    expect(replayStartWouldLoseData(false, 100, 40)).toBe(false);
  });

  it("blocks restarting mid-playback to protect the unplayed tail", () => {
    expect(replayStartWouldLoseData(true, 100, 40)).toBe(true);
    expect(replayStartWouldLoseData(true, 100, 0)).toBe(true);
  });

  it("allows restarting a session that ran to completion", () => {
    expect(replayStartWouldLoseData(true, 100, 100)).toBe(false);
    expect(replayStartWouldLoseData(true, 100, 120)).toBe(false);
  });

  it("blocks restarting when the buffer was never populated", () => {
    expect(replayStartWouldLoseData(true, 0, 0)).toBe(true);
  });
});
