import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  ChartTypeTransformSession,
  transformChartTypeBars,
} from "./index";

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };
const configs = {
  ...DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  renko: { boxSize: 1, reversalAmount: 2 },
  kagi: { reversalAmount: 2 },
};

function candle(index: number, close: number): KLineData {
  return {
    timestamp: index * MINUTE,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
  };
}

function ohlc(bars: KLineData[]) {
  return bars.map((bar) => [bar.open, bar.close]);
}

describe("ChartTypeTransformSession", () => {
  it("excludes the still-open tail bar from initial history", () => {
    const session = new ChartTypeTransformSession("renko", period, configs);
    const result = session.loadHistory(
      [candle(0, 100), candle(1, 101), candle(2, 102)],
      150_000,
    );

    expect(result).toHaveLength(1);
    expect(ohlc(result)).toEqual([[100, 101]]);
  });

  it("commits the pending source bar once and ignores superseded intrabar paths", () => {
    const session = new ChartTypeTransformSession("renko", period, configs);
    session.loadHistory([candle(0, 100), candle(1, 101), candle(2, 102)], 150_000);

    expect(session.updateLive(candle(2, 95))).toEqual([]);
    expect(session.updateLive(candle(2, 102.5))).toEqual([]);
    const emissions = session.updateLive(candle(3, 103));

    expect(emissions).toHaveLength(1);
    expect(ohlc(emissions)).toEqual([[101, 102]]);
    expect(ohlc(session.getBars())).toEqual([
      [100, 101],
      [101, 102],
    ]);

    const batch = transformChartTypeBars(
      "renko",
      [candle(0, 100), candle(1, 101), candle(2, 102.5)],
      configs,
      period,
    );
    expect(ohlc(session.getBars())).toEqual(ohlc(batch));
  });

  it("updates an active Kagi segment in place when the next source bar completes", () => {
    const session = new ChartTypeTransformSession("kagi", period, configs);
    const history = session.loadHistory([candle(0, 100), candle(1, 101), candle(2, 102)], 150_000);

    expect(history).toHaveLength(1);
    expect(history[0].close).toBe(101);

    expect(session.updateLive(candle(2, 103))).toEqual([]);
    const emissions = session.updateLive(candle(3, 103));

    expect(emissions).toHaveLength(1);
    expect(emissions[0].timestamp).toBe(history[0].timestamp);
    expect(emissions[0].close).toBe(103);
    expect(session.getBars()).toHaveLength(1);
    expect(session.getBars()[0].close).toBe(103);
  });

  it.each([
    ["renko" as const, [100, 101, 102.5, 103]],
    ["line_break" as const, [10, 11, 12, 13, 9]],
    ["kagi" as const, [100, 101, 102, 100]],
    ["point_figure" as const, [100, 101, 102, 99]],
  ])("matches the deterministic batch transform for %s after closed-bar live updates", (type, closes) => {
    const session = new ChartTypeTransformSession(type, period, configs);
    const source = closes.map((close, index) => candle(index, close));
    const pendingIndex = source.length - 1;
    const pendingCloseTime = (pendingIndex + 1) * MINUTE;

    session.loadHistory(source, pendingCloseTime - 1);
    expect(session.updateLive(source[pendingIndex])).toEqual([]);
    session.updateLive(candle(source.length, closes[0]));

    const batch = transformChartTypeBars(type, source, configs, period);
    expect(session.getBars()).toEqual(batch);
  });

  it("ignores duplicate and out-of-order live source bars", () => {
    const session = new ChartTypeTransformSession("renko", period, configs);
    session.loadHistory([candle(0, 100), candle(1, 101), candle(2, 102)], 150_000);

    expect(session.updateLive(candle(1, 99))).toEqual([]);
    expect(session.updateLive(candle(2, 102.5))).toEqual([]);
    expect(session.updateLive(candle(1, 98))).toEqual([]);
    expect(session.updateLive(candle(3, 103))).toHaveLength(1);
    expect(session.updateLive(candle(2, 110))).toEqual([]);
  });

  it("seeds an empty live stream without emitting a shape until the first bar completes", () => {
    const session = new ChartTypeTransformSession("renko", period, configs);
    session.loadHistory([], 150_000);

    expect(session.updateLive(candle(0, 100))).toEqual([]);
    expect(session.updateLive(candle(0, 101))).toEqual([]);
    expect(session.updateLive(candle(1, 102))).toEqual([]);
    expect(session.getBars()).toEqual([]);
  });
});
