import { describe, expect, it, vi } from "vitest";
import {
  buildLiquidationHeatBuckets,
  liquidationNotional,
  summarizeLiquidations,
  ThrottledLiquidationAggregator,
} from "./aggregation";
import type { LiquidationEvent } from "./types";

let sequence = 0;

function makeEvent(overrides: Partial<LiquidationEvent>): LiquidationEvent {
  sequence += 1;
  const orderSide = overrides.orderSide ?? "SELL";
  return {
    id: `test:${sequence}`,
    source: "synthetic",
    symbol: "BTCUSDT",
    orderSide,
    positionSide: overrides.positionSide ?? (orderSide === "SELL" ? "LONG" : "SHORT"),
    status: "FILLED",
    price: 100,
    averagePrice: 100,
    quantity: 1,
    filledQuantity: 1,
    notional: 100,
    eventTime: 100_000,
    tradeTime: 100_000,
    synthetic: true,
    ...overrides,
  };
}

describe("liquidationNotional", () => {
  it("uses executed filled quantity times average price before fallback inputs", () => {
    expect(liquidationNotional(125, 4, 100, 10)).toBe(500);
  });

  it("falls back to original quantity times price when execution fields are unusable", () => {
    expect(liquidationNotional(0, 0, 125, 4)).toBe(500);
  });

  it("returns zero for non-finite or non-positive inputs", () => {
    expect(liquidationNotional(Number.NaN, 2, 0, 0)).toBe(0);
    expect(liquidationNotional(-10, 2, -10, 2)).toBe(0);
  });
});

describe("summarizeLiquidations", () => {
  it("separates liquidated long and short notional inside the rolling window", () => {
    const now = 100_000;
    const events = [
      makeEvent({ symbol: "BTCUSDT", notional: 1_000, tradeTime: 95_000, positionSide: "LONG", orderSide: "SELL" }),
      makeEvent({ symbol: "ETHUSDT", notional: 2_500, tradeTime: 96_000, positionSide: "SHORT", orderSide: "BUY" }),
      makeEvent({ symbol: "SOLUSDT", notional: 700, tradeTime: 89_999, positionSide: "LONG", orderSide: "SELL" }),
      makeEvent({ symbol: "SOLUSDT", notional: 900, tradeTime: 100_001, positionSide: "SHORT", orderSide: "BUY" }),
    ];

    const summary = summarizeLiquidations(events, 10_000, now);

    expect(summary.count).toBe(2);
    expect(summary.longCount).toBe(1);
    expect(summary.shortCount).toBe(1);
    expect(summary.totalNotional).toBe(3_500);
    expect(summary.longNotional).toBe(1_000);
    expect(summary.shortNotional).toBe(2_500);
    expect(summary.largestNotional).toBe(2_500);
    expect(summary.largestEvent?.symbol).toBe("ETHUSDT");
    expect(summary.symbolCount).toBe(2);
  });

  it("includes events exactly at the rolling-window boundaries", () => {
    const now = 100_000;
    const events = [
      makeEvent({ notional: 100, tradeTime: 90_000 }),
      makeEvent({ notional: 200, tradeTime: 100_000, orderSide: "BUY", positionSide: "SHORT" }),
      makeEvent({ notional: 300, tradeTime: 89_999 }),
    ];

    const summary = summarizeLiquidations(events, 10_000, now);

    expect(summary.count).toBe(2);
    expect(summary.totalNotional).toBe(300);
    expect(summary.longNotional).toBe(100);
    expect(summary.shortNotional).toBe(200);
  });
});

describe("buildLiquidationHeatBuckets", () => {
  it("allocates events to time buckets and normalizes side intensity against the largest side total", () => {
    const now = 100_000;
    const events = [
      makeEvent({ notional: 100, tradeTime: 61_000, positionSide: "LONG", orderSide: "SELL" }),
      makeEvent({ notional: 300, tradeTime: 79_000, positionSide: "SHORT", orderSide: "BUY" }),
      makeEvent({ notional: 900, tradeTime: 99_999, positionSide: "LONG", orderSide: "SELL" }),
    ];

    const buckets = buildLiquidationHeatBuckets(events, 40_000, 4, now);

    expect(buckets).toHaveLength(4);
    expect(buckets[0].longNotional).toBe(100);
    expect(buckets[1].shortNotional).toBe(300);
    expect(buckets[2].count).toBe(0);
    expect(buckets[3].longNotional).toBe(900);
    expect(buckets[0].longIntensity).toBeCloseTo(100 / 900);
    expect(buckets[1].shortIntensity).toBeCloseTo(300 / 900);
    expect(buckets[3].intensity).toBe(1);
  });

  it("produces zero intensity for an empty window", () => {
    const buckets = buildLiquidationHeatBuckets([], 60_000, 6, 100_000);
    expect(buckets).toHaveLength(6);
    expect(buckets.every((bucket) => bucket.intensity === 0)).toBe(true);
  });
});

describe("ThrottledLiquidationAggregator", () => {
  it("throttles consumer updates without dropping events", () => {
    vi.useFakeTimers();
    try {
      let now = 100_000;
      const aggregator = new ThrottledLiquidationAggregator({
        throttleMs: 100,
        retentionMs: 60_000,
        now: () => now,
      });
      const listener = vi.fn();
      aggregator.subscribe(listener);

      aggregator.ingest(makeEvent({ id: "first", tradeTime: 99_000 }));
      vi.advanceTimersByTime(0);
      expect(listener).toHaveBeenLastCalledWith(
        expect.objectContaining({ ingestedCount: 1 }),
      );
      expect(listener.mock.calls.at(-1)?.[0].events).toHaveLength(1);

      aggregator.ingest(makeEvent({ id: "second", tradeTime: 99_500 }));
      aggregator.ingest(makeEvent({ id: "third", tradeTime: 99_700 }));
      vi.advanceTimersByTime(99);
      expect(listener.mock.calls.at(-1)?.[0].events).toHaveLength(1);

      vi.advanceTimersByTime(1);
      const snapshot = listener.mock.calls.at(-1)?.[0];
      expect(snapshot.events.map((event: LiquidationEvent) => event.id)).toEqual(["third", "second", "first"]);
      expect(snapshot.ingestedCount).toBe(3);
      aggregator.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
