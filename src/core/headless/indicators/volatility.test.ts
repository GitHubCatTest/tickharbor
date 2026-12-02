import { describe, expect, it } from "vitest";
import {
  adxDmi,
  aroon,
  atr,
  atrBands,
  atrTrailingStop,
  calculateAdxDmi,
} from "./volatility";
import { expectClose, fixtureBars, runCalc } from "./indicatorTestUtils";

const bars = fixtureBars();

describe("volatility and directional indicators", () => {
  it("ATR matches Wilder RMA true-range fixtures", () => {
    const result = runCalc(atr, bars, [2]);
    expect(result[0].atr).toBeNull();
    expectClose(result[1].atr, 2.5);
    expectClose(result[2].atr, 2.75);
    expectClose(result[3].atr, 2.875);
    expectClose(result[4].atr, 2.9375);
    expectClose(result[5].atr, 2.46875);
  });

  it("ADX_DMI matches Wilder-smoothed directional fixtures", () => {
    const result = runCalc(adxDmi, bars, [2, 2]);
    expect(result[1].plusDi).toBeNull();
    expectClose(result[2].plusDi, 50);
    expectClose(result[2].minusDi, 0);
    expect(result[2].adx).toBeNull();
    expectClose(result[3].adx, 100);
    expectClose(result[4].plusDi, 12.5);
    expectClose(result[4].minusDi, 16.666666666666668);
    expectClose(result[4].adx, 57.142857142857146);
    expectClose(result[5].adx, 35.714285714285715);
  });

  it("Aroon uses period+1 windows and most-recent ties", () => {
    const result = runCalc(aroon, bars, [2]);
    expect(result[1].up).toBeNull();
    expect(result[2]).toMatchObject({ up: 100, down: 0, oscillator: 100 });
    expect(result[3]).toMatchObject({ up: 100, down: 0, oscillator: 100 });
    expect(result[4]).toMatchObject({ up: 50, down: 100, oscillator: -50 });
    expect(result[5]).toMatchObject({ up: 0, down: 100, oscillator: -100 });
  });

  it("ATRTrailingStop ratchets and flips deterministically", () => {
    const result = runCalc(atrTrailingStop, bars, [2, 1]);
    expect(result[0].stop).toBeNull();
    expectClose(result[1].stop, 8.5);
    expectClose(result[2].stop, 9.25);
    expectClose(result[3].stop, 9.25);
    expectClose(result[5].stop, 9.25);
    expect(result.map((row) => row.direction)).toEqual([null, 1, 1, 1, 1, 1]);
  });

  it("ATRTrailingStop flips from long to short after a close through the ratcheted stop", () => {
    const flipBars = [0, 1, 2, 3, 4].map((index) => ({
      timestamp: index * 60_000,
      open: [9, 10, 11, 12, 8][index],
      high: [10, 12, 13, 13, 11][index],
      low: [8, 9, 10, 10, 7][index],
      close: [9, 11, 12, 11, 8][index],
      volume: 100,
    }));
    const result = runCalc(atrTrailingStop, flipBars, [1, 1]);
    expect(result.map((row) => row.direction)).toEqual([1, 1, 1, 1, -1]);
    expect(result.map((row) => row.stop)).toEqual([7, 8, 9, 9, 12]);
  });

  it("ATRBands matches SMA ± ATR fixtures", () => {
    const result = runCalc(atrBands, bars, [2, 1]);
    expectClose(result[1].upper, 12.5);
    expectClose(result[1].middle, 10);
    expectClose(result[1].lower, 7.5);
    expectClose(result[2].upper, 14.25);
    expectClose(result[4].middle, 10.5);
    expectClose(result[5].lower, 7.53125);
  });

  it("rejects invalid parameters and mismatched lengths", () => {
    for (const template of [atr, adxDmi, aroon, atrTrailingStop, atrBands]) {
      const invalid = runCalc(template, bars, [0, 0].slice(0, template.calcParams.length));
      expect(invalid.every((row) => Object.values(row).every((value) => value === null))).toBe(true);
    }
    expect(() => calculateAdxDmi([1], [1], [1, 2], 2, 2)).toThrow(RangeError);
  });
});
