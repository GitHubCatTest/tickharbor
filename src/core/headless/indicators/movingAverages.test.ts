import { describe, expect, it } from "vitest";
import { calculateVwma } from "./movingAverages";
import {
  alma,
  dema,
  kama,
  mcGinley,
  tema,
  vwma,
  wma,
  zlema,
} from "./movingAverages";
import { expectClose, fixtureBars, runCalc } from "./indicatorTestUtils";

const bars = fixtureBars();

describe("expanded moving-average indicators", () => {
  it("WMA matches hand-calculated linearly weighted fixtures", () => {
    const result = runCalc(wma, bars, [3]);
    expect(result[0].wma).toBeNull();
    expect(result[1].wma).toBeNull();
    expectClose(result[2].wma, 67 / 6);
    expectClose(result[3].wma, 68 / 6);
    expectClose(result[4].wma, 64 / 6);
    expectClose(result[5].wma, 61 / 6);
  });

  it("VWMA matches independently weighted price-volume fixtures", () => {
    const result = runCalc(vwma, bars, [3]);
    expect(result[1].vwma).toBeNull();
    expectClose(result[2].vwma, 11);
    expectClose(result[3].vwma, 11.5);
    expectClose(result[4].vwma, 79 / 7);
    expectClose(result[5].vwma, 550 / 54);
  });

  it("DEMA matches the 2*EMA-EMA(EMA) fixture chain", () => {
    const result = runCalc(dema, bars, [2]);
    expect(result[1].dema).toBeNull();
    expectClose(result[2].dema, 12);
    expectClose(result[3].dema, 11.25925925925926);
    expectClose(result[4].dema, 10.172839506172838);
    expectClose(result[5].dema, 9.975308641975307);
  });

  it("TEMA matches the three-EMA composition fixture chain", () => {
    const result = runCalc(tema, bars, [2]);
    expect(result[2].tema).toBeNull();
    expectClose(result[3].tema, 11.259259259259258);
    expectClose(result[4].tema, 10.057613168724277);
    expectClose(result[5].tema, 9.95336076817558);
  });

  it("KAMA matches manual efficiency-ratio fixtures", () => {
    const result = runCalc(kama, bars, [2, 1, 3]);
    expect(result[1].kama).toBeNull();
    expectClose(result[2].kama, 12);
    expectClose(result[3].kama, 11.75);
    expectClose(result[4].kama, 10);
    expectClose(result[5].kama, 10);
  });

  it("KAMA seeds the first calculable value at the current price", () => {
    const alternating = [10, 9, 10, 11].map((close, index) => ({
      timestamp: index * 60_000,
      open: close,
      high: close,
      low: close,
      close,
      volume: 100,
    }));
    const result = runCalc(kama, alternating, [2, 2, 30]);
    expectClose(result[2].kama, 10);
  });

  it("ALMA matches normalized Gaussian-weight fixtures", () => {
    const result = runCalc(alma, bars, [3, 6, 0.85]);
    expect(result[1].alma).toBeNull();
    expectClose(result[2].alma, 10.893493021080799);
    expectClose(result[3].alma, 11.786986042161598);
    expectClose(result[4].alma, 11);
    expectClose(result[5].alma, 10.106506978919201);
  });

  it("ZLEMA matches de-lagged EMA fixtures", () => {
    const result = runCalc(zlema, bars, [3]);
    expect(result[2].zlema).toBeNull();
    expectClose(result[3].zlema, 12);
    expectClose(result[4].zlema, 10.5);
    expectClose(result[5].zlema, 10.25);
  });

  it("McGinley Dynamic matches recursive fixtures", () => {
    const result = runCalc(mcGinley, bars, [3]);
    expect(result[1].mcginley).toBeNull();
    expectClose(result[2].mcginley, 9.623401149016193);
    expectClose(result[3].mcginley, 9.892201459406731);
    expectClose(result[4].mcginley, 9.92660977684051);
    expectClose(result[5].mcginley, 9.950362901748235);
  });

  it("rejects invalid periods and enforce equal input lengths", () => {
    for (const template of [wma, vwma, dema, tema, kama, alma, zlema, mcGinley]) {
      const result = runCalc(template, bars, [0, 0, 0].slice(0, template.calcParams.length));
      expect(result.every((row) => Object.values(row).every((value) => value === null))).toBe(true);
    }
    expect(() => calculateVwma([1, 2], [1], 2)).toThrow(RangeError);
  });

  it("handles zero-volume windows without NaN", () => {
    const zeroVolume = bars.map((bar) => ({ ...bar, volume: 0 }));
    const result = runCalc(vwma, zeroVolume, [3]);
    expect(result.every((row) => row.vwma === null)).toBe(true);
  });
});
