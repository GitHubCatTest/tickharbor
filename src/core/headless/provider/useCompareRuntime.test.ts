import { describe, expect, it, vi } from "vitest";
import type { Chart } from "klinecharts";
import { releaseCompareSeriesRuntimeRecord } from "./compareRuntimeRelease";
import type { Datafeed } from "./types";
import { DEFAULT_PERIODS } from "../data/periods";

describe("releaseCompareSeriesRuntimeRecord", () => {
  it("clears realtime recalc state, unsubscribes the captured feed, and removes the captured chart indicator", () => {
    vi.useFakeTimers();
    try {
      const originalFeed = { unsubscribe: vi.fn() } as unknown as Datafeed;
      const replacementFeed = { unsubscribe: vi.fn() } as unknown as Datafeed;
      const originalChart = { removeIndicator: vi.fn() } as unknown as Chart;
      const replacementChart = { removeIndicator: vi.fn() } as unknown as Chart;
      const timers = new Map<string, ReturnType<typeof setTimeout>>();
      timers.set("ETHUSDT@binance", setTimeout(() => undefined, 300));
      const record = {
        key: "ETHUSDT@binance",
        feed: originalFeed,
        symbolInfo: {
          ticker: "ETHUSDT",
          source: "binance",
          pricePrecision: 2,
          volumePrecision: 8,
        },
        period: DEFAULT_PERIODS[4],
        subscribed: true,
        chart: originalChart,
        indicatorName: "__cmp_test_ETHUSDT@binance",
      };

      releaseCompareSeriesRuntimeRecord(record, timers);

      expect(timers.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(originalFeed.unsubscribe).toHaveBeenCalledTimes(1);
      expect(originalFeed.unsubscribe).toHaveBeenCalledWith(record.symbolInfo, record.period);
      expect(replacementFeed.unsubscribe).not.toHaveBeenCalled();
      expect(originalChart.removeIndicator).toHaveBeenCalledTimes(1);
      expect(originalChart.removeIndicator).toHaveBeenCalledWith({ name: record.indicatorName });
      expect(replacementChart.removeIndicator).not.toHaveBeenCalled();
      expect(record.subscribed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("swallows feed/chart release failures so cleanup never strands later series", () => {
    const record = {
      key: "SOLUSDT",
      feed: {
        unsubscribe: vi.fn(() => {
          throw new Error("feed gone");
        }),
      } as unknown as Datafeed,
      symbolInfo: { ticker: "SOLUSDT", pricePrecision: 2, volumePrecision: 8 },
      period: DEFAULT_PERIODS[4],
      subscribed: true,
      chart: {
        removeIndicator: vi.fn(() => {
          throw new Error("chart disposed");
        }),
      } as unknown as Chart,
      indicatorName: "__cmp_test_SOLUSDT",
    };

    expect(() => releaseCompareSeriesRuntimeRecord(record, new Map())).not.toThrow();
    expect(record.feed.unsubscribe).toHaveBeenCalledTimes(1);
    expect(record.chart.removeIndicator).toHaveBeenCalledTimes(1);
  });
});
