import { describe, expect, it } from "vitest";
import {
  aggregateCandles,
  filterCandleWindow,
  FixedIntervalCandleAggregator,
  sortAndDedupeCandles,
} from "./candles";
import type { KLineData } from "./types";

function bar(timestamp: number, overrides: Partial<KLineData> = {}): KLineData {
  return {
    timestamp,
    open: 10,
    high: 12,
    low: 9,
    close: 11,
    volume: 1,
    turnover: 11,
    ...overrides,
  };
}


describe("filterCandleWindow", () => {
  it("uses an inclusive lower bound and exclusive upper bound", () => {
    expect(filterCandleWindow([bar(1_000), bar(2_000), bar(3_000)], 1_000, 3_000)
      .map((candle) => candle.timestamp)).toEqual([1_000, 2_000]);
  });

  it("treats from=0 as unbounded", () => {
    expect(filterCandleWindow([bar(1_000), bar(4_000)], 0, 3_000)
      .map((candle) => candle.timestamp)).toEqual([1_000]);
  });
});

describe("sortAndDedupeCandles", () => {
  it("sorts ascending, drops malformed bars, and lets later duplicates win", () => {
    const result = sortAndDedupeCandles([
      bar(2_000, { close: 20 }),
      bar(1_000, { close: 10 }),
      bar(Number.NaN),
      bar(1_000, { close: 11, volume: 2 }),
    ]);

    expect(result.map((c) => c.timestamp)).toEqual([1_000, 2_000]);
    expect(result[0]).toMatchObject({ close: 11, volume: 2 });
  });
});

describe("aggregateCandles", () => {
  it("aggregates fixed-width buckets with correct OHLCV and turnover", () => {
    const hour = 3_600_000;
    const result = aggregateCandles([
      bar(0, { open: 100, high: 110, low: 95, close: 105, volume: 2, turnover: 205 }),
      bar(hour, { open: 105, high: 120, low: 101, close: 118, volume: 3, turnover: 335 }),
      bar(2 * hour, { open: 118, close: 112 }),
    ], 2 * hour);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      timestamp: 0,
      open: 100,
      high: 120,
      low: 95,
      close: 118,
      volume: 5,
      turnover: 540,
    });
    expect(result[1].timestamp).toBe(2 * hour);
  });
});

describe("FixedIntervalCandleAggregator", () => {
  it("replaces partial updates for the same base candle instead of double counting", () => {
    const hour = 3_600_000;
    const aggregator = new FixedIntervalCandleAggregator(2 * hour);

    const first = aggregator.push(bar(0, { volume: 1, close: 101 }));
    expect(first).toMatchObject({ timestamp: 0, volume: 1, close: 101 });

    const correctedFirst = aggregator.push(bar(0, { volume: 2, close: 102 }));
    expect(correctedFirst).toMatchObject({ timestamp: 0, volume: 2, close: 102 });

    const both = aggregator.push(bar(hour, { volume: 3, close: 108 }));
    expect(both).toMatchObject({ timestamp: 0, volume: 5, close: 108 });
  });

  it("starts a new aggregate at the bucket boundary and can be reset", () => {
    const hour = 3_600_000;
    const aggregator = new FixedIntervalCandleAggregator(2 * hour);
    aggregator.push(bar(0, { volume: 2 }));
    const next = aggregator.push(bar(2 * hour, { volume: 4 }));
    expect(next).toMatchObject({ timestamp: 2 * hour, volume: 4 });

    aggregator.reset();
    expect(aggregator.push(bar(2 * hour, { volume: 4 }))).toMatchObject({
      timestamp: 2 * hour,
      volume: 4,
    });
  });


  it("suppresses an unseeded mid-bucket start instead of emitting partial history", () => {
    const hour = 3_600_000;
    const aggregator = new FixedIntervalCandleAggregator(2 * hour);

    // 11:30 belongs to the 10:00-12:00 bucket, but the stream only knows the
    // 11:00 base candle; emitting it would erase the 10:00 half.
    expect(aggregator.push(bar(hour))).toBeNull();
    expect(aggregator.push(bar(2 * hour))).toMatchObject({ timestamp: 2 * hour });
  });

  it("uses seeded base candles for correct open/high/low and volume", () => {
    const hour = 3_600_000;
    const aggregator = new FixedIntervalCandleAggregator(2 * hour);
    aggregator.seed([
      bar(0, { open: 100, high: 110, low: 95, close: 105, volume: 2, turnover: 200 }),
    ]);

    expect(aggregator.push(bar(hour, { open: 105, high: 120, low: 100, close: 118, volume: 3, turnover: 340 }))).toEqual({
      timestamp: 0,
      open: 100,
      high: 120,
      low: 95,
      close: 118,
      volume: 5,
      turnover: 540,
    });
  });

});