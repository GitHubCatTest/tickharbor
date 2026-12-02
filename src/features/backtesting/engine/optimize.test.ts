import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BacktestValidationError,
  createParameterSweepCombinations,
  runBacktestParameterSweep,
  type BacktestStrategy,
  type OhlcvCandle,
} from "./index";

function candle(index: number, open: number, close: number): OhlcvCandle {
  return {
    timestamp: (index + 1) * 60_000,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
  };
}

const candles = [
  candle(0, 100, 100),
  candle(1, 100, 105),
  candle(2, 105, 108),
  candle(3, 110, 110),
];

function sizedStrategy(size: number): BacktestStrategy {
  return {
    name: `sized-${size}`,
    decide({ index }) {
      if (index === 0) return { target: "long", sizeFraction: size };
      if (index === 2) return { target: "flat" };
      return { target: "hold" };
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("parameter sweep combinations", () => {
  it("enumerates a deterministic Cartesian product with the final parameter fastest", () => {
    expect(
      createParameterSweepCombinations([
        { key: "fast", values: [2, 3, 2] },
        { key: "slow", values: [4, 5] },
      ]),
    ).toEqual([
      { index: 0, values: { fast: 2, slow: 4 } },
      { index: 1, values: { fast: 2, slow: 5 } },
      { index: 2, values: { fast: 3, slow: 4 } },
      { index: 3, values: { fast: 3, slow: 5 } },
    ]);
  });

  it("rejects duplicate keys, empty values, and combinations above the safety cap", () => {
    expect(() =>
      createParameterSweepCombinations([
        { key: "x", values: [1] },
        { key: "x", values: [2] },
      ]),
    ).toThrow(BacktestValidationError);
    expect(() => createParameterSweepCombinations([{ key: "x", values: [] }])).toThrow(
      "at least one value",
    );
    expect(() =>
      createParameterSweepCombinations(
        [
          { key: "x", values: [1, 2, 3] },
          { key: "y", values: [1, 2, 3] },
        ],
        8,
      ),
    ).toThrow("safety cap");
  });
});

describe("runBacktestParameterSweep", () => {
  it("ranks deterministic backtests by the selected metric", async () => {
    const progress: number[] = [];
    const summary = await runBacktestParameterSweep({
      candles,
      parameters: [{ key: "size", values: [0.25, 1, 0.5] }],
      createStrategy: (values) => sizedStrategy(values.size),
      backtestOptions: {
        initialCash: 10_000,
        feeRate: 0,
        slippageRate: 0,
        closeOnEnd: true,
      },
      metric: "netProfit",
      yieldControl: () => undefined,
      onProgress: ({ completed }) => progress.push(completed),
    });

    expect(summary.totalCombinations).toBe(3);
    expect(summary.completedCombinations).toBe(3);
    expect(summary.best?.parameters.size).toBe(1);
    expect(summary.results.map((run) => run.parameters.size)).toEqual([1, 0.5, 0.25]);
    expect(summary.results.map((run) => run.combinationIndex)).toEqual([1, 2, 0]);
    expect(progress).toEqual([1, 2, 3]);
    expect(summary.best?.result.metrics.netProfit).toBeGreaterThan(0);
  });

  it("breaks metric ties by deterministic combination order", async () => {
    const summary = await runBacktestParameterSweep({
      candles,
      parameters: [{ key: "size", values: [0.25, 0.5] }],
      createStrategy: (values) => sizedStrategy(values.size),
      backtestOptions: { feeRate: 0, closeOnEnd: true },
      metric: "profitFactor",
      yieldControl: () => undefined,
    });

    expect(summary.results.every((run) => run.score === Number.POSITIVE_INFINITY)).toBe(true);
    expect(summary.results.map((run) => run.combinationIndex)).toEqual([0, 1]);
  });

  it("runs sliced batches without blocking fake-time advancement", async () => {
    vi.useFakeTimers();
    const promise = runBacktestParameterSweep({
      candles,
      parameters: [{ key: "size", values: [0.25, 0.5, 1] }],
      createStrategy: (values) => sizedStrategy(values.size),
      backtestOptions: { feeRate: 0 },
      metric: "netProfit",
      sliceSize: 1,
    });

    await vi.runAllTimersAsync();
    const summary = await promise;
    expect(summary.completedCombinations).toBe(3);
    expect(summary.best?.parameters.size).toBe(1);
  });


  it("skips invalid combinations deterministically while preserving source indexes", async () => {
    const summary = await runBacktestParameterSweep({
      candles,
      parameters: [{ key: "size", values: [0.25, -1, 0.5] }],
      includeCombination: (values) => values.size > 0,
      createStrategy: (values) => sizedStrategy(values.size),
      backtestOptions: { feeRate: 0 },
      metric: "netProfit",
      yieldControl: () => undefined,
    });

    expect(summary.totalCombinations).toBe(2);
    expect(summary.results.map((run) => run.combinationIndex)).toEqual([2, 0]);
  });

  it("supports minimization metrics and aborts deterministically", async () => {
    const volatileCandles = [
      candle(0, 100, 100),
      candle(1, 100, 90),
      candle(2, 95, 100),
      candle(3, 110, 110),
    ];
    const summary = await runBacktestParameterSweep({
      candles: volatileCandles,
      parameters: [{ key: "size", values: [1, 0.5] }],
      createStrategy: (values) => sizedStrategy(values.size),
      backtestOptions: { feeRate: 0 },
      metric: "maxDrawdownPct",
      yieldControl: () => undefined,
    });
    expect(summary.best?.parameters.size).toBe(0.5);

    const controller = new AbortController();
    controller.abort();
    await expect(
      runBacktestParameterSweep({
        candles,
        parameters: [{ key: "size", values: [1] }],
        createStrategy: (values) => sizedStrategy(values.size),
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
