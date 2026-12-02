import { describe, expect, it } from "vitest";
import { envelope } from "./envelope";
import {
  barsFromCloses,
  constantBars,
  expectClose,
  fixtureBars,
  runCalc,
} from "./indicatorTestUtils";

const bars = fixtureBars();

describe("moving-average Envelope", () => {
  it("matches independent fixed-percent SMA fixtures", () => {
    const result = runCalc(envelope, bars, [2, 10, 0]);
    expect(result[0]).toMatchObject({ upper: null, middle: null, lower: null });
    expectClose(result[1].middle, 10);
    expectClose(result[1].upper, 11);
    expectClose(result[1].lower, 9);
    expectClose(result[2].middle, 11.5);
    expectClose(result[2].upper, 12.65);
    expectClose(result[2].lower, 10.35);
    expectClose(result[5].middle, 10);
    expectClose(result[5].upper, 11);
    expectClose(result[5].lower, 9);
  });

  it("matches independent fixed-percent EMA fixtures", () => {
    const result = runCalc(envelope, bars, [2, 10, 1]);
    expectClose(result[1].middle, 10);
    expectClose(result[2].middle, 11.333333333333334);
    expectClose(result[2].upper, 12.466666666666667);
    expectClose(result[2].lower, 10.2);
    expectClose(result[5].middle, 10.123456790123456);
    expectClose(result[5].upper, 11.135802469135802);
    expectClose(result[5].lower, 9.11111111111111);
  });

  it("zero percent collapses the bands onto the basis", () => {
    const result = runCalc(envelope, constantBars(5), [2, 0, 0]);
    for (const row of result.slice(1)) {
      expectClose(row.middle, 10);
      expectClose(row.upper, 10);
      expectClose(row.lower, 10);
    }
  });

  it("returns empty output for empty input and nulls for invalid parameters", () => {
    expect(runCalc(envelope, [])).toEqual([]);
    for (const params of [
      [0, 10, 0],
      [2.5, 10, 0],
      [2, -1, 0],
      [2, Number.NaN, 0],
      [2, 10, 2],
      [2, 10, 0.5],
    ]) {
      const result = runCalc(envelope, bars, params);
      expect(
        result.every((row) => row.upper === null && row.middle === null && row.lower === null),
      ).toBe(true);
    }
  });

  it("contains NaN and Infinity input contamination without non-finite outputs", () => {
    const contaminated = barsFromCloses([
      10, 11, Number.NaN, 12, Number.POSITIVE_INFINITY, 11, 12,
    ]);
    const result = runCalc(envelope, contaminated, [2, 10, 1]);
    for (const row of result) {
      for (const key of ["upper", "middle", "lower"]) {
        const value = row[key];
        expect(value === null || value === undefined || Number.isFinite(value)).toBe(true);
      }
    }
  });
});
