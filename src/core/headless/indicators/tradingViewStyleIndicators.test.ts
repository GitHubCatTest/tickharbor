import { describe, expect, it } from "vitest";
import type { KLineData } from "klinecharts";
import bollTv from "./bollTv";
import cci from "./cci";
import hma from "./hma";
import ichimoku from "./ichimoku";
import maRibbon from "./maRibbon";
import macdTv from "./macdTv";
import pivotPoints from "./pivotPoints";
import rsiTv from "./rsiTv";
import stochastic from "./stochastic";
import superTrend from "./superTrend";
import vwap from "./vwap";
import { barsFromCloses, expectClose, fixtureBars, runCalc } from "./indicatorTestUtils";

const bars = fixtureBars();
const DAY = 86_400_000;

function sessionBars(): KLineData[] {
  return [
    { timestamp: 0, open: 10, high: 12, low: 8, close: 10, volume: 0 },
    { timestamp: 60_000, open: 10, high: 12, low: 8, close: 11, volume: 100 },
    { timestamp: DAY, open: 12, high: 15, low: 9, close: 12, volume: 50 },
    { timestamp: DAY + 60_000, open: 12, high: 13, low: 11, close: 14, volume: 50 },
  ];
}

function expectAllNull(rows: Record<string, number | null>[]): void {
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    for (const value of Object.values(row)) expect(value).toBeNull();
  }
}

describe("first-generation TradingView-style indicators", () => {
  it("BOLL_TV matches population-standard-deviation bands", () => {
    const result = runCalc(bollTv, barsFromCloses([1, 2, 3]), [2, 2]);
    expect(result[0]).toEqual({ mid: null, upper: null, lower: null });
    expectClose(result[1].mid, 1.5);
    expectClose(result[1].upper, 2.5);
    expectClose(result[1].lower, 0.5);
    expectClose(result[2].mid, 2.5);
    expectClose(result[2].upper, 3.5);
    expectClose(result[2].lower, 1.5);
  });

  it("CCI_TV matches typical-price mean-deviation fixtures", () => {
    const result = runCalc(cci, bars, [3]);
    expect(result[1].cci).toBeNull();
    expectClose(result[2].cci, 84.61538461538467);
    expectClose(result[3].cci, 20);
  });

  it("HMA composes half/full WMAs and the rounded square-root window", () => {
    const result = runCalc(hma, bars, [2]);
    expect(result[0].hma).toBeNull();
    expectClose(result[1].hma, 35 / 3);
    expectClose(result[2].hma, 37 / 3);
  });

  it("Ichimoku computes midlines and applies forward/backward displacement explicitly", () => {
    const result = runCalc(ichimoku, bars, [2, 2, 2, 1]);
    expectClose(result[1].tenkan, 10);
    expectClose(result[1].kijun, 10);
    expectClose(result[1].chikou, 12);
    expect(result[1].spanA).toBeNull();
    expectClose(result[2].spanA, 10);
    expectClose(result[2].spanB, 10);
    expect(result.at(-1)?.chikou).toBeNull();
  });

  it("MA_Ribbon regenerates one figure per period and calculates independent EMAs", () => {
    expect(maRibbon.regenerateFigures?.([2, 3]).map((figure) => figure.key)).toEqual(["ma0", "ma1"]);
    const result = runCalc(maRibbon, bars, [2, 3]);
    expectClose(result[1].ma0, 10);
    expect(result[1].ma1).toBeNull();
    expectClose(result[2].ma0, 34 / 3);
    expectClose(result[2].ma1, 32 / 3);
  });

  it("MACD_TV aligns compressed signal EMA values with the DIF series", () => {
    const result = runCalc(macdTv, bars, [1, 2, 1]);
    expect(result[0].macd).toBeNull();
    expectClose(result[1].macd, 1);
    expectClose(result[1].signal, 1);
    expectClose(result[1].histogram, 0);
    expectClose(result[2].macd, 2 / 3);
    expectClose(result[2].signal, 2 / 3);
  });

  it("PivotPoints uses the completed prior UTC day and does not invent first-day levels", () => {
    const result = runCalc(pivotPoints, sessionBars());
    expect(result[0]).toEqual({ p: null, r1: null, s1: null, r2: null, s2: null });
    expect(result[1].p).toBeNull();
    expectClose(result[2].p, 31 / 3);
    expectClose(result[2].r1, 38 / 3);
    expectClose(result[2].s1, 26 / 3);
    expectClose(result[2].r2, 43 / 3);
    expectClose(result[2].s2, 19 / 3);
  });

  it("RSI_TV matches Wilder RSI and averages only valid RSI values", () => {
    const result = runCalc(rsiTv, barsFromCloses([10, 11, 10, 11, 10]), [2, 2]);
    expect(result[1].rsi).toBeNull();
    expectClose(result[2].rsi, 50);
    expect(result[2].rsi_ma).toBeNull();
    expectClose(result[3].rsi, 75);
    expectClose(result[3].rsi_ma, 62.5);
    expectClose(result[4].rsi, 37.5);
    expectClose(result[4].rsi_ma, 56.25);
  });

  it("Stochastic matches rolling percent-K and smoothed percent-D fixtures", () => {
    const result = runCalc(stochastic, bars, [2, 1, 2]);
    expect(result[0].k).toBeNull();
    expectClose(result[1].k, 75);
    expect(result[1].d).toBeNull();
    expectClose(result[2].k, 75);
    expectClose(result[2].d, 75);
  });

  it("SuperTrend seeds and ratchets the active support band deterministically", () => {
    const result = runCalc(superTrend, bars, [1, 1]);
    expectClose(result[0].up, 7);
    expect(result[0].down).toBeNull();
    expectClose(result[1].up, 7.5);
    expectClose(result[2].up, 8.5);
    expect(result.slice(0, 3).every((row) => row.down === null)).toBe(true);
  });

  it("VWAP resets at UTC day boundaries and handles a zero-volume open without a zero line", () => {
    const result = runCalc(vwap, sessionBars());
    expectClose(result[0].vwap, 10);
    expectClose(result[1].vwap, 31 / 3);
    expectClose(result[2].vwap, 12);
    expectClose(result[3].vwap, 37 / 3);
  });

  it("malformed/non-finite calc params produce null figures rather than NaN or inverted bands", () => {
    expectAllNull(runCalc(bollTv, bars, [2, Number.NaN]));
    expectAllNull(runCalc(bollTv, bars, [0, 2]));
    expectAllNull(runCalc(cci, bars, [0]));
    expectAllNull(runCalc(hma, bars, [0]));
    expectAllNull(runCalc(ichimoku, bars, [9, 26, 52, -1]));
    expectAllNull(runCalc(macdTv, bars, [26, 12, 9]));
    expectAllNull(runCalc(rsiTv, bars, [14, 0]));
    expectAllNull(runCalc(stochastic, bars, [14, 3, 0]));
    expectAllNull(runCalc(superTrend, bars, [10, Number.POSITIVE_INFINITY]));
  });
});
