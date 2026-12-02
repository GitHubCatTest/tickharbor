import { describe, expect, it } from "vitest";
import {
  filterScreenerRows,
  sortScreenerRows,
  squarifiedTreemap,
  topRowsByVolume,
} from "./screener-utils";
import type { ScreenerTicker } from "./types";

function row(input: Partial<ScreenerTicker> & Pick<ScreenerTicker, "ticker" | "source">): ScreenerTicker {
  return {
    id: `${input.source}:${input.ticker}`,
    ticker: input.ticker,
    name: input.name ?? input.ticker,
    source: input.source,
    exchange: input.exchange ?? input.source,
    price: input.price ?? 100,
    changePercent: input.changePercent ?? 0,
    volume: input.volume ?? 1_000,
    high: input.high ?? 110,
    low: input.low ?? 90,
    updatedAt: input.updatedAt ?? 0,
  };
}

const ROWS = [
  row({ ticker: "BTCUSDT", source: "binance", price: 100_000, changePercent: 2, volume: 900 }),
  row({ ticker: "ETH-USDT", source: "okx", price: 4_000, changePercent: -1, volume: 800 }),
  row({ ticker: "SOLUSDT", source: "bybit", price: 200, changePercent: 5, volume: 700 }),
];

describe("sortScreenerRows", () => {
  it("sorts numeric columns in the requested direction", () => {
    expect(
      sortScreenerRows(ROWS, { key: "change", direction: "asc" }).map((r) => r.ticker),
    ).toEqual(["ETH-USDT", "BTCUSDT", "SOLUSDT"]);
    expect(
      sortScreenerRows(ROWS, { key: "volume", direction: "desc" }).map((r) => r.volume),
    ).toEqual([900, 800, 700]);
  });

  it("sorts symbols alphabetically", () => {
    expect(
      sortScreenerRows(ROWS, { key: "symbol", direction: "asc" }).map((r) => r.ticker),
    ).toEqual(["BTCUSDT", "ETH-USDT", "SOLUSDT"]);
  });
});

describe("filterScreenerRows", () => {
  it("matches compact ticker queries across exchange symbol formats", () => {
    expect(filterScreenerRows(ROWS, "ethusdt", "all").map((r) => r.ticker)).toEqual([
      "ETH-USDT",
    ]);
  });

  it("applies the source filter before text matching", () => {
    expect(filterScreenerRows(ROWS, "usdt", "okx").map((r) => r.source)).toEqual(["okx"]);
    expect(filterScreenerRows(ROWS, "usdt", "bitget")).toEqual([]);
  });
});

describe("topRowsByVolume", () => {
  it("returns the highest-volume rows without mutating input", () => {
    const input = [...ROWS];
    expect(topRowsByVolume(input, 2).map((r) => r.volume)).toEqual([900, 800]);
    expect(input.map((r) => r.volume)).toEqual([900, 800, 700]);
  });
});

describe("squarifiedTreemap", () => {
  it("lays out every weighted item inside the requested bounds without overlap", () => {
    const width = 120;
    const height = 80;
    const weights = [50, 25, 15, 8, 2];
    const rects = squarifiedTreemap(weights, width, height);

    expect(rects).toHaveLength(weights.length);
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1e-6);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height + 1e-6);
    }

    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const overlapX = Math.max(
          0,
          Math.min(rects[a].x + rects[a].width, rects[b].x + rects[b].width) -
            Math.max(rects[a].x, rects[b].x),
        );
        const overlapY = Math.max(
          0,
          Math.min(rects[a].y + rects[a].height, rects[b].y + rects[b].height) -
            Math.max(rects[a].y, rects[b].y),
        );
        expect(overlapX * overlapY).toBeLessThan(1e-5);
      }
    }
  });

  it("splits space evenly when all weights are zero", () => {
    const rects = squarifiedTreemap([0, 0], 100, 100);
    const areas = rects.map((rect) => rect.width * rect.height);
    expect(areas[0]).toBeCloseTo(areas[1], 3);
  });
});
