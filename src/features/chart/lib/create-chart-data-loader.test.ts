import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Datafeed } from "@/core/headless";
import type { KLineData, SymbolInfo } from "@/core/klinechart";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "./chart-types";

let createChartDataLoader: typeof import("./create-chart-data-loader").createChartDataLoader;

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };
const symbol = {
  ticker: "TESTUSDT",
  pricePrecision: 2,
  volumePrecision: 2,
} as SymbolInfo;

function candle(index: number, close: number): KLineData {
  return {
    timestamp: index * MINUTE,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
  };
}

function datafeedWithHistory(bars: KLineData[]): Datafeed {
  return {
    getHistoryKLineData: vi.fn(async () => bars),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
}


beforeAll(async () => {
  Object.defineProperty(globalThis, "window", {
    value: { navigator: { userAgent: "vitest" } },
    configurable: true,
  });
  ({ createChartDataLoader } = await import("./create-chart-data-loader"));
});

afterAll(() => {
  delete (globalThis as { window?: unknown }).window;
});

const renkoTransform = {
  kind: "advanced" as const,
  type: "renko" as const,
  configs: DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createChartDataLoader advanced chart types", () => {
  it("disables forward pagination instead of prepending path-dependent shapes", async () => {
    const datafeed = datafeedWithHistory([]);
    const loader = createChartDataLoader(datafeed, vi.fn(), renkoTransform);
    const callback = vi.fn();

    await loader.getBars({
      type: "forward",
      timestamp: MINUTE,
      symbol,
      period,
      callback,
    });

    expect(datafeed.getHistoryKLineData).not.toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith([], { forward: false, backward: false });
  });

  it("buffers the forming source bar and emits completed bricks without duplicates", async () => {
    vi.spyOn(Date, "now").mockReturnValue(150_000);
    const history = [candle(0, 100), candle(1, 101), candle(2, 102)];
    const datafeed = datafeedWithHistory(history);
    const loader = createChartDataLoader(datafeed, vi.fn(), renkoTransform);
    const initCallback = vi.fn();

    await loader.getBars({
      type: "init",
      timestamp: null,
      symbol,
      period,
      callback: initCallback,
    });

    expect(initCallback).toHaveBeenCalledTimes(1);
    const initialBars = initCallback.mock.calls[0][0] as KLineData[];
    expect(initialBars.map((bar) => [bar.open, bar.close])).toEqual([[100, 101]]);
    expect(initCallback.mock.calls[0][1]).toEqual({ forward: false, backward: false });

    const chartUpdates: KLineData[] = [];
    loader.subscribeBar?.({
      symbol,
      period,
      callback: (bar) => chartUpdates.push(bar),
    });
    const subscribe = datafeed.subscribe as ReturnType<typeof vi.fn>;
    const rawLiveCallback = subscribe.mock.calls[0][2] as (bar: KLineData) => void;

    rawLiveCallback(candle(2, 95));
    rawLiveCallback(candle(2, 102.5));
    expect(chartUpdates).toEqual([]);

    rawLiveCallback(candle(3, 103));
    expect(chartUpdates.map((bar) => [bar.open, bar.close])).toEqual([[101, 102]]);
    expect(new Set(chartUpdates.map((bar) => bar.timestamp)).size).toBe(chartUpdates.length);
  });
});
