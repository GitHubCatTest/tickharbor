import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import { transformLineBreakBars } from "./index";

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };

function candle(index: number, close: number): KLineData {
  return {
    timestamp: index * MINUTE,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
  };
}

function transform(closes: number[], reversalAmount = 3) {
  return transformLineBreakBars(
    closes.map((close, index) => candle(index, close)),
    { reversalAmount },
    period,
  );
}

describe("transformLineBreakBars", () => {
  it("creates the first line from the first two distinct closes", () => {
    const result = transform([10, 10, 11], 1);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      open: 10,
      close: 11,
      _chartType: "line_break",
      _lineBreakDirection: 1,
      _sourceTimestamp: 2 * MINUTE,
    });
  });

  it("extends in the current direction and ignores smaller opposite closes", () => {
    const result = transform([10, 11, 12, 11.5], 1);

    expect(result.map((bar) => [bar.open, bar.close])).toEqual([
      [10, 11],
      [11, 12],
    ]);
  });

  it("reverses with one-line confirmation after breaking the current line low", () => {
    const result = transform([10, 11, 9], 1);

    expect(result.map((bar) => [bar.open, bar.close, bar._lineBreakDirection])).toEqual([
      [10, 11, 1],
      [11, 9, -1],
    ]);
  });

  it("requires a break of the configured number of line extremes for reversal", () => {
    const equalityDoesNotReverse = transform([10, 11, 12, 13, 10], 3);
    expect(equalityDoesNotReverse).toHaveLength(3);

    const result = transform([10, 11, 12, 13, 9], 3);
    expect(result).toHaveLength(4);
    expect(result.at(-1)).toMatchObject({
      open: 13,
      close: 9,
      _lineBreakDirection: -1,
    });
  });

  it("uses only the latest configured number of lines as reversal context", () => {
    const result = transform([10, 11, 12, 13, 9, 8, 14], 3);

    expect(result.at(-1)).toMatchObject({
      open: 8,
      close: 14,
      _lineBreakDirection: 1,
    });
  });

  it("rejects invalid reversal settings and malformed input", () => {
    expect(() => transform([10, 11], 0)).toThrow(/reversalAmount/);
    expect(() =>
      transformLineBreakBars(
        [{ timestamp: 0, open: 1, high: 0, low: 2, close: 1 }],
        { reversalAmount: 3 },
        period,
      ),
    ).toThrow(/high/);
  });
});
