import { describe, expect, it } from "vitest";
import { runBacktest, type BacktestStrategy, type OhlcvCandle } from "@/features/backtesting/engine";
import {
  BACKTEST_COMPARISON_STORAGE_KEY,
  clearBacktestComparisonSnapshot,
  compareComparisonMetricValues,
  createBacktestRunSnapshot,
  parseBacktestRunSnapshot,
  readBacktestComparisonSnapshot,
  serializeBacktestRunSnapshot,
  writeBacktestComparisonSnapshot,
} from "./run-comparison";

function candle(index: number, close: number): OhlcvCandle {
  return {
    timestamp: (index + 1) * 60_000,
    open: index === 0 ? close : close - 5,
    high: close,
    low: close - 5,
    close,
  };
}

function profitableStrategy(): BacktestStrategy {
  return {
    name: "comparison-test",
    decide({ index }) {
      if (index === 0) return { target: "long" };
      return { target: "hold" };
    },
  };
}

function makeResult() {
  return runBacktest(
    [candle(0, 100), candle(1, 105), candle(2, 110), candle(3, 115)],
    profitableStrategy(),
    { feeRate: 0, slippageRate: 0, closeOnEnd: true },
  );
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe("backtest run comparison snapshots", () => {
  it("round-trips compact snapshots, including null and infinite metric sentinels", () => {
    const created = createBacktestRunSnapshot(makeResult(), {
      savedAt: 1_700_000_000_000,
      dataContext: "BTCUSDT 1h",
      parameterSummary: "Fast MA=10, Slow MA=30",
    });
    const snapshot = {
      ...created,
      metrics: {
        ...created.metrics,
        profitFactor: Number.POSITIVE_INFINITY,
        sharpeRatio: null,
      },
    };

    const parsed = parseBacktestRunSnapshot(serializeBacktestRunSnapshot(snapshot));
    expect(parsed).toEqual(snapshot);
    expect(parsed?.metrics.profitFactor).toBe(Number.POSITIVE_INFINITY);
    expect(parsed?.metrics.sharpeRatio).toBeNull();
  });

  it("stores, reads, and clears one browser-local baseline", () => {
    const storage = memoryStorage();
    const snapshot = createBacktestRunSnapshot(makeResult(), { savedAt: 1234 });

    expect(writeBacktestComparisonSnapshot(snapshot, storage)).toBe(true);
    expect(storage.values.has(BACKTEST_COMPARISON_STORAGE_KEY)).toBe(true);
    expect(readBacktestComparisonSnapshot(storage)).toEqual(snapshot);
    expect(clearBacktestComparisonSnapshot(storage)).toBe(true);
    expect(readBacktestComparisonSnapshot(storage)).toBeNull();
  });

  it("rejects malformed snapshots instead of trusting localStorage", () => {
    expect(parseBacktestRunSnapshot("not json")).toBeNull();
    expect(parseBacktestRunSnapshot("{}")).toBeNull();

    const snapshot = createBacktestRunSnapshot(makeResult(), { savedAt: 1234 });
    const serialized = JSON.parse(serializeBacktestRunSnapshot(snapshot)) as {
      metrics: Record<string, unknown>;
    };
    delete serialized.metrics.winRate;
    expect(parseBacktestRunSnapshot(JSON.stringify(serialized))).toBeNull();
  });

  it("suppresses misleading non-finite deltas except exact equality", () => {
    expect(compareComparisonMetricValues(10, 7)).toBe(3);
    expect(compareComparisonMetricValues(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(0);
    expect(compareComparisonMetricValues(Number.POSITIVE_INFINITY, 10)).toBeNull();
    expect(compareComparisonMetricValues(null, 10)).toBeNull();
    expect(compareComparisonMetricValues(Number.NaN, Number.NaN)).toBeNull();
  });
});
