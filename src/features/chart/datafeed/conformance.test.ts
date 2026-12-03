import { describe, expect, it } from "vitest";
import {
  assertDataSourceConformance,
  runDataSourceConformance,
} from "./conformance";
import type {
  DataSource,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
} from "./types";

const NOW = 1_800_000_000_000;
const STEP = 60_000;
const TICKER = "MOCK:VALID";

function candle(timestamp: number, index: number): KLineData {
  const open = 100 + (index % 50) * 0.1;
  const close = open + ((index % 5) - 2) * 0.04;
  return {
    timestamp,
    open,
    high: Math.max(open, close) + 0.25,
    low: Math.min(open, close) - 0.25,
    close,
    volume: 10 + (index % 7),
    turnover: (10 + (index % 7)) * close,
  };
}

function makeCandles(count = 500): KLineData[] {
  const end = NOW - STEP;
  return Array.from({ length: count }, (_, index) =>
    candle(end - (count - 1 - index) * STEP, index),
  );
}

function validDepth(): DepthSnapshot {
  return {
    bids: [
      [99.9, 1.5],
      [99.8, 2.5],
      [99.7, 3.5],
    ],
    asks: [
      [100.1, 1.25],
      [100.2, 2.25],
      [100.3, 3.25],
    ],
  };
}

interface MockOverrides {
  symbols?: PartialSymbolInfo[];
  searchResults?:
    | PartialSymbolInfo[]
    | ((search: string, symbols: PartialSymbolInfo[]) => PartialSymbolInfo[]);
  candles?: KLineData[];
  ignoreFrom?: boolean;
  ignoreTo?: boolean;
  emitLive?: boolean;
  emitAfterCandleUnsubscribe?: boolean;
  omitDepth?: boolean;
  emitDepth?: boolean;
  depthSnapshot?: DepthSnapshot;
  emitAfterDepthUnsubscribe?: boolean;
}

function matches(symbol: PartialSymbolInfo, search: string): boolean {
  const query = search.trim().toUpperCase();
  if (!query) return true;
  const ticker = typeof symbol.ticker === "string" ? symbol.ticker.toUpperCase() : "";
  const name = typeof symbol.name === "string" ? symbol.name.toUpperCase() : "";
  return ticker.includes(query) || name.includes(query);
}

function liveCandle(index: number): KLineData {
  return candle(NOW + index * STEP, 1_000 + index);
}

function createMockSource(overrides: MockOverrides = {}): DataSource {
  const symbols =
    overrides.symbols ??
    [
      {
        ticker: TICKER,
        name: "Deterministic conformance mock",
        shortName: "MOCK",
        pricePrecision: 2,
        volumePrecision: 3,
      },
    ];
  const candles = overrides.candles ?? makeCandles();
  const depth = overrides.depthSnapshot ?? validDepth();
  let liveCallback: ((data: KLineData) => void) | undefined;
  let depthCallback: ((depth: DepthSnapshot) => void) | undefined;

  const source: DataSource = {
    id: "mock",
    label: "Mock",

    async listFilteredSymbols(search: string): Promise<PartialSymbolInfo[]> {
      return symbols.filter((symbol) => matches(symbol, search)).map((symbol) => ({ ...symbol }));
    },

    async searchSymbols(search: string): Promise<PartialSymbolInfo[]> {
      if (Array.isArray(overrides.searchResults)) {
        return overrides.searchResults.map((symbol) => ({ ...symbol }));
      }
      if (typeof overrides.searchResults === "function") {
        return overrides.searchResults(search, symbols);
      }
      return symbols.filter((symbol) => matches(symbol, search)).map((symbol) => ({ ...symbol }));
    },

    async getHistoryKLineData(_symbol, _period, from, to): Promise<KLineData[]> {
      let rows = candles;
      if (!overrides.ignoreTo) rows = rows.filter((row) => row.timestamp < to);
      if (!overrides.ignoreFrom && from > 0) {
        rows = rows.filter((row) => row.timestamp >= from);
      }
      return rows.slice(-200).map((row) => ({ ...row }));
    },

    subscribe(_symbol, _period, callback): void {
      liveCallback = callback;
      if (overrides.emitLive ?? true) callback(liveCandle(0));
    },

    unsubscribe(): void {
      if (overrides.emitAfterCandleUnsubscribe) {
        liveCallback?.(liveCandle(1));
      }
      liveCallback = undefined;
    },

    subscribeDepth(_symbol, callback): () => void {
      depthCallback = callback;
      if (overrides.emitDepth ?? true) {
        callback({
          bids: depth.bids.map((level) => [...level] as [number, number]),
          asks: depth.asks.map((level) => [...level] as [number, number]),
        });
      }
      return () => {
        if (overrides.emitAfterDepthUnsubscribe) {
          depthCallback?.({
            bids: depth.bids.map((level) => [...level] as [number, number]),
            asks: depth.asks.map((level) => [...level] as [number, number]),
          });
        }
        depthCallback = undefined;
      };
    },
  };

  if (overrides.omitDepth) delete source.subscribeDepth;
  return source;
}

function runFixture(overrides: MockOverrides = {}) {
  return runDataSourceConformance(createMockSource(overrides), {
    nowMs: NOW,
    requireLiveUpdate: true,
    liveObservationMs: 0,
    postUnsubscribeMs: 0,
    depthObservationMs: 0,
  });
}

function issueCodes(report: Awaited<ReturnType<typeof runFixture>>): string[] {
  return report.issues.map((issue) => issue.code);
}

describe("runDataSourceConformance", () => {
  it("passes a valid deterministic adapter with depth", async () => {
    const report = await runFixture();

    expect(report.ok).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.observations).toMatchObject({
      symbolTicker: TICKER,
      listedSymbolCount: 1,
      searchResultCount: 1,
      initialHistoryCount: 200,
      forwardHistoryCount: 200,
      rangedHistoryCount: 100,
      liveUpdatesBeforeUnsubscribe: 1,
      depthSupported: true,
      depthSnapshotsBeforeUnsubscribe: 1,
    });
  });

  it("passes a valid deterministic adapter without optional depth support", async () => {
    const report = await runFixture({ omitDepth: true });

    expect(report.ok).toBe(true);
    expect(report.observations.depthSupported).toBe(false);
    expect(report.observations.depthSnapshotsBeforeUnsubscribe).toBe(0);
  });

  it("catches non-monotonic history candles", async () => {
    const candles = makeCandles();
    [candles[350], candles[351]] = [candles[351], candles[350]];

    const report = await runFixture({ candles });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("candles/order");
  });

  it("catches epoch-second timestamps as a unit error", async () => {
    const candles = makeCandles().map((row) => ({
      ...row,
      timestamp: Math.floor(row.timestamp / 1000),
    }));

    const report = await runFixture({ candles });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("candles/timestamp-units");
  });

  it("catches invalid OHLC relationships and non-finite values", async () => {
    const candles = makeCandles();
    candles[320] = {
      ...candles[320],
      high: candles[320].low - 1,
    };
    candles[321] = {
      ...candles[321],
      close: Number.NaN,
    };

    const report = await runFixture({ candles });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("candles/ohlc-invalid");
  });

  it("catches forward pagination that overlaps already loaded history", async () => {
    const report = await runFixture({ ignoreTo: true });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("history/forward-overlap");
  });

  it("catches candles at or after the exclusive history upper bound", async () => {
    const candles = [...makeCandles(), candle(NOW, 999)];
    const report = await runFixture({ candles, ignoreTo: true });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("history/window-violation");
  });

  it("catches history responses below the requested lower bound", async () => {
    const report = await runFixture({ ignoreFrom: true });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("history/window-violation");
  });

  it("catches malformed symbol metadata", async () => {
    const report = await runFixture({
      symbols: [
        { ticker: TICKER, pricePrecision: -1 },
        { ticker: TICKER },
        { ticker: "" },
        { ticker: "MOCK:OTHER", name: 42 } as PartialSymbolInfo,
      ],
    });

    expect(report.ok).toBe(false);
    const codes = issueCodes(report);
    expect(codes).toContain("symbols/invalid-precision");
    expect(codes).toContain("symbols/duplicate-ticker");
    expect(codes).toContain("symbols/invalid-shape");
    expect(codes).toContain("symbols/invalid-text-field");
  });

  it("catches malformed venue instrument metadata", async () => {
    const report = await runFixture({
      symbols: [
        {
          ticker: TICKER,
          metadata: { baseAsset: "MOCK", tickSize: -0.01, stepSize: Number.NaN },
        },
      ],
    });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("symbols/invalid-metadata");
  });

  it("accepts well-formed venue instrument metadata", async () => {
    const report = await runFixture({
      symbols: [
        {
          ticker: TICKER,
          metadata: {
            baseAsset: "MOCK",
            quoteAsset: "USD",
            marketType: "spot",
            tickSize: 0.01,
            stepSize: 0.001,
            minQuantity: 0.001,
            minNotional: 5,
            venueSymbol: TICKER,
            status: "trading",
            listedAt: 1_600_000_000_000,
          },
        },
      ],
    });

    expect(report.ok).toBe(true);
    expect(issueCodes(report)).not.toContain("symbols/invalid-metadata");
  });

  it("catches search results that miss the exact ticker", async () => {
    const report = await runFixture({ searchResults: [] });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("search/exact-ticker-missing");
  });

  it("catches candle callbacks emitted after unsubscribe", async () => {
    const report = await runFixture({ emitAfterCandleUnsubscribe: true });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("subscription/callback-after-unsubscribe");
  });

  it("catches missing required deterministic live updates", async () => {
    const report = await runFixture({ emitLive: false });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("subscription/no-live-update");
  });

  it("catches misordered depth levels and non-positive sizes", async () => {
    const report = await runFixture({
      depthSnapshot: {
        bids: [
          [100, 1],
          [100.5, 2],
          [99.5, 0],
        ],
        asks: [
          [101, 1],
          [100.5, 2],
          [102, -1],
        ],
      },
    });

    expect(report.ok).toBe(false);
    const codes = issueCodes(report);
    expect(codes).toContain("depth/ordering");
    expect(codes).toContain("depth/nonpositive-size");
  });

  it("catches depth callbacks emitted after unsubscribe", async () => {
    const report = await runFixture({ emitAfterDepthUnsubscribe: true });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("depth/callback-after-unsubscribe");
  });

  it("catches depth implementations that never produce a snapshot", async () => {
    const report = await runFixture({ emitDepth: false });

    expect(report.ok).toBe(false);
    expect(issueCodes(report)).toContain("depth/no-snapshot");
  });

  it("assertDataSourceConformance throws a formatted report for malformed adapters", async () => {
    await expect(
      assertDataSourceConformance(createMockSource({ emitAfterCandleUnsubscribe: true }), {
        nowMs: NOW,
        liveObservationMs: 0,
        postUnsubscribeMs: 0,
        depthObservationMs: 0,
      }),
    ).rejects.toThrow(/Data source mock failed conformance:[\s\S]*subscription\/callback-after-unsubscribe/);
  });
});
