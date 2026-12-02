import { describe, expect, it } from "vitest";
import {
  applyAdvancedScreenerFilters,
  countActiveAdvancedScreenerFilters,
  deserializeScreenerFilterState,
  normalizeScreenerAdvancedFilters,
  normalizeScreenerFilterPresets,
  serializeScreenerFilterState,
} from "./screener-filters";
import type { ScreenerAdvancedFilterState, ScreenerTicker } from "./types";

function row(input: Partial<ScreenerTicker> & Pick<ScreenerTicker, "ticker" | "source">): ScreenerTicker {
  return {
    id: `${input.source}:${input.ticker}`,
    ticker: input.ticker,
    name: input.name ?? input.ticker,
    source: input.source,
    exchange: input.exchange ?? input.source,
    price: input.price ?? 100,
    changePercent: input.changePercent ?? 0,
    volume: input.volume ?? 10,
    quoteVolume: input.quoteVolume,
    high: input.high ?? 120,
    low: input.low ?? 80,
    updatedAt: input.updatedAt ?? 0,
  };
}

const ROWS = [
  row({ ticker: "BTCUSDT", source: "binance", exchange: "Binance", price: 100, changePercent: 10, volume: 5, quoteVolume: 500 }),
  row({ ticker: "ETH-USDT", source: "binance", exchange: "Binance", price: 50, changePercent: 5, volume: 20, quoteVolume: 1_000 }),
  row({ ticker: "SOLUSDT", source: "okx", exchange: "OKX", price: 200, changePercent: -5, volume: 30, quoteVolume: 6_000 }),
  row({ ticker: "XRPUSDT", source: "bitget", exchange: "Bitget", price: 1, changePercent: 1, volume: 100, quoteVolume: 100 }),
];

function advanced(input: Partial<ScreenerAdvancedFilterState>): ScreenerAdvancedFilterState {
  return {
    numericRules: [],
    includeText: "",
    excludeText: "",
    sources: [],
    exchanges: [],
    ...input,
  };
}

function tickers(rows: readonly ScreenerTicker[]): string[] {
  return rows.map((entry) => entry.ticker);
}

describe("applyAdvancedScreenerFilters numeric operators", () => {
  it("applies greater-than and greater-or-equal predicates", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "gt", enabled: true, value: 4 }],
    })))).toEqual(["BTCUSDT", "ETH-USDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "gte", enabled: true, value: 10 }],
    })))).toEqual(["BTCUSDT"]);
  });

  it("applies less-than, less-or-equal, and inclusive between predicates", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "lt", enabled: true, value: 0 }],
    })))).toEqual(["SOLUSDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "lte", enabled: true, value: 1 }],
    })))).toEqual(["SOLUSDT", "XRPUSDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "between", enabled: true, min: -5, max: 1 }],
    })))).toEqual(["SOLUSDT", "XRPUSDT"]);
  });

  it("can filter derived metrics such as quote turnover", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "volumeValue", operator: "gte", enabled: true, value: 1_000 }],
    })))).toEqual(["ETH-USDT", "SOLUSDT"]);
  });

  it("ignores incomplete editor rules instead of hiding every row", () => {
    expect(applyAdvancedScreenerFilters(ROWS, {
      numericRules: [{ id: "draft", field: "price", operator: "gte", enabled: true }],
      includeText: "",
      excludeText: "",
      sources: [],
      exchanges: [],
    })).toHaveLength(ROWS.length);
  });
});

describe("applyAdvancedScreenerFilters text and venue constraints", () => {
  it("matches include text against compact tickers, names, exchanges, and sources", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({ includeText: "ethusdt" })))).toEqual(["ETH-USDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({ includeText: "okx" })))).toEqual(["SOLUSDT"]);
  });

  it("excludes matching text and supports exact source sets", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      excludeText: "btc",
      sources: ["binance", "bitget"],
    })))).toEqual(["ETH-USDT", "XRPUSDT"]);
  });

  it("treats exchange entries as case-insensitive OR fragments", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({ exchanges: ["okx", "bitget"] })))).toEqual(["SOLUSDT", "XRPUSDT"]);
  });
});

describe("applyAdvancedScreenerFilters rank operators", () => {
  it("selects top and bottom N rows by rankable fields", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "change", operator: "topN", enabled: true, count: 2 }],
    })))).toEqual(["BTCUSDT", "ETH-USDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [{ id: "a", field: "volumeValue", operator: "bottomN", enabled: true, count: 1 }],
    })))).toEqual(["XRPUSDT"]);
  });

  it("intersects multiple rank rules independently of their order", () => {
    const first = advanced({
      numericRules: [
        { id: "a", field: "change", operator: "topN", enabled: true, count: 2 },
        { id: "b", field: "volumeValue", operator: "topN", enabled: true, count: 2 },
      ],
    });
    const second = advanced({ numericRules: [...first.numericRules].reverse() });
    expect(tickers(applyAdvancedScreenerFilters(ROWS, first))).toEqual(["ETH-USDT"]);
    expect(tickers(applyAdvancedScreenerFilters(ROWS, second))).toEqual(["ETH-USDT"]);
  });

  it("ranks inside the universe remaining after row-local filters", () => {
    expect(tickers(applyAdvancedScreenerFilters(ROWS, advanced({
      numericRules: [
        { id: "universe", field: "volumeValue", operator: "gte", enabled: true, value: 1_000 },
        { id: "rank", field: "change", operator: "topN", enabled: true, count: 1 },
      ],
    })))).toEqual(["ETH-USDT"]);
  });
});

describe("filter normalization and serialization", () => {
  it("normalizes swapped ranges, caps rank counts, and drops invalid rules", () => {
    const normalized = normalizeScreenerAdvancedFilters({
      includeText: "  BTC  ",
      excludeText: "",
      sources: ["BINANCE", "binance", "okx"],
      exchanges: ["Binance", "binance", "OKX"],
      numericRules: [
        { id: "range", field: "price", operator: "between", enabled: true, min: 20, max: 10 },
        { id: "rank", field: "change", operator: "topN", enabled: true, count: 10_000 },
        { id: "bad-rank", field: "price", operator: "topN", enabled: true, count: 2 },
        { id: "bad-op", field: "price", operator: "bogus", enabled: true, value: 1 },
      ],
    });
    expect(normalized.includeText).toBe("BTC");
    expect(normalized.sources).toEqual(["binance", "okx"]);
    expect(normalized.exchanges).toEqual(["binance", "okx"]);
    expect(normalized.numericRules).toEqual([
      { id: "range", field: "price", operator: "between", enabled: true, min: 10, max: 20 },
      { id: "rank", field: "change", operator: "topN", enabled: true, count: 1_000 },
    ]);
  });

  it("round-trips Unicode filter state through URL-safe base64url serialization", () => {
    const state = {
      query: "đồng 漢字",
      source: "all",
      advanced: advanced({
        includeText: "BTC/USD",
        excludeText: "leveraged",
        sources: ["binance"],
        exchanges: ["okx"],
        numericRules: [
          { id: "r1", field: "change", operator: "between", enabled: true, min: -2, max: 5 },
          { id: "r2", field: "volumeValue", operator: "topN", enabled: false, count: 20 },
        ],
      }),
    };
    const serialized = serializeScreenerFilterState(state);
    expect(serialized).toMatch(/^thsf1\.[A-Za-z0-9_-]+$/);
    expect(deserializeScreenerFilterState(serialized)).toEqual(state);
  });

  it("canonicalizes equivalent states to the same serialized string", () => {
    const first = serializeScreenerFilterState({
      query: "btc",
      source: "all",
      advanced: advanced({ sources: ["binance", "okx"] }),
    });
    const second = serializeScreenerFilterState({
      source: "all",
      query: "btc",
      advanced: {
        exchanges: [],
        sources: ["binance", "okx", "binance"],
        includeText: "",
        excludeText: "",
        numericRules: [],
      },
    });
    expect(second).toBe(first);
  });

  it("rejects malformed or unsupported serialized input", () => {
    expect(deserializeScreenerFilterState("not-a-filter")).toBeNull();
    expect(deserializeScreenerFilterState("thsf1.!!!")).toBeNull();
    expect(deserializeScreenerFilterState("thsf1.A")).toBeNull();
  });

  it("normalizes persisted presets by dropping invalid or duplicate-name entries", () => {
    const state = { query: "", source: "all", advanced: advanced({}) };
    expect(normalizeScreenerFilterPresets([
      { id: "a", name: "Momentum", state, updatedAt: 1 },
      { id: "b", name: "momentum", state, updatedAt: 2 },
      { id: "c", name: "", state, updatedAt: 3 },
      { id: "d", name: "Broken" },
    ])).toEqual([{ id: "a", name: "Momentum", state, updatedAt: 1 }]);
  });
});

describe("countActiveAdvancedScreenerFilters", () => {
  it("counts enabled complete rules and qualitative constraints", () => {
    expect(countActiveAdvancedScreenerFilters(advanced({
      includeText: "btc",
      sources: ["binance", "okx"],
      exchanges: ["binance"],
      numericRules: [
        { id: "a", field: "price", operator: "gte", enabled: true, value: 1 },
        { id: "b", field: "price", operator: "lte", enabled: false, value: 1 },
      ],
    }))).toBe(5);
  });
});
