import { describe, expect, it } from "vitest";
import {
  isReplayKeypress,
  REPLAY_ARROW_STEP,
  REPLAY_ARROW_STEP_SHIFT,
  resolveReplayKeypress,
} from "./replay-keybinds";

const ctx = (barIndex: number, totalBars = 100, shiftKey = false) => ({
  barIndex,
  totalBars,
  shiftKey,
});

describe("resolveReplayKeypress", () => {
  it("toggles play/pause on Space", () => {
    expect(resolveReplayKeypress(" ", ctx(5))).toEqual({ type: "togglePause" });
  });

  it("seeks one bar per arrow keypress without Shift", () => {
    expect(REPLAY_ARROW_STEP).toBe(1);
    expect(resolveReplayKeypress("ArrowRight", ctx(5))).toEqual({
      type: "seek",
      index: 6,
    });
    expect(resolveReplayKeypress("ArrowLeft", ctx(5))).toEqual({
      type: "seek",
      index: 4,
    });
  });

  it("widens arrow seeks with Shift", () => {
    expect(REPLAY_ARROW_STEP_SHIFT).toBe(10);
    expect(resolveReplayKeypress("ArrowRight", ctx(5, 100, true))).toEqual({
      type: "seek",
      index: 15,
    });
    expect(resolveReplayKeypress("ArrowLeft", ctx(15, 100, true))).toEqual({
      type: "seek",
      index: 5,
    });
  });

  it("clamps seeks into the replay window", () => {
    expect(resolveReplayKeypress("ArrowRight", ctx(98, 100, true))).toEqual({
      type: "seek",
      index: 100,
    });
    expect(resolveReplayKeypress("ArrowLeft", ctx(2, 100, true))).toEqual({
      type: "seek",
      index: 0,
    });
  });

  it("seeks to the window edges on Home/End", () => {
    expect(resolveReplayKeypress("Home", ctx(30))).toEqual({
      type: "seek",
      index: 0,
    });
    expect(resolveReplayKeypress("End", ctx(30))).toEqual({
      type: "seek",
      index: 100,
    });
  });

  it("reports no-ops as null so callers can skip acting", () => {
    expect(resolveReplayKeypress("ArrowLeft", ctx(0))).toBeNull();
    expect(resolveReplayKeypress("ArrowRight", ctx(100))).toBeNull();
    expect(resolveReplayKeypress("Home", ctx(0))).toBeNull();
    expect(resolveReplayKeypress("End", ctx(100))).toBeNull();
  });

  it("ignores unbound keys", () => {
    expect(resolveReplayKeypress("a", ctx(5))).toBeNull();
    expect(resolveReplayKeypress("Enter", ctx(5))).toBeNull();
    expect(resolveReplayKeypress("ArrowUp", ctx(5))).toBeNull();
  });
});

describe("isReplayKeypress", () => {
  it("claims every bound key even when the action would be a no-op", () => {
    // Home/End scroll the page natively, so the boundary no-op cases must
    // still be owned (and preventDefault-ed) by the replay handler.
    for (const key of [" ", "ArrowRight", "ArrowLeft", "Home", "End"]) {
      expect(isReplayKeypress(key)).toBe(true);
    }
  });

  it("does not claim unrelated keys", () => {
    expect(isReplayKeypress("r")).toBe(false);
    expect(isReplayKeypress("ArrowUp")).toBe(false);
    expect(isReplayKeypress("PageDown")).toBe(false);
  });
});
