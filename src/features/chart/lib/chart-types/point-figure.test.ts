import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import { transformPointFigureBars } from "./index";

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };
const config = { boxSize: 1, reversalAmount: 3 };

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
  return transformPointFigureBars(
    closes.map((close, index) => candle(index, close)),
    config,
    period,
  );
}

describe("transformPointFigureBars", () => {
  it("extends the active column in place by whole boxes", () => {
    const result = transform([100, 101, 102]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      open: 100,
      close: 102,
      _chartType: "point_figure",
      _pointFigureDirection: 1,
      _pointFigureBoxes: 2,
    });
  });

  it("does not reverse early on a fractional move short of the reversal amount", () => {
    const result = transform([100, 101, 102, 99.1]);

    expect(result).toHaveLength(1);
    expect(result[0].close).toBe(102);
  });

  it("reverses exactly at the configured box count", () => {
    const result = transform([100, 101, 102, 99.1, 99]);

    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({
      open: 102,
      close: 99,
      _pointFigureDirection: -1,
      _pointFigureBoxes: 3,
    });
  });

  it("continues a reversal column and then reverses back upward", () => {
    const result = transform([100, 101, 102, 99, 98, 101]);

    expect(result).toHaveLength(3);
    expect(result.map((bar) => [bar.open, bar.close, bar._pointFigureDirection])).toEqual([
      [100, 102, 1],
      [102, 98, -1],
      [98, 101, 1],
    ]);
    expect(result.map((bar) => bar._pointFigureBoxes)).toEqual([2, 4, 3]);
  });

  it("keeps timestamps strictly increasing across columns", () => {
    const result = transform([100, 101, 102, 99, 98, 101]);

    for (let index = 1; index < result.length; index += 1) {
      expect(result[index].timestamp).toBeGreaterThan(result[index - 1].timestamp);
    }
  });

  it("rejects invalid config values", () => {
    expect(() =>
      transformPointFigureBars([candle(0, 100)], { boxSize: -1, reversalAmount: 3 }, period),
    ).toThrow(/boxSize/);
    expect(() =>
      transformPointFigureBars([candle(0, 100)], { boxSize: 1, reversalAmount: 0 }, period),
    ).toThrow(/reversalAmount/);
  });
});
