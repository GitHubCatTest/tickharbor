import { describe, expect, it } from "vitest";
import {
  clampReplayIndex,
  replayBarsPerTick,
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
