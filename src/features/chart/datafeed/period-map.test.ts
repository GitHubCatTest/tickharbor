import { describe, expect, it } from "vitest";
import { binancePeriodPlan, binancePeriodToInterval, mapBinanceKline } from "./binance";
import { bybitPeriodPlan, bybitPeriodToInterval, mapBybitKline } from "./bybit";
import { bitgetPeriodPlan, mapBitgetKline } from "./bitget";
import { hyperliquidPeriodPlan, hyperliquidPeriodToInterval, mapHyperliquidCandle } from "./hyperliquid";
import { krakenPeriodPlan, mapKrakenOhlcRow } from "./kraken";
import { mapOkxKline, okxPeriodPlan, okxPeriodToBar } from "./okx";
import type { CandleBucket } from "./candles";
import type { TerminalPeriod } from "./types";

const p = (span: number, type: TerminalPeriod["type"]): TerminalPeriod => ({
  span,
  type,
  label: "",
});

const fixed = (minutes: number): CandleBucket => ({
  kind: "fixed",
  intervalMs: minutes * 60_000,
});

describe("exchange period mappings: exact native intervals", () => {
  it("maps native Binance periods exactly", () => {
    expect(binancePeriodToInterval(p(1, "minute"))).toBe("1m");
    expect(binancePeriodToInterval(p(3, "minute"))).toBe("3m");
    expect(binancePeriodToInterval(p(15, "minute"))).toBe("15m");
    expect(binancePeriodToInterval(p(30, "minute"))).toBe("30m");
    expect(binancePeriodToInterval(p(2, "hour"))).toBe("2h");
    expect(binancePeriodToInterval(p(6, "hour"))).toBe("6h");
    expect(binancePeriodToInterval(p(8, "hour"))).toBe("8h");
    expect(binancePeriodToInterval(p(12, "hour"))).toBe("12h");
    expect(binancePeriodToInterval(p(1, "day"))).toBe("1d");
    expect(binancePeriodToInterval(p(1, "week"))).toBe("1w");
    expect(binancePeriodToInterval(p(1, "month"))).toBe("1M");
    // Native periods must not aggregate.
    expect(binancePeriodPlan(p(8, "hour")).bucket).toBeUndefined();
  });

  it("maps native Bybit periods exactly", () => {
    expect(bybitPeriodToInterval(p(5, "minute"))).toBe("5");
    expect(bybitPeriodToInterval(p(2, "hour"))).toBe("120");
    expect(bybitPeriodToInterval(p(6, "hour"))).toBe("360");
    expect(bybitPeriodToInterval(p(12, "hour"))).toBe("720");
    expect(bybitPeriodToInterval(p(1, "day"))).toBe("D");
    expect(bybitPeriodToInterval(p(1, "week"))).toBe("W");
    expect(bybitPeriodToInterval(p(1, "month"))).toBe("M");
    expect(bybitPeriodPlan(p(12, "hour")).bucket).toBeUndefined();
  });

  it("maps native OKX periods exactly using documented UTC-aligned bars", () => {
    expect(okxPeriodToBar(p(1, "hour"))).toBe("1H");
    expect(okxPeriodToBar(p(2, "hour"))).toBe("2H");
    expect(okxPeriodToBar(p(4, "hour"))).toBe("4H");
    expect(okxPeriodToBar(p(6, "hour"))).toBe("6Hutc");
    expect(okxPeriodToBar(p(12, "hour"))).toBe("12Hutc");
    expect(okxPeriodToBar(p(1, "day"))).toBe("1Dutc");
    expect(okxPeriodToBar(p(1, "week"))).toBe("1Wutc");
    expect(okxPeriodToBar(p(1, "month"))).toBe("1Mutc");
    expect(okxPeriodPlan(p(6, "hour")).bucket).toBeUndefined();
  });

  it("maps native Bitget periods exactly", () => {
    expect(bitgetPeriodPlan(p(3, "minute"))).toMatchObject({
      granularity: "3min",
      wsChannel: "candle3m",
    });
    expect(bitgetPeriodPlan(p(4, "hour"))).toMatchObject({
      granularity: "4h",
      wsChannel: "candle4H",
    });
    expect(bitgetPeriodPlan(p(6, "hour")).bucket).toBeUndefined();
    expect(bitgetPeriodPlan(p(12, "hour")).bucket).toBeUndefined();
    expect(bitgetPeriodPlan(p(1, "day"))).toMatchObject({
      granularity: "1day",
      wsChannel: "candle1D",
    });
    expect(bitgetPeriodPlan(p(1, "week"))).toMatchObject({
      granularity: "1week",
      wsChannel: "candle1W",
    });
    expect(bitgetPeriodPlan(p(1, "month"))).toMatchObject({
      granularity: "1M",
      wsChannel: "candle1M",
    });
  });

  it("maps native Kraken periods exactly", () => {
    expect(krakenPeriodPlan(p(1, "minute"))).toMatchObject({ interval: 1 });
    expect(krakenPeriodPlan(p(15, "minute"))).toMatchObject({ interval: 15 });
    expect(krakenPeriodPlan(p(30, "minute"))).toMatchObject({ interval: 30 });
    expect(krakenPeriodPlan(p(1, "hour"))).toMatchObject({ interval: 60 });
    expect(krakenPeriodPlan(p(4, "hour"))).toMatchObject({ interval: 240 });
    expect(krakenPeriodPlan(p(1, "day"))).toMatchObject({ interval: 1440 });
    expect(krakenPeriodPlan(p(1, "week"))).toEqual(
      expect.objectContaining({ interval: 10080, bucket: undefined }),
    );
    expect(krakenPeriodPlan(p(1, "day")).bucket).toBeUndefined();
  });

  it("maps native Hyperliquid periods exactly", () => {
    expect(hyperliquidPeriodToInterval(p(15, "minute"))).toBe("15m");
    expect(hyperliquidPeriodToInterval(p(2, "hour"))).toBe("2h");
    expect(hyperliquidPeriodToInterval(p(8, "hour"))).toBe("8h");
    expect(hyperliquidPeriodToInterval(p(12, "hour"))).toBe("12h");
    expect(hyperliquidPeriodToInterval(p(1, "day"))).toBe("1d");
    expect(hyperliquidPeriodToInterval(p(1, "week"))).toBe("1w");
    expect(hyperliquidPeriodToInterval(p(1, "month"))).toBe("1M");
    expect(hyperliquidPeriodPlan(p(8, "hour")).bucket).toBeUndefined();
  });
});

describe("exchange period mappings: exact client aggregation", () => {
  it("aggregates 10m from native 5m candles everywhere", () => {
    expect(binancePeriodPlan(p(10, "minute"))).toMatchObject({
      rest: "5m",
      bucket: fixed(10),
    });
    expect(bybitPeriodPlan(p(10, "minute"))).toMatchObject({
      rest: "5",
      bucket: fixed(10),
    });
    expect(bitgetPeriodPlan(p(10, "minute"))).toMatchObject({
      granularity: "5min",
      wsChannel: "candle5m",
      bucket: fixed(10),
    });
    expect(okxPeriodPlan(p(10, "minute"))).toMatchObject({
      rest: "5m",
      bucket: fixed(10),
    });
    expect(krakenPeriodPlan(p(10, "minute"))).toMatchObject({
      interval: 5,
      bucket: fixed(10),
    });
    expect(hyperliquidPeriodPlan(p(10, "minute"))).toMatchObject({
      rest: "5m",
      bucket: fixed(10),
    });
  });

  it("aggregates 45m from native 15m candles everywhere", () => {
    expect(binancePeriodPlan(p(45, "minute"))).toMatchObject({ rest: "15m", bucket: fixed(45) });
    expect(bybitPeriodPlan(p(45, "minute"))).toMatchObject({ rest: "15", bucket: fixed(45) });
    expect(bitgetPeriodPlan(p(45, "minute"))).toMatchObject({ granularity: "15min", bucket: fixed(45) });
    expect(okxPeriodPlan(p(45, "minute"))).toMatchObject({ rest: "15m", bucket: fixed(45) });
    expect(krakenPeriodPlan(p(45, "minute"))).toMatchObject({ interval: 15, bucket: fixed(45) });
    expect(hyperliquidPeriodPlan(p(45, "minute"))).toMatchObject({ rest: "15m", bucket: fixed(45) });
  });

  it("aggregates 3h from native 1h candles everywhere", () => {
    expect(binancePeriodPlan(p(3, "hour"))).toMatchObject({ rest: "1h", bucket: fixed(180) });
    expect(bybitPeriodPlan(p(3, "hour"))).toMatchObject({ rest: "60", bucket: fixed(180) });
    expect(bitgetPeriodPlan(p(3, "hour"))).toMatchObject({ granularity: "1h", bucket: fixed(180) });
    expect(okxPeriodPlan(p(3, "hour"))).toMatchObject({ rest: "1H", bucket: fixed(180) });
    expect(krakenPeriodPlan(p(3, "hour"))).toMatchObject({ interval: 60, bucket: fixed(180) });
    expect(hyperliquidPeriodPlan(p(3, "hour"))).toMatchObject({ rest: "1h", bucket: fixed(180) });
  });

  it("builds Bitget 2h candles exactly from documented 1h candles", () => {
    expect(bitgetPeriodPlan(p(2, "hour"))).toMatchObject({
      granularity: "1h",
      wsChannel: "candle1H",
      baseMs: 3_600_000,
      bucket: fixed(120),
    });
  });

  it("builds Kraken sub-day candles from base intervals that evenly divide them", () => {
    // 240-minute candles straddle 6h boundaries, so 6h must use the 60-minute base.
    expect(krakenPeriodPlan(p(2, "hour"))).toMatchObject({ interval: 60, bucket: fixed(120) });
    expect(krakenPeriodPlan(p(6, "hour"))).toMatchObject({ interval: 60, bucket: fixed(360) });
    expect(krakenPeriodPlan(p(8, "hour"))).toMatchObject({ interval: 240, bucket: fixed(480) });
    expect(krakenPeriodPlan(p(12, "hour"))).toMatchObject({ interval: 240, bucket: fixed(720) });
  });

  it("builds 8h candles exactly on venues without a native 8h", () => {
    expect(bybitPeriodPlan(p(8, "hour"))).toMatchObject({ rest: "240", bucket: fixed(480) });
    expect(bitgetPeriodPlan(p(8, "hour"))).toMatchObject({ granularity: "4h", bucket: fixed(480) });
    expect(okxPeriodPlan(p(8, "hour"))).toMatchObject({ rest: "4H", bucket: fixed(480) });
  });

  it("builds Hyperliquid 6h from 2h candles, which evenly divide it", () => {
    expect(hyperliquidPeriodPlan(p(6, "hour"))).toMatchObject({ rest: "2h", bucket: fixed(360) });
  });

  it("builds Kraken 3m from 1m candles because Kraken has no 3m interval", () => {
    expect(krakenPeriodPlan(p(3, "minute"))).toMatchObject({ interval: 1, bucket: fixed(3) });
  });

  it("builds calendar months on Kraken from daily candles, never the 15-day interval", () => {
    const plan = krakenPeriodPlan(p(1, "month"));
    expect(plan.interval).toBe(1440);
    expect(plan.bucket).toEqual({ kind: "calendar", unit: "month" });
  });

  it("uses native calendar months where venues support them", () => {
    expect(binancePeriodPlan(p(1, "month"))).toMatchObject({ rest: "1M", bucket: undefined });
    expect(bybitPeriodPlan(p(1, "month"))).toMatchObject({ rest: "M", bucket: undefined });
    expect(bitgetPeriodPlan(p(1, "month")).bucket).toBeUndefined();
    expect(okxPeriodPlan(p(1, "month"))).toMatchObject({ rest: "1Mutc", bucket: undefined });
    expect(hyperliquidPeriodPlan(p(1, "month"))).toMatchObject({ rest: "1M", bucket: undefined });
  });

  it("builds calendar years from monthly candles where available, daily on Kraken", () => {
    expect(binancePeriodPlan(p(1, "year"))).toMatchObject({
      rest: "1M",
      bucket: { kind: "calendar", unit: "year" },
    });
    expect(okxPeriodPlan(p(1, "year"))).toMatchObject({
      rest: "1Mutc",
      bucket: { kind: "calendar", unit: "year" },
    });
    expect(krakenPeriodPlan(p(1, "year"))).toMatchObject({
      interval: 1440,
      bucket: { kind: "calendar", unit: "year" },
    });
  });

  it("never degrades to a wrong shorter-or-longer interval", () => {
    // Historical fallbacks like 3h -> 2H or 2d -> 1Dutc must not reappear:
    // either the exact target is native (no bucket) or the bucket width must
    // exactly match the requested period.
    const cases: Array<[TerminalPeriod, number]> = [
      [p(3, "hour"), 180],
      [p(2, "day"), 2 * 1440],
      [p(45, "minute"), 45],
    ];
    for (const [period, minutes] of cases) {
      for (const plan of [
        binancePeriodPlan(period),
        bybitPeriodPlan(period),
        bitgetPeriodPlan(period),
        okxPeriodPlan(period),
        krakenPeriodPlan(period),
        hyperliquidPeriodPlan(period),
      ]) {
        if (!plan.bucket) {
          // Native exact: only acceptable when the venue truly serves it.
          // 3h/2d/45m are native nowhere in the integrated venues.
          throw new Error(`expected aggregation bucket for ${period.span} ${period.type}`);
        }
        expect(plan.bucket).toEqual(fixed(minutes));
      }
    }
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

describe("custom exact timeframe planning", () => {
  it("uses exact native intervals when a custom label matches one", () => {
    const plan = binancePeriodPlan({ span: 4, type: "hour", label: "4H" });
    expect(plan).toMatchObject({ rest: "4h", ws: "4h" });
    expect(plan.bucket).toBeUndefined();
  });

  it("aggregates nonstandard fixed intervals from an exact divisor base", () => {
    const sevenMinutes = binancePeriodPlan({ span: 7, type: "minute", label: "7m" });
    expect(sevenMinutes).toMatchObject({ rest: "1m", ws: "1m" });
    expect(sevenMinutes.bucket).toEqual({ kind: "fixed", intervalMs: 7 * 60_000 });

    const thirteenHours = krakenPeriodPlan({ span: 13, type: "hour", label: "13H" });
    expect(thirteenHours.rest).toBe(60);
    expect(thirteenHours.bucket).toEqual({ kind: "fixed", intervalMs: 13 * 3_600_000 });
  });

  it("constructs multi-week and multi-month targets through calendar grouping", () => {
    const twoWeeks = binancePeriodPlan({ span: 2, type: "week", label: "2W" });
    expect(twoWeeks).toMatchObject({ rest: "1w", ws: "1w" });
    expect(twoWeeks.bucket).toEqual({ kind: "calendar", unit: "week", step: 2 });

    const quarter = binancePeriodPlan({ span: 3, type: "month", label: "3M" });
    expect(quarter).toMatchObject({ rest: "1M", ws: "1M" });
    expect(quarter.bucket).toEqual({ kind: "calendar", unit: "month", step: 3 });

    const twoYears = binancePeriodPlan({ span: 2, type: "year", label: "2Y" });
    expect(twoYears.bucket).toEqual({ kind: "calendar", unit: "year", step: 2 });
  });
});
