import { describe, expect, it } from "vitest";
import {
  buildDepthCurves,
  buildLadder,
  computeImbalance,
  normalizeDepthLevels,
} from "./book";
import type { DepthSnapshot } from "./types";

const depth: DepthSnapshot = {
  bids: [
    [100, 4],
    [99, 2],
    [98, 1],
  ],
  asks: [
    [101, 2],
    [102, 2],
    [103, 3],
  ],
};

describe("orderflow book math", () => {
  it("normalizes, merges, filters, and sorts levels best-first", () => {
    expect(
      normalizeDepthLevels(
        [
          [99, 1],
          [100, 2],
          [99, 3],
          [101, 0],
          [Number.NaN, 5],
        ],
        "bid",
      ),
    ).toEqual([
      [100, 2],
      [99, 4],
    ]);

    expect(
      normalizeDepthLevels(
        [
          [102, 1],
          [101, 2],
          [102, 3],
        ],
        "ask",
      ),
    ).toEqual([
      [101, 2],
      [102, 4],
    ]);
  });

  it("builds cumulative ladder rows with spread and mid", () => {
    const ladder = buildLadder(depth, 2);
    expect(ladder.bids).toEqual([
      { price: 100, size: 4, total: 4 },
      { price: 99, size: 2, total: 6 },
    ]);
    expect(ladder.asks).toEqual([
      { price: 101, size: 2, total: 2 },
      { price: 102, size: 2, total: 4 },
    ]);
    expect(ladder.spread).toBeCloseTo(1);
    expect(ladder.spreadPct).toBeCloseTo(1);
    expect(ladder.mid).toBeCloseTo(100.5);
  });

  it("computes volume imbalance and micropressure", () => {
    const imbalance = computeImbalance(depth.bids, depth.asks);
    expect(imbalance).not.toBeNull();
    expect(imbalance!.bidVolume).toBeCloseTo(7);
    expect(imbalance!.askVolume).toBeCloseTo(7);
    expect(imbalance!.bidShare).toBeCloseTo(0.5);
    expect(imbalance!.volumeRatio).toBeCloseTo(1);
    // Best bid size (4) outweighs best ask size (2), pulling microprice above mid.
    expect(imbalance!.microprice).toBeCloseTo((100 * 2 + 101 * 4) / 6);
    expect(imbalance!.micropriceDeltaBps).toBeGreaterThan(0);
    expect(computeImbalance(depth.bids, depth.asks, 1)!.topImbalance).toBeGreaterThan(0);
  });

  it("returns null imbalance for an empty book", () => {
    expect(computeImbalance([], [])).toBeNull();
  });

  it("builds cumulative curves on a shared ascending price axis", () => {
    const curves = buildDepthCurves(depth, 3);
    expect(curves.bids).toEqual([
      { price: 98, total: 7 },
      { price: 99, total: 6 },
      { price: 100, total: 4 },
    ]);
    expect(curves.asks).toEqual([
      { price: 101, total: 2 },
      { price: 102, total: 4 },
      { price: 103, total: 7 },
    ]);
    expect(curves.minPrice).toBe(98);
    expect(curves.maxPrice).toBe(103);
    expect(curves.maxTotal).toBe(7);
  });
});
