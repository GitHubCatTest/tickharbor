import { describe, expect, it } from "vitest";
import {
  bollingerBandWidth,
  bollingerPercentB,
} from "./bollingerMeasures";
import {
  barsFromCloses,
  constantBars,
  expectClose,
  fixtureBars,
  figureKeys,
  runCalc,
} from "./indicatorTestUtils";

const bars = fixtureBars();

describe("Bollinger-derived measures", () => {
  it("BollingerPercentB matches independently calculated population-band fixtures", () => {
    const result = runCalc(bollingerPercentB, bars, [2, 1]);
    expect(result[0].percentB).toBeNull();
    expectClose(result[1].percentB, 1);
    expectClose(result[2].percentB, 1);
    expectClose(result[3].percentB, 0);
    expectClose(result[4].percentB, 0);
    expectClose(result[5].percentB, 0.5);
  });

  it("BollingerPercentB uses the documented midpoint policy for collapsed bands", () => {
    const result = runCalc(bollingerPercentB, constantBars(6), [3, 2]);
    expect(result[0].percentB).toBeNull();
    expect(result[1].percentB).toBeNull();
    for (const row of result.slice(2)) expectClose(row.percentB, 0.5);
  });

  it("BollingerBandWidth matches percent-scale population-band fixtures", () => {
    const result = runCalc(bollingerBandWidth, bars, [2, 1]);
    expect(result[0].bandwidth).toBeNull();
    expectClose(result[1].bandwidth, 20);
    expectClose(result[2].bandwidth, 8.695652173913043);
    expectClose(result[3].bandwidth, 8.695652173913043);
    expectClose(result[4].bandwidth, 9.523809523809526);
    expectClose(result[5].bandwidth, 0);
  });

  it("BollingerBandWidth is zero for flat positive prices", () => {
    const result = runCalc(bollingerBandWidth, constantBars(6), [3, 2]);
    for (const row of result.slice(2)) expectClose(row.bandwidth, 0);
  });

  it("BollingerBandWidth guards zero and negative middle-band divisors", () => {
    const zeroMiddle = runCalc(bollingerBandWidth, barsFromCloses([-10, 10, -10, 10]), [2, 1]);
    expect(zeroMiddle[1].bandwidth).toBeNull();
    expect(zeroMiddle[3].bandwidth).toBeNull();

    const negativeMiddle = runCalc(bollingerBandWidth, barsFromCloses([-10, -12, -11]), [2, 1]);
    expect(negativeMiddle[1].bandwidth).toBeNull();
    expect(negativeMiddle[2].bandwidth).toBeNull();
  });

  it("returns empty output for empty input and nulls for invalid parameters", () => {
    for (const template of [bollingerPercentB, bollingerBandWidth]) {
      expect(runCalc(template, [])).toEqual([]);
      for (const params of [[0, 2], [20, 0], [20.5, 2], [20, Number.NaN]]) {
        const result = runCalc(template, bars, params);
        expect(result.every((row) => figureKeys(template).every((key) => row[key] === null))).toBe(true);
      }
    }
  });

  it("contains NaN and Infinity input contamination without non-finite outputs", () => {
    const contaminated = barsFromCloses([
      10, 11, Number.NaN, 12, 11, Number.POSITIVE_INFINITY, 12, 11,
    ]);
    for (const template of [bollingerPercentB, bollingerBandWidth]) {
      const result = runCalc(template, contaminated, [2, 1]);
      for (const row of result) {
        for (const key of figureKeys(template)) {
          const value = row[key];
          expect(value === null || value === undefined || Number.isFinite(value)).toBe(true);
        }
      }
    }
  });
});
