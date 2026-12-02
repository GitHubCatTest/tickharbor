import { describe, expect, it } from "vitest";
import {
  calculateDonchian,
  calculateKeltner,
  donchian,
  keltner,
  linearRegression,
  linearRegressionChannel,
} from "./channels";
import { stdDev, variance } from "./statistics";
import { expectClose, fixtureBars, runCalc } from "./indicatorTestUtils";

const bars = fixtureBars();

describe("channel and statistics indicators", () => {
  it("Donchian uses trailing highest-high, lowest-low and midpoint", () => {
    const result = runCalc(donchian, bars, [3]);
    expect(result[1].upper).toBeNull();
    expect(result[2]).toMatchObject({ upper: 13, middle: 10.5, lower: 8 });
    expect(result[3]).toMatchObject({ upper: 13, middle: 11, lower: 9 });
    expect(result[5]).toMatchObject({ upper: 13, middle: 11, lower: 9 });
  });

  it("Keltner matches EMA ± ATR fixtures", () => {
    const result = runCalc(keltner, bars, [2, 2, 1]);
    expect(result[0].upper).toBeNull();
    expectClose(result[1].upper, 12.5);
    expectClose(result[1].middle, 10);
    expectClose(result[1].lower, 7.5);
    expectClose(result[2].upper, 14.083333333333334);
    expectClose(result[3].middle, 11.11111111111111);
    expectClose(result[5].lower, 7.654706790123456);
  });

  it("LinearRegression plots least-squares end points", () => {
    const result = runCalc(linearRegression, bars, [3]);
    expect(result[1].regression).toBeNull();
    expectClose(result[2].regression, 12.166666666666666);
    expectClose(result[3].regression, 11.333333333333334);
    expectClose(result[4].regression, 10);
    expectClose(result[5].regression, 9.833333333333334);
  });

  it("LinearRegressionChannel uses population residual deviation", () => {
    const result = runCalc(linearRegressionChannel, bars, [3, 2]);
    expectClose(result[2].middle, 12.166666666666666);
    expectClose(result[2].upper, 12.166666666666666 + 2 * 0.23570226039551584);
    expectClose(result[2].lower, 12.166666666666666 - 2 * 0.23570226039551584);
    expect(result[4]).toMatchObject({ upper: 10, middle: 10, lower: 10 });
  });

  it("StdDev and Variance match population statistics", () => {
    const sd = runCalc(stdDev, bars, [3]);
    const varianceResult = runCalc(variance, bars, [3]);
    expect(sd[1].stddev).toBeNull();
    expectClose(sd[2].stddev, 1.247219128924647);
    expectClose(sd[3].stddev, 0.4714045207910317);
    expectClose(sd[4].stddev, 0.816496580927726);
    expectClose(varianceResult[2].variance, 1.5555555555555556);
    expectClose(varianceResult[3].variance, 0.2222222222222222);
    expectClose(varianceResult[4].variance, 0.6666666666666666);
  });

  it("rejects invalid parameters and mismatched input lengths", () => {
    for (const template of [donchian, keltner, linearRegression, linearRegressionChannel, stdDev, variance]) {
      const invalid = runCalc(template, bars, [0, 0, 0].slice(0, template.calcParams.length));
      expect(invalid.every((row) => Object.values(row).every((value) => value === null))).toBe(true);
    }
    expect(() => calculateDonchian([1], [1, 2], 2)).toThrow(RangeError);
    expect(() => calculateKeltner([1], [1], [1, 2], 2, 2, 1)).toThrow(RangeError);
  });
});
