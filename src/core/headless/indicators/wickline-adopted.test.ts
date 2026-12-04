import { describe, expect, it } from "vitest";
import { calculateChandelierExit } from "./chandelierExit";
import { calculateSqueezeMomentum } from "./squeezeMomentum";

describe("Wickline-adopted indicator calculations", () => {
  it("calculates Chandelier Exit stops from rolling extremes and ATR", () => {
    const values = calculateChandelierExit([10, 12], [9, 10], [9.5, 11], 1, 2);
    expect(values.longStop[0]).toBe(8);
    expect(values.shortStop[0]).toBe(11);
    // Second-bar TR is 2.5: highest high 12 - 2*2.5 = 7;
    // A one-bar window uses the current low: 10 + 2*2.5 = 15.
    expect(values.longStop[1]).toBe(7);
    expect(values.shortStop[1]).toBe(15);
  });

  it("marks compressed Bollinger bands inside wider Keltner channels as squeeze-on", () => {
    const high: number[] = [];
    const low: number[] = [];
    const close: number[] = [];
    for (let index = 0; index < 30; index += 1) {
      const drift = index % 2 === 0 ? 0.01 : -0.01;
      close.push(100 + drift);
      high.push(100 + drift + 10);
      low.push(100 + drift - 10);
    }
    const values = calculateSqueezeMomentum(high, low, close, 3, 2, 3, 1.5);
    expect(values.state[29]).toBe(1);
    expect(Number.isFinite(values.momentum[29])).toBe(true);
  });

  it("rejects invalid periods/multipliers with null series instead of NaN", () => {
    const chandelier = calculateChandelierExit([1], [1], [1], 0, 3);
    const squeeze = calculateSqueezeMomentum([1], [1], [1], 20, 0, 20, 1.5);
    expect(chandelier.longStop).toEqual([null]);
    expect(chandelier.shortStop).toEqual([null]);
    expect(squeeze.momentum).toEqual([null]);
    expect(squeeze.state).toEqual([null]);
  });
});
