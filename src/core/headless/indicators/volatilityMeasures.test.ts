import { describe, expect, it } from "vitest";
import {
  calculateMassIndex,
  calculateVortexIndicator,
  historicalVolatility,
  massIndex,
  vortexIndicator,
} from "./volatilityMeasures";
import {
  barsFromCloses,
  constantBars,
  expectClose,
  fixtureBars,
  figureKeys,
  runCalc,
} from "./indicatorTestUtils";

const bars = fixtureBars();

function expectOnlyFiniteOrNull(
  template: Parameters<typeof runCalc>[0],
  input: typeof bars,
  params?: number[],
): void {
  const result = runCalc(template, input, params);
  for (const row of result) {
    for (const key of figureKeys(template)) {
      const value = row[key];
      expect(value === null || value === undefined || Number.isFinite(value)).toBe(true);
    }
  }
}

describe("volatility and range-expansion indicators", () => {
  it("HistoricalVolatility matches annualized sample log-return fixtures", () => {
    const result = runCalc(historicalVolatility, bars, [2, 4]);
    expect(result[0].hv).toBeNull();
    expect(result[1].hv).toBeNull();
    expectClose(result[2].hv, 16.0738549673923);
    expectClose(result[3].hv, 24.6105338838985);
    expectClose(result[4].hv, 1.17362794920018);
    expectClose(result[5].hv, 13.4788948911495);
  });

  it("HistoricalVolatility is zero for flat positive prices and null for non-positive returns inputs", () => {
    const flat = runCalc(historicalVolatility, constantBars(6), [2, 365]);
    expect(flat[0].hv).toBeNull();
    expect(flat[1].hv).toBeNull();
    for (const row of flat.slice(2)) expectClose(row.hv, 0);

    const nonPositive = runCalc(historicalVolatility, barsFromCloses([10, 0, 10, 10, 11]), [2, 365]);
    expect(nonPositive.slice(0, 4).every((row) => row.hv === null)).toBe(true);
    // Once the invalid zero-price return has left the trailing window, the
    // series deterministically recovers instead of remaining poisoned.
    expect(Number.isFinite(nonPositive[4].hv)).toBe(true);
  });

  it("VortexIndicator matches independent movement/true-range fixtures", () => {
    const result = runCalc(vortexIndicator, bars, [2]);
    expect(result[0].plusVi).toBeNull();
    expect(result[1].plusVi).toBeNull();
    expectClose(result[2].plusVi, 4 / 3);
    expectClose(result[2].minusVi, 0.5);
    expectClose(result[3].plusVi, 7 / 6);
    expectClose(result[3].minusVi, 5 / 6);
    expectClose(result[4].plusVi, 5 / 6);
    expectClose(result[4].minusVi, 7 / 6);
    expectClose(result[5].plusVi, 0.8);
    expectClose(result[5].minusVi, 1.4);
  });

  it("VortexIndicator leaves zero true-range windows null", () => {
    const result = runCalc(vortexIndicator, constantBars(8), [2]);
    expect(result.every((row) => row.plusVi === null && row.minusVi === null)).toBe(true);
  });

  it("MassIndex matches independently calculated EMA-ratio sum fixtures", () => {
    const result = runCalc(massIndex, bars, [2, 2]);
    expect(result[0].mass).toBeNull();
    expect(result[1].mass).toBeNull();
    expect(result[2].mass).toBeNull();
    expectClose(result[3].mass, 2.0949675324675326);
    expectClose(result[4].mass, 2.047173414820471);
    expectClose(result[5].mass, 1.9342180774748924);
  });

  it("MassIndex sums unit ratios for a constant non-zero high-low range", () => {
    const constantRange = constantBars(6).map((bar) => ({
      ...bar,
      high: bar.close + 1,
      low: bar.close - 1,
    }));
    const result = runCalc(massIndex, constantRange, [2, 2]);
    expect(result.slice(0, 3).every((row) => row.mass === null)).toBe(true);
    for (const row of result.slice(3)) expectClose(row.mass, 2);
  });

  it("MassIndex leaves zero double-EMA ratio windows null", () => {
    const result = runCalc(massIndex, constantBars(8), [2, 2]);
    expect(result.every((row) => row.mass === null)).toBe(true);
  });

  it("rejects invalid parameters, empty input and mismatched input lengths", () => {
    const templates = [historicalVolatility, vortexIndicator, massIndex];
    for (const template of templates) {
      expect(runCalc(template, [])).toEqual([]);
      const invalid = runCalc(
        template,
        bars,
        template.calcParams.map(() => 0),
      );
      expect(
        invalid.every((row) =>
          figureKeys(template).every((key) => row[key] === null),
        ),
      ).toBe(true);
    }
    expect(() => calculateVortexIndicator([1], [1], [1, 2], 2)).toThrow(RangeError);
    expect(() => calculateMassIndex([1], [1, 2], 2, 2)).toThrow(RangeError);
  });

  it("contains NaN and Infinity input contamination without non-finite outputs", () => {
    const contaminated = fixtureBars().concat(fixtureBars()).map((bar, index) => ({
      ...bar,
      high: index === 3 ? Number.POSITIVE_INFINITY : bar.high,
      low: index === 4 ? Number.NaN : bar.low,
      close: index === 5 ? Number.NEGATIVE_INFINITY : bar.close,
    }));
    expectOnlyFiniteOrNull(historicalVolatility, contaminated, [2, 4]);
    expectOnlyFiniteOrNull(vortexIndicator, contaminated, [2]);
    expectOnlyFiniteOrNull(massIndex, contaminated, [2, 2]);
  });
});
