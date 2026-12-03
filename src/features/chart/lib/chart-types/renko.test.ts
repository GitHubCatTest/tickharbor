import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import { transformRenkoBars } from "./index";

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };
const config = { boxSize: 1, reversalAmount: 2 };

function candle(index: number, close: number): KLineData {
  return {
    timestamp: index * MINUTE,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
  };
}

function transform(closes: number[]) {
  return transformRenkoBars(closes.map((close, index) => candle(index, close)), config, period);
}

describe("transformRenkoBars", () => {
  it("does not emit bricks before price moves by one box", () => {
    expect(transform([100, 100.99])).toEqual([]);
  });

  it("emits multiple same-direction bricks from one completed source bar", () => {
    const result = transform([100, 103.2]);

    expect(result).toHaveLength(3);
    expect(result.map((bar) => [bar.open, bar.close])).toEqual([
      [100, 101],
      [101, 102],
      [102, 103],
    ]);
    expect(result.map((bar) => [bar.high, bar.low])).toEqual([
      [101, 100],
      [102, 101],
      [103, 102],
    ]);
    expect(result[0].timestamp).toBe(2 * MINUTE);
    expect(result[1].timestamp).toBe(2 * MINUTE + 1);
    expect(result[2].timestamp).toBe(2 * MINUTE + 2);
    expect(result[0]).toMatchObject({
      _chartType: "renko",
      _sourceTimestamp: MINUTE,
      _sourceCloseTimestamp: 2 * MINUTE,
      _rawClose: 103.2,
      _renkoDirection: 1,
    });
  });

  it("continues in the trend after one box and reverses only after the configured reversal amount", () => {
    const result = transform([100, 102, 101.5, 100]);

    expect(result).toHaveLength(4);
    expect(result.map((bar) => [bar.open, bar.close, bar._renkoDirection])).toEqual([
      [100, 101, 1],
      [101, 102, 1],
      [102, 101, -1],
      [101, 100, -1],
    ]);
  });

  it("does not reverse early on a fractional move that is short of the reversal amount", () => {
    const almost = transform([100, 102, 100.1]);
    expect(almost).toHaveLength(2);

    const reversed = transform([100, 102, 100.1, 100]);
    expect(reversed).toHaveLength(4);
    expect(reversed.slice(-2).map((bar) => [bar.open, bar.close])).toEqual([
      [102, 101],
      [101, 100],
    ]);
  });

  it("handles exact decimal box boundaries deterministically", () => {
    const result = transformRenkoBars(
      [1, 1.3].map((close, index) => candle(index, close)),
      { boxSize: 0.1, reversalAmount: 2 },
      period,
    );

    expect(result).toHaveLength(3);
    const expected = [
      [1, 1.1],
      [1.1, 1.2],
      [1.2, 1.3],
    ];
    result.forEach((bar, index) => {
      expect(bar.open).toBeCloseTo(expected[index][0], 12);
      expect(bar.close).toBeCloseTo(expected[index][1], 12);
    });
  });

  it("rejects invalid config values", () => {
    expect(() =>
      transformRenkoBars([candle(0, 100)], { boxSize: 0, reversalAmount: 2 }, period),
    ).toThrow(/boxSize/);
    expect(() =>
      transformRenkoBars([candle(0, 100)], { boxSize: 1, reversalAmount: 1.5 }, period),
    ).toThrow(/reversalAmount/);
  });

  it("rejects malformed and unsorted input bars", () => {
    expect(() =>
      transformRenkoBars([{ ...candle(0, 100), close: Number.NaN }], config, period),
    ).toThrow(/close/);
    expect(() =>
      transformRenkoBars([candle(1, 100), candle(0, 101)], config, period),
    ).toThrow(/strictly ascending/);
  });

  it("guards against pathological single-bar brick explosions", () => {
    expect(() => transform([100, 1101])).toThrow(/increase the box size/);
  });
});
