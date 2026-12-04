import { describe, expect, it } from "vitest";
import {
  mapYahooChartCandles,
  mapYahooSearchQuotes,
  yahooPeriodPlan,
  YahooFinanceDataSource,
  clampYahooHistoryStart,
  applyYahooTickToCandle,
  yahooTargetBucket,
} from "./yahoo";
import type { TerminalPeriod } from "./types";

function period(span: number, type: TerminalPeriod["type"]): TerminalPeriod {
  return { span, type, label: `${span}${type}` };
}

describe("Yahoo Finance period planning", () => {
  it("uses documented native intervals where available", () => {
    expect(yahooPeriodPlan(period(1, "minute")).rest).toBe("1m");
    expect(yahooPeriodPlan(period(5, "minute")).rest).toBe("5m");
    expect(yahooPeriodPlan(period(30, "minute")).rest).toBe("30m");
    expect(yahooPeriodPlan(period(1, "hour")).rest).toBe("60m");
    expect(yahooPeriodPlan(period(1, "day")).rest).toBe("1d");
    expect(yahooPeriodPlan(period(1, "week")).rest).toBe("1wk");
    expect(yahooPeriodPlan(period(1, "month")).rest).toBe("1mo");
  });

  it("aggregates missing terminal intervals from exact divisors", () => {
    expect(yahooPeriodPlan(period(3, "minute"))).toMatchObject({ rest: "1m", bucket: { kind: "fixed" } });
    expect(yahooPeriodPlan(period(10, "minute"))).toMatchObject({ rest: "5m", bucket: { kind: "fixed" } });
    expect(yahooPeriodPlan(period(45, "minute"))).toMatchObject({ rest: "15m", bucket: { kind: "fixed" } });
    expect(yahooPeriodPlan(period(3, "hour"))).toMatchObject({ rest: "90m", bucket: { kind: "fixed" } });
    expect(yahooPeriodPlan(period(4, "hour"))).toMatchObject({ rest: "60m", bucket: { kind: "fixed" } });
    expect(yahooPeriodPlan(period(1, "year"))).toMatchObject({ rest: "1mo", bucket: { kind: "calendar", unit: "year" } });
  });



  it("folds live ticks into the exact active custom candle without inventing volume", () => {
    const bucket = yahooTargetBucket(period(7, "minute"));
    const start = Math.floor(Date.UTC(2026, 0, 5, 12, 36, 30) / (7 * 60_000)) * 7 * 60_000;
    const at = start + 30_000;
    const first = applyYahooTickToCandle(undefined, {
      symbol: "AAPL",
      price: 100,
      timeMs: at,
      marketHours: 1,
    }, bucket);
    expect(first).toMatchObject({
      timestamp: start,
      open: 100,
      high: 100,
      low: 100,
      close: 100,
    });
    expect(first.volume).toBeUndefined();

    const seeded = { ...first, volume: 10_000 };
    const updated = applyYahooTickToCandle(seeded, {
      symbol: "AAPL",
      price: 103,
      timeMs: at + 20_000,
      marketHours: 1,
    }, bucket);
    expect(updated).toMatchObject({ open: 100, high: 103, low: 100, close: 103, volume: 10_000 });

    const stale = applyYahooTickToCandle(updated, {
      symbol: "AAPL",
      price: 99,
      timeMs: at - 60_000,
      marketHours: 1,
    }, bucket);
    expect(stale).toBe(updated);
  });

  it("clamps intraday history to Yahoo retention instead of erroring on old windows", () => {
    const now = 1_800_000_000_000;
    expect(clampYahooHistoryStart("15m", 0, now, now)).toBe(now - 60 * 86_400_000);
    expect(clampYahooHistoryStart("1m", now - 20 * 86_400_000, now, now)).toBe(now - 20 * 86_400_000);
    expect(clampYahooHistoryStart("15m", 0, now - 61 * 86_400_000, now)).toBeNull();
    expect(clampYahooHistoryStart("1d", 0, now - 10_000 * 86_400_000, now)).toBe(0);
  });
});

describe("Yahoo payload mapping", () => {
  it("maps searched equities, indexes, futures, currencies, and ETFs", () => {
    const mapped = mapYahooSearchQuotes({
      quotes: [
        { symbol: "GC=F", shortname: "Gold Feb 26", quoteType: "FUTURE", exchDisp: "COMEX" },
        { symbol: "^GSPC", shortname: "S&P 500", quoteType: "INDEX", exchDisp: "SNP" },
        { symbol: "EURUSD=X", shortname: "EUR/USD", quoteType: "CURRENCY", exchDisp: "Forex" },
        { symbol: "AAPL", shortname: "Apple Inc.", quoteType: "EQUITY", exchDisp: "NASDAQ" },
        { symbol: "BAD", shortname: "bad", quoteType: "OPTION" },
      ],
    });
    expect(mapped.map((item) => item.ticker)).toEqual(["GC=F", "^GSPC", "EURUSD=X", "AAPL"]);
    expect(mapped[0]).toMatchObject({ exchange: "COMEX", assetType: "FUTURE" });
    expect(mapped[2]?.pricePrecision).toBe(5);
  });

  it("maps sparse chart quote arrays and drops incomplete candles", () => {
    const mapped = mapYahooChartCandles({
      chart: {
        result: [
          {
            timestamp: [1_700_000_000, 1_700_008_640, 1_700_017_280],
            indicators: {
              quote: [
                {
                  open: [100, null, 102],
                  high: [110, null, 108],
                  low: [90, null, 98],
                  close: [105, null, 104],
                  volume: [1000, null, 1200],
                },
              ],
            },
          },
        ],
      },
    });
    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toMatchObject({
      timestamp: 1_700_000_000_000,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 1000,
    });
  });

  it("exposes the seeded traditional-market symbols before search loads", async () => {
    const source = new YahooFinanceDataSource();
    const items = await source.listFilteredSymbols("");
    const tickers = items.map((item) => item.ticker);
    expect(tickers).toContain("^GSPC");
    expect(tickers).toContain("GC=F");
    expect(tickers).toContain("CL=F");
    expect(tickers).toContain("EURUSD=X");
  });
});
