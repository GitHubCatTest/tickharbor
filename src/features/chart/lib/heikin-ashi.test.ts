import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import { toHeikinAshi, toHeikinAshiBar } from "./heikin-ashi";

function bar(timestamp: number, open: number, high: number, low: number, close: number): KLineData {
  return { timestamp, open, high, low, close, volume: 10, turnover: 100 };
}

describe("Heikin Ashi transformation", () => {
  it("uses the standard first-bar and chained-bar formulas", () => {
    const first = toHeikinAshiBar(bar(0, 10, 14, 9, 13), null);
    expect(first).toMatchObject({
      open: 11.5,
      close: 11.5,
      high: 14,
      low: 9,
      _rawOpen: 10,
      _rawClose: 13,
    });

    const second = toHeikinAshiBar(bar(60_000, 13, 16, 12, 15), first);
    expect(second.open).toBe(11.5);
    expect(second.close).toBe(14);
    expect(second.high).toBe(16);
    expect(second.low).toBe(11.5);
  });

  it("preserves timestamps, volume, turnover, and original OHLC metadata in batch order", () => {
    const result = toHeikinAshi([
      bar(0, 10, 14, 9, 13),
      bar(60_000, 13, 16, 12, 15),
    ]);

    expect(result.map((item) => item.timestamp)).toEqual([0, 60_000]);
    expect(result[1]).toMatchObject({
      volume: 10,
      turnover: 100,
      _rawOpen: 13,
      _rawHigh: 16,
      _rawLow: 12,
      _rawClose: 15,
    });
  });
});
