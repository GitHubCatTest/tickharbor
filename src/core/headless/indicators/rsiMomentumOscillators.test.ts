import { describe, expect, it } from "vitest";
import {
  chandeMomentumOscillator,
  connorsRsi,
  stochasticRsi,
  trueStrengthIndex,
} from "./rsiMomentumOscillators";
import {
  barsFromCloses,
  constantBars,
  expectClose,
  fixtureBars,
  figureKeys,
  runCalc,
} from "./indicatorTestUtils";

const bars = fixtureBars();
const stochRsiBars = barsFromCloses([
  10, 11, 12, 11, 12, 13, 12, 11, 12, 13, 14, 13,
]);

function expectOnlyFiniteOrNull(
  template: Parameters<typeof runCalc>[0],
  input = bars,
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

describe("RSI-derived momentum oscillators", () => {
  it("StochasticRSI matches independently calculated 0-100 %K/%D fixtures", () => {
    const result = runCalc(stochasticRsi, stochRsiBars, [2, 3, 2, 2]);
    expect(result.slice(0, 5).every((row) => row.k === null && row.d === null)).toBe(true);
    expectClose(result[5].k, 75);
    expect(result[5].d).toBeNull();
    expectClose(result[6].k, 50);
    expectClose(result[6].d, 62.5);
    expectClose(result[7].k, 0);
    expectClose(result[7].d, 25);
    expectClose(result[8].k, 50);
    expectClose(result[8].d, 25);
    expectClose(result[9].k, 100);
    expectClose(result[9].d, 75);
    expectClose(result[10].k, 100);
    expectClose(result[10].d, 100);
    expectClose(result[11].k, 50);
    expectClose(result[11].d, 75);
  });

  it("StochasticRSI leaves zero-width RSI ranges null instead of choosing an endpoint", () => {
    const result = runCalc(stochasticRsi, bars, [2, 2, 1, 1]);
    expect(result.map((row) => row.k)).toEqual([null, null, null, 0, 0, null]);
    expect(result.map((row) => row.d)).toEqual([null, null, null, 0, 0, null]);
    const flat = runCalc(stochasticRsi, constantBars(12), [2, 2, 1, 1]);
    expect(flat.every((row) => row.k === null && row.d === null)).toBe(true);
  });

  it("TrueStrengthIndex matches percent-scale double-smoothed fixtures", () => {
    const result = runCalc(trueStrengthIndex, bars, [3, 2, 2]);
    expect(result.slice(0, 4).every((row) => row.tsi === null)).toBe(true);
    expect(result.slice(0, 5).every((row) => row.signal === null)).toBe(true);
    expectClose(result[4].tsi, 20);
    expectClose(result[5].tsi, 3.44827586206896);
    expectClose(result[5].signal, 11.7241379310345);
  });

  it("TrueStrengthIndex leaves a zero absolute-momentum denominator null", () => {
    const result = runCalc(trueStrengthIndex, constantBars(10), [3, 2, 2]);
    expect(result.every((row) => row.tsi === null && row.signal === null)).toBe(true);
  });

  it("TrueStrengthIndex rejects equal or inverted smoothing periods", () => {
    for (const params of [[2, 2, 1], [2, 3, 1]]) {
      const result = runCalc(trueStrengthIndex, bars, params);
      expect(result.every((row) => row.tsi === null && row.signal === null)).toBe(true);
    }
  });

  it("ChandeMomentumOscillator matches rolling up/down-sum fixtures", () => {
    const result = runCalc(chandeMomentumOscillator, bars, [2]);
    expect(result[0].cmo).toBeNull();
    expect(result[1].cmo).toBeNull();
    expectClose(result[2].cmo, 100);
    expectClose(result[3].cmo, 0);
    expectClose(result[4].cmo, -100);
    expectClose(result[5].cmo, -100);
  });

  it("ChandeMomentumOscillator defines fully flat windows as undefined nulls", () => {
    const result = runCalc(chandeMomentumOscillator, constantBars(8), [3]);
    expect(result.every((row) => row.cmo === null)).toBe(true);
  });

  it("ConnorsRSI matches independent price-RSI, streak-RSI and percent-rank fixtures", () => {
    const result = runCalc(connorsRsi, bars, [2, 2, 2]);
    expect(result[0].crsi).toBeNull();
    expect(result[1].crsi).toBeNull();
    expect(result[2].crsi).toBeNull();
    expectClose(result[3].crsi, 28.333333333333332);
    expectClose(result[4].crsi, 16.666666666666668);
    expectClose(result[5].crsi, 65.87301587301587);
  });

  it("ConnorsRSI uses strict percent-rank ties rather than plain ROC", () => {
    // A 25% return is exactly representable in binary floating point, so
    // these really are tied returns rather than nearly-tied decimal ratios.
    const repeatedReturns = barsFromCloses([8, 10, 12.5, 15.625, 19.53125]);
    const result = runCalc(connorsRsi, repeatedReturns, [2, 2, 2]);
    // Both RSI components are 100 in an all-up series. The tied +25% return
    // has zero window returns strictly below it, so the composite is 200/3;
    // a plain ROC or inclusive-rank implementation would be materially higher.
    expect(result[2].crsi).toBeNull();
    expectClose(result[3].crsi, 200 / 3);
    expectClose(result[4].crsi, 200 / 3);
  });

  it("ConnorsRSI leaves fully flat component inputs null", () => {
    const result = runCalc(connorsRsi, constantBars(10), [2, 2, 2]);
    expect(result.every((row) => row.crsi === null)).toBe(true);
  });

  it("returns empty output for empty input and nulls for invalid parameters", () => {
    const templates = [
      stochasticRsi,
      trueStrengthIndex,
      chandeMomentumOscillator,
      connorsRsi,
    ];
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
  });

  it("contains NaN and Infinity input contamination without non-finite outputs", () => {
    const contaminated = barsFromCloses([
      10, 11, Number.NaN, 12, 11, 12, Number.POSITIVE_INFINITY, 13, 12, 11, 12, 13,
    ]);
    expectOnlyFiniteOrNull(stochasticRsi, contaminated, [2, 3, 2, 2]);
    expectOnlyFiniteOrNull(trueStrengthIndex, contaminated, [3, 2, 2]);
    expectOnlyFiniteOrNull(chandeMomentumOscillator, contaminated, [2]);
    expectOnlyFiniteOrNull(connorsRsi, contaminated, [2, 2, 2]);
  });
});
