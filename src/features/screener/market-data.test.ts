import { describe, expect, it } from "vitest";
import {
  mapYahooPredefinedScreenerRows,
  mapYahooSparkRows,
} from "./market-data";

const NOW = 1_800_000_000_000;

describe("Yahoo traditional-market screener mappings", () => {
  it("deduplicates valid predefined-equity quotes and preserves real day fields", () => {
    const payload = {
      finance: {
        result: [
          {
            quotes: [
              {
                symbol: "AAPL",
                shortName: "Apple Inc.",
                fullExchangeName: "NasdaqGS",
                regularMarketPrice: 201.5,
                regularMarketChangePercent: 1.25,
                regularMarketVolume: 51_000_000,
                regularMarketDayHigh: 203,
                regularMarketDayLow: 198,
                regularMarketTime: 1_799_999_900,
              },
              {
                symbol: "aapl",
                regularMarketPrice: 999,
                regularMarketChangePercent: 99,
                regularMarketVolume: 1,
                regularMarketDayHigh: 1,
                regularMarketDayLow: 1,
              },
              {
                symbol: "BROKEN",
                regularMarketPrice: Number.NaN,
              },
            ],
          },
        ],
      },
    };

    const rows = mapYahooPredefinedScreenerRows(payload, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticker: "AAPL",
      name: "Apple Inc.",
      source: "yahoo",
      exchange: "NasdaqGS",
      price: 201.5,
      changePercent: 1.25,
      volume: 51_000_000,
      high: 203,
      low: 198,
      updatedAt: 1_799_999_900_000,
    });
  });

  it("maps batched spark metadata for indexes, futures, and currencies", () => {
    const payload = {
      spark: {
        result: [
          {
            response: [
              {
                meta: {
                  symbol: "GC=F",
                  shortName: "Gold Futures",
                  fullExchangeName: "COMEX",
                  regularMarketPrice: 2400.5,
                  regularMarketChangePercent: -0.4,
                  regularMarketDayHigh: 2415,
                  regularMarketDayLow: 2390,
                  regularMarketTime: 1_799_999_900,
                },
              },
            ],
          },
        ],
      },
    };

    expect(mapYahooSparkRows(payload, NOW)).toEqual([
      expect.objectContaining({
        ticker: "GC=F",
        source: "yahoo",
        exchange: "COMEX",
        price: 2400.5,
        changePercent: -0.4,
        high: 2415,
        low: 2390,
      }),
    ]);
    expect(Number.isNaN(mapYahooSparkRows(payload, NOW)[0].volume)).toBe(true);
  });

  it("rejects malformed payloads instead of fabricating rows", () => {
    expect(mapYahooPredefinedScreenerRows(null)).toEqual([]);
    expect(mapYahooPredefinedScreenerRows({ finance: { result: [{ quotes: "bad" }] } })).toEqual([]);
    expect(mapYahooSparkRows({ spark: { result: "bad" } })).toEqual([]);
  });
});
