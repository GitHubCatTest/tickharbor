import { describe, expect, it } from "vitest";
import type { KLineData } from "@/core/klinechart";
import { KagiTransformer, transformKagiBars } from "./index";

const MINUTE = 60_000;
const period = { span: 1, type: "minute" as const };
const config = { reversalAmount: 2 };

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
  return transformKagiBars(closes.map((close, index) => candle(index, close)), config, period);
}

describe("transformKagiBars", () => {
  it("extends the active segment in place instead of adding columns", () => {
    const result = transform([100, 101, 102]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      open: 100,
      close: 102,
      _chartType: "kagi",
      _kagiDirection: 1,
      _sourceRangeStartTimestamp: 0,
      _sourceRangeEndTimestamp: 3 * MINUTE,
    });
  });

  it("does not reverse before the configured amount and reverses exactly at it", () => {
    const noReversal = transform([100, 101, 102, 100.1]);
    expect(noReversal).toHaveLength(1);
    expect(noReversal[0].close).toBe(102);

    const result = transform([100, 101, 102, 100.1, 100]);
    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({
      open: 102,
      close: 100,
      _kagiDirection: -1,
    });
  });

  it("extends a reversed segment in the new direction", () => {
    const result = transform([100, 101, 102, 100, 99]);

    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({ open: 102, close: 99, _kagiDirection: -1 });
    expect(result[1].timestamp).toBeGreaterThan(result[0].timestamp);
  });

  it("emits update events with a stable timestamp for incremental consumers", () => {
    const transformer = new KagiTransformer(config);
    transformer.processBar(candle(0, 100), { closeTimestamp: MINUTE });
    const created = transformer.processBar(candle(1, 101), { closeTimestamp: 2 * MINUTE });
    const updated = transformer.processBar(candle(2, 102), { closeTimestamp: 3 * MINUTE });

    expect(created).toHaveLength(1);
    expect(updated).toHaveLength(1);
    expect(updated[0].timestamp).toBe(created[0].timestamp);
    expect(updated[0].close).toBe(102);
  });

  it("rejects invalid reversal settings", () => {
    expect(() => transformKagiBars([candle(0, 100)], { reversalAmount: 0 }, period)).toThrow(
      /reversalAmount/,
    );
    expect(() =>
      transformKagiBars([candle(0, 100)], { reversalAmount: Number.NaN }, period),
    ).toThrow(/reversalAmount/);
  });
});
