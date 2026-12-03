import { describe, expect, it } from "vitest";
import {
  aggregateCandles,
  aggregateCandlesByBucket,
  bucketEndMs,
  bucketStartMs,
  CandleAggregator,
  expandFromForBucket,
  filterCandleWindow,
  FixedIntervalCandleAggregator,
  mergeBaseCandleCache,
  partsPerBucketBound,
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

  it("aligns multi-week buckets to UTC Monday boundaries", () => {
    const bucket = { kind: "calendar", unit: "week", step: 2 } as const;
    // The deterministic two-week cadence in this date range starts on
    // 2024-01-08; any timestamp inside the following fortnight shares that
    // boundary, and 2024-01-22 starts the next exact bucket.
    expect(new Date(bucketStartMs(bucket, Date.UTC(2024, 0, 14))).toISOString()).toBe(
      "2024-01-08T00:00:00.000Z",
    );
    expect(new Date(bucketEndMs(bucket, Date.UTC(2024, 0, 14))).toISOString()).toBe(
      "2024-01-22T00:00:00.000Z",
    );
    expect(new Date(bucketStartMs(bucket, Date.UTC(2024, 0, 22))).toISOString()).toBe(
      "2024-01-22T00:00:00.000Z",
    );
  });

  it("groups months and years on exact UTC calendar boundaries", () => {
    const quarter = { kind: "calendar", unit: "month", step: 3 } as const;
    expect(new Date(bucketStartMs(quarter, Date.UTC(2024, 1, 20))).toISOString()).toBe(
      "2024-01-01T00:00:00.000Z",
    );
    expect(new Date(bucketEndMs(quarter, Date.UTC(2024, 1, 20))).toISOString()).toBe(
      "2024-04-01T00:00:00.000Z",
    );

    const twoYears = { kind: "calendar", unit: "year", step: 2 } as const;
    expect(new Date(bucketStartMs(twoYears, Date.UTC(2025, 5, 1))).toISOString()).toBe(
      "2024-01-01T00:00:00.000Z",
    );
    expect(new Date(bucketEndMs(twoYears, Date.UTC(2025, 5, 1))).toISOString()).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });

describe("calendar bucket aggregation", () => {
  const day = 86_400_000;
  // 2024-01-15T00:00:00Z and friends: real calendar boundaries, not epoch multiples.
  const jan15 = Date.UTC(2024, 0, 15);
  const feb1 = Date.UTC(2024, 1, 1);
  const feb2 = Date.UTC(2024, 1, 2);

  it("aggregates daily candles into exact UTC calendar months", () => {
    const result = aggregateCandlesByBucket([
      bar(jan15, { open: 100, high: 110, low: 95, close: 105, volume: 2 }),
      bar(jan15 + day, { open: 105, high: 120, low: 100, close: 118, volume: 3 }),
      bar(feb1, { open: 118, close: 112, volume: 4 }),
    ], { kind: "calendar", unit: "month" });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      timestamp: Date.UTC(2024, 0, 1),
      open: 100,
      high: 120,
      low: 95,
      close: 118,
      volume: 5,
    });
    expect(result[1]).toMatchObject({ timestamp: feb1, open: 118, close: 112 });
  });

  it("aggregates monthly candles into exact UTC calendar years", () => {
    const result = aggregateCandlesByBucket([
      bar(Date.UTC(2024, 0, 1), { open: 100, close: 105, volume: 2 }),
      bar(Date.UTC(2024, 11, 1), { open: 105, high: 130, close: 120, volume: 3 }),
      bar(Date.UTC(2025, 0, 1), { open: 120, close: 118, volume: 4 }),
    ], { kind: "calendar", unit: "year" });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      timestamp: Date.UTC(2024, 0, 1),
      open: 100,
      close: 120,
      volume: 5,
    });
    expect(result[1].timestamp).toBe(Date.UTC(2025, 0, 1));
  });

  it("keeps 31-day and shorter months in distinct buckets", () => {
    const result = aggregateCandlesByBucket([
      bar(Date.UTC(2024, 0, 31)),
      bar(feb1),
      bar(feb2),
    ], { kind: "calendar", unit: "month" });
    expect(result.map((candle) => candle.timestamp)).toEqual([
      Date.UTC(2024, 0, 1),
      feb1,
    ]);
  });

  it("suppresses unseeded mid-month websocket starts without fabricating bars", () => {
    const aggregator = new CandleAggregator({ kind: "calendar", unit: "month" });
    // Mid-month daily candle first: the aggregate is missing earlier days.
    expect(aggregator.push(bar(jan15))).toBeNull();
    // Once a new month begins, the bucket is aligned and complete.
    expect(aggregator.push(bar(feb1))).toMatchObject({ timestamp: feb1 });
  });

  it("emits correct seeded month-to-date aggregates", () => {
    const aggregator = new CandleAggregator({ kind: "calendar", unit: "month" });
    aggregator.seed([
      bar(Date.UTC(2024, 0, 1), { open: 100, high: 110, low: 90, close: 105, volume: 2 }),
    ]);
    expect(
      aggregator.push(bar(jan15, { open: 106, high: 120, low: 101, close: 118, volume: 3 })),
    ).toEqual({
      timestamp: Date.UTC(2024, 0, 1),
      open: 100,
      high: 120,
      low: 90,
      close: 118,
      volume: 5,
      turnover: 22,
    });
  });
});

describe("expandFromForBucket", () => {
  const hour = 3_600_000;
  it("widens the lower bound to the start of its fixed bucket", () => {
    const bucket = { kind: "fixed", intervalMs: 2 * hour } as const;
    expect(expandFromForBucket(bucket, 3 * hour + 1)).toBe(2 * hour);
    expect(expandFromForBucket(bucket, 2 * hour)).toBe(2 * hour);
  });

  it("widens the lower bound to the start of its calendar month", () => {
    const jan15 = Date.UTC(2024, 0, 15);
    expect(expandFromForBucket({ kind: "calendar", unit: "month" }, jan15)).toBe(
      Date.UTC(2024, 0, 1),
    );
  });

  it("leaves native (bucketless) and unbounded windows untouched", () => {
    expect(expandFromForBucket(undefined, 123_000)).toBe(123_000);
    expect(expandFromForBucket({ kind: "fixed", intervalMs: hour }, 0)).toBe(0);
  });
});

describe("partsPerBucketBound", () => {
  it("counts exact fixed ratios and conservative calendar bounds", () => {
    expect(partsPerBucketBound({ kind: "fixed", intervalMs: 45 * 60_000 }, 15 * 60_000)).toBe(3);
    expect(partsPerBucketBound({ kind: "calendar", unit: "month" }, 86_400_000)).toBe(31);
    expect(partsPerBucketBound({ kind: "calendar", unit: "year" }, 86_400_000)).toBe(366);
  });
});

describe("mergeBaseCandleCache", () => {
  it("merges, dedupes and caps the seed cache to the newest entries", () => {
    const cache = new Map<string, KLineData[]>();
    mergeBaseCandleCache(cache, "k", [bar(1_000), bar(2_000)], 3);
    mergeBaseCandleCache(cache, "k", [bar(2_000, { close: 99 }), bar(3_000), bar(4_000)], 3);
    const candles = cache.get("k") ?? [];
    expect(candles.map((candle) => candle.timestamp)).toEqual([2_000, 3_000, 4_000]);
    expect(candles[0].close).toBe(99);
  });
});
