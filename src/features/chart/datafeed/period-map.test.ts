import { describe, expect, it } from "vitest";
import { binancePeriodToInterval, mapBinanceKline } from "./binance";
import { bybitPeriodToInterval, mapBybitKline } from "./bybit";
import { bitgetPeriodPlan, mapBitgetKline } from "./bitget";
import { hyperliquidPeriodToInterval, mapHyperliquidCandle } from "./hyperliquid";
import { krakenPeriodPlan, mapKrakenOhlcRow } from "./kraken";
import { mapOkxKline, okxPeriodToBar } from "./okx";
import type { TerminalPeriod } from "./types";

const p = (span: number, type: TerminalPeriod["type"]): TerminalPeriod => ({
  span,
  type,
  label: "",
});

describe("exchange period mappings", () => {
  it("maps supported Binance periods exactly", () => {
    expect(binancePeriodToInterval(p(15, "minute"))).toBe("15m");
    expect(binancePeriodToInterval(p(2, "hour"))).toBe("2h");
    expect(binancePeriodToInterval(p(8, "hour"))).toBe("8h");
    expect(binancePeriodToInterval(p(1, "day"))).toBe("1d");
    expect(binancePeriodToInterval(p(1, "week"))).toBe("1w");
    expect(binancePeriodToInterval(p(1, "month"))).toBe("1M");
  });

  it("maps supported Bybit periods exactly", () => {
    expect(bybitPeriodToInterval(p(5, "minute"))).toBe("5");
    expect(bybitPeriodToInterval(p(2, "hour"))).toBe("120");
    expect(bybitPeriodToInterval(p(1, "day"))).toBe("D");
  });

  it("uses documented UTC-aligned OKX coarse bars", () => {
    expect(okxPeriodToBar(p(1, "hour"))).toBe("1H");
    expect(okxPeriodToBar(p(2, "hour"))).toBe("2H");
    expect(okxPeriodToBar(p(6, "hour"))).toBe("6Hutc");
    expect(okxPeriodToBar(p(1, "day"))).toBe("1Dutc");
    expect(okxPeriodToBar(p(1, "week"))).toBe("1Wutc");
    expect(okxPeriodToBar(p(1, "month"))).toBe("1Mutc");
  });

  it("never emits unsupported OKX intervals", () => {
    expect(okxPeriodToBar(p(3, "hour"))).toBe("2H");
    expect(okxPeriodToBar(p(2, "day"))).toBe("1Dutc");
  });

  it("builds Bitget 2h candles from documented 1h candles", () => {
    expect(bitgetPeriodPlan(p(2, "hour"))).toMatchObject({
      granularity: "1h",
      wsChannel: "candle1H",
      aggregateMs: 2 * 3_600_000,
      baseMs: 3_600_000,
    });
    expect(bitgetPeriodPlan(p(4, "hour"))).toMatchObject({
      granularity: "4h",
      wsChannel: "candle4H",
    });
  });

  it("builds Kraken 2h candles from documented 60-minute candles", () => {
    expect(krakenPeriodPlan(p(2, "hour"))).toMatchObject({
      interval: 60,
      aggregateMs: 2 * 3_600_000,
      baseMs: 3_600_000,
    });
    expect(krakenPeriodPlan(p(1, "week"))).toEqual({ interval: 10080 });
    expect(krakenPeriodPlan(p(1, "month"))).toEqual({ interval: 21600 });
  });

  it("maps Hyperliquid periods exactly", () => {
    expect(hyperliquidPeriodToInterval(p(15, "minute"))).toBe("15m");
    expect(hyperliquidPeriodToInterval(p(2, "hour"))).toBe("2h");
    expect(hyperliquidPeriodToInterval(p(8, "hour"))).toBe("8h");
    expect(hyperliquidPeriodToInterval(p(1, "day"))).toBe("1d");
    expect(hyperliquidPeriodToInterval(p(1, "month"))).toBe("1M");
  });
});

describe("exchange candle row mappings", () => {
  it("maps Binance REST rows including quote turnover at index 7", () => {
    expect(mapBinanceKline([
      "1000", "1", "2", "0.5", "1.5", "10", "1999", "15", "4",
    ])).toEqual({
      timestamp: 1000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 10,
      turnover: 15,
    });
  });

  it("maps Bybit rows including turnover", () => {
    expect(mapBybitKline(["1000", "1", "2", "0.5", "1.5", "10", "15"])).toMatchObject({
      timestamp: 1000,
      turnover: 15,
    });
  });

  it("maps OKX rows using quote-currency volume at index 7", () => {
    expect(mapOkxKline(["1000", "1", "2", "0.5", "1.5", "10", "12", "15", "1"])).toMatchObject({
      timestamp: 1000,
      volume: 10,
      turnover: 15,
    });
  });

  it("maps Bitget rows using quote volume at index 7 with USDT fallback", () => {
    expect(mapBitgetKline(["1000", "1", "2", "0.5", "1.5", "10", "12", "15"])).toMatchObject({
      turnover: 15,
    });
    expect(mapBitgetKline(["1000", "1", "2", "0.5", "1.5", "10", "12"])).toMatchObject({
      turnover: 12,
    });
  });

  it("maps Kraken second timestamps and estimates turnover from vwap*volume", () => {
    expect(mapKrakenOhlcRow(["1.5", "100", "110", "90", "105", "102", "3", "7"])).toEqual({
      timestamp: 1500,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 3,
      turnover: 306,
    });
  });

  it("maps Hyperliquid string-number candle objects", () => {
    expect(mapHyperliquidCandle({
      t: 1000,
      T: 1999,
      s: "BTC",
      i: "1h",
      o: "100",
      c: "105",
      h: "110",
      l: "90",
      v: "3.5",
      n: 7,
    })).toEqual({
      timestamp: 1000,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 3.5,
    });
  });
});
