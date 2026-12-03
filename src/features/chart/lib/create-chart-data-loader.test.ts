import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Datafeed } from "@/core/headless";
import type { KLineData, SymbolInfo } from "@/core/klinechart";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  type ChartTransformRequest,
} from "./chart-types";

let createChartDataLoader: typeof import("./create-chart-data-loader").createChartDataLoader;
let createDynamicChartDataLoader: typeof import("./create-chart-data-loader").createDynamicChartDataLoader;
let createDataLoader: typeof import("@/core/headless/utils/createDataLoader").createDataLoader;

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
  ({ createChartDataLoader, createDynamicChartDataLoader } = await import("./create-chart-data-loader"));
  ({ createDataLoader } = await import("@/core/headless/utils/createDataLoader"));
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

describe("createDynamicChartDataLoader compact-cell isolation", () => {
  function baseLoaderFor(history: KLineData[], datafeed = datafeedWithHistory(history)) {
    return {
      datafeed,
      loader: createChartDataLoader(datafeed, vi.fn(), null),
    };
  }

  async function loadInit(
    loader: ReturnType<typeof createDynamicChartDataLoader>,
    callback = vi.fn(),
  ) {
    await loader.getBars({
      type: "init",
      timestamp: null,
      symbol,
      period,
      callback,
    });
    return callback.mock.calls[0]?.[0] as KLineData[] | undefined;
  }

  it("keeps simultaneous independent cells on different chart types isolated", async () => {
    vi.spyOn(Date, "now").mockReturnValue(500_000);
    const history = [candle(0, 100), candle(1, 103.2)];

    const renkoCell = baseLoaderFor(history);
    const heikinCell = baseLoaderFor(history);
    const nativeCell = baseLoaderFor(history);
    const renkoLoader = createDynamicChartDataLoader(renkoCell.loader, { current: renkoTransform });
    const heikinLoader = createDynamicChartDataLoader(heikinCell.loader, {
      current: { kind: "heikin" },
    });
    const nativeLoader = createDynamicChartDataLoader(nativeCell.loader, { current: null });

    const renkoBars = await loadInit(renkoLoader);
    const heikinBars = await loadInit(heikinLoader);
    const nativeBars = await loadInit(nativeLoader);

    expect(renkoBars?.map((bar) => [bar.open, bar.close])).toEqual([
      [100, 101],
      [101, 102],
      [102, 103],
    ]);
    expect(heikinBars).toHaveLength(2);
    expect(heikinBars?.[1].open).toBe(100);
    expect(heikinBars?.[1]._rawClose).toBe(103.2);
    expect(nativeBars).toEqual(history);
  });

  it("drops an in-flight transformed init after the cell switches back to native data", async () => {
    const deferred: Array<{
      resolve: (bars: KLineData[]) => void;
      reject: (error: unknown) => void;
    }> = [];
    const history = [candle(0, 100), candle(1, 101)];
    const datafeed: Datafeed = {
      getHistoryKLineData: vi.fn(
        () =>
          new Promise<KLineData[]>((resolve, reject) => {
            deferred.push({ resolve, reject });
          }),
      ),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
    };
    const generationRef = { current: 0 };
    const base = createDataLoader(datafeed, vi.fn(), undefined, generationRef);
    const transformRef: { current: ChartTransformRequest } = { current: renkoTransform };
    const loader = createDynamicChartDataLoader(base, transformRef);
    const staleCallback = vi.fn();
    const freshCallback = vi.fn();

    const staleRequest = loader.getBars({
      type: "init",
      timestamp: null,
      symbol,
      period,
      callback: staleCallback,
    });
    transformRef.current = null;
    const freshRequest = loader.getBars({
      type: "init",
      timestamp: null,
      symbol,
      period,
      callback: freshCallback,
    });

    deferred[0].resolve(history);
    await staleRequest;
    expect(staleCallback).not.toHaveBeenCalled();

    deferred[1].resolve(history);
    await freshRequest;
    expect(freshCallback).toHaveBeenCalledTimes(1);
    expect(freshCallback.mock.calls[0][0]).toEqual(history);
  });

  it("drops late live emissions from the previous transform after asynchronous unsubscribe", async () => {
    vi.spyOn(Date, "now").mockReturnValue(500_000);
    const history = [candle(0, 100), candle(1, 101)];
    const datafeed = datafeedWithHistory(history);
    const base = createChartDataLoader(datafeed, vi.fn(), null);
    const transformRef: { current: ChartTransformRequest } = { current: renkoTransform };
    const loader = createDynamicChartDataLoader(base, transformRef);
    await loadInit(loader);

    const chartUpdates: KLineData[] = [];
    loader.subscribeBar?.({
      symbol,
      period,
      callback: (bar) => chartUpdates.push(bar),
    });
    const subscribe = datafeed.subscribe as ReturnType<typeof vi.fn>;
    const rawLiveCallback = subscribe.mock.calls[0][2] as (bar: KLineData) => void;

    transformRef.current = null;
    rawLiveCallback(candle(2, 102));

    expect(chartUpdates).toEqual([]);
  });
});

describe("createDataLoader venue price precision", () => {
  async function initWith(loader: ReturnType<typeof createDataLoader>) {
    const callback = vi.fn();
    await loader.getBars({
      type: "init",
      timestamp: null,
      symbol,
      period,
      callback,
    });
    return callback;
  }

  it("dispatches venue-authoritative tick precision for restored symbols", async () => {
    const datafeed: Datafeed = {
      ...datafeedWithHistory([candle(0, 0.00001234)]),
      resolveSymbol: vi.fn(async () => ({
        ...symbol,
        metadata: { tickSize: 0.00001 },
      })),
    };
    const dispatch = vi.fn();
    await initWith(createDataLoader(datafeed, dispatch));

    expect(dispatch).toHaveBeenCalledWith({
      type: "ENSURE_PRICE_PRECISION",
      ticker: symbol.ticker,
      pricePrecision: 5,
      authority: "venue",
    });
  });

  it("does not use same-ticker metadata resolved for a different venue", async () => {
    const sourcedSymbol = { ...symbol, source: "binance" } as SymbolInfo;
    const datafeed: Datafeed = {
      ...datafeedWithHistory([candle(0, 0.00001234)]),
      resolveSymbol: vi.fn(async () => ({
        ...sourcedSymbol,
        source: "bybit",
        metadata: { tickSize: 0.00001 },
      })),
    };
    const dispatch = vi.fn();
    const callback = vi.fn();
    await createDataLoader(datafeed, dispatch).getBars({
      type: "init",
      timestamp: null,
      symbol: sourcedSymbol,
      period,
      callback,
    });

    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ authority: "venue" }),
    );
  });

  it("uses movement detection only when venue and explicit precision are absent", async () => {
    const heuristicSymbol = {
      ticker: "HEURISTIC",
      pricePrecision: Number.NaN,
      volumePrecision: 2,
    } as SymbolInfo;
    const datafeed = datafeedWithHistory([
      {
        timestamp: 0,
        open: 0.000001,
        high: 0.00000101,
        low: 0.00000099,
        close: 0.000001,
      },
    ]);
    const dispatch = vi.fn();
    const callback = vi.fn();
    await createDataLoader(datafeed, dispatch).getBars({
      type: "init",
      timestamp: null,
      symbol: heuristicSymbol,
      period,
      callback,
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "ENSURE_PRICE_PRECISION",
      ticker: "HEURISTIC",
      pricePrecision: 8,
      authority: "heuristic",
    });
  });
});
