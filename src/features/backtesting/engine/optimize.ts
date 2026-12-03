import { BacktestValidationError, runBacktest } from "./backtest";
import type {
  BacktestMetrics,
  BacktestOptions,
  BacktestResult,
  BacktestStrategy,
  OhlcvCandle,
} from "./types";

export const BACKTEST_SWEEP_METRICS = {
  netProfit: { label: "Net profit", direction: "max" },
  totalReturnPct: { label: "Total return", direction: "max" },
  finalEquity: { label: "Final equity", direction: "max" },
  profitFactor: { label: "Profit factor", direction: "max" },
  winRate: { label: "Win rate", direction: "max" },
  expectancy: { label: "Expectancy", direction: "max" },
  sharpeRatio: { label: "Sharpe ratio", direction: "max" },
  sortinoRatio: { label: "Sortino ratio", direction: "max" },
  calmarRatio: { label: "Calmar ratio", direction: "max" },
  maxDrawdownPct: { label: "Lowest max drawdown", direction: "min" },
} as const satisfies Record<string, { label: string; direction: "max" | "min" }>;

export type BacktestSweepMetric = keyof typeof BACKTEST_SWEEP_METRICS;

export interface BacktestSweepParameter {
  readonly key: string;
  readonly label?: string;
  /** Numeric values are swept in exactly this order after de-duplication. */
  readonly values: readonly number[];
}

export interface BacktestParameterCombination {
  readonly index: number;
  readonly values: Readonly<Record<string, number>>;
}

export interface BacktestSweepRun {
  readonly combinationIndex: number;
  readonly parameters: Readonly<Record<string, number>>;
  readonly result: BacktestResult;
  readonly score: number;
}

export interface BacktestSweepProgress {
  readonly completed: number;
  readonly total: number;
  readonly latest?: BacktestSweepRun;
}

export interface BacktestSweepSummary {
  readonly metric: BacktestSweepMetric;
  readonly totalCombinations: number;
  readonly completedCombinations: number;
  /** All completed runs sorted by the selected metric, then deterministic input order. */
  readonly results: readonly BacktestSweepRun[];
  readonly best: BacktestSweepRun | null;
}

export interface RunBacktestParameterSweepOptions {
  readonly candles: readonly OhlcvCandle[];
  readonly parameters: readonly BacktestSweepParameter[];
  readonly createStrategy: (
    values: Readonly<Record<string, number>>,
    combinationIndex: number,
  ) => BacktestStrategy;
  readonly backtestOptions?: BacktestOptions;
  readonly metric?: BacktestSweepMetric;
  /** Hard cap intended to keep browser-side sweeps small and responsive. */
  readonly maxCombinations?: number;
  /** Number of deterministic runs executed before yielding control to the browser event loop. */
  readonly sliceSize?: number;
  /** Deterministically omit invalid combinations while preserving their original indexes. */
  readonly includeCombination?: (values: Readonly<Record<string, number>>) => boolean;
  readonly yieldControl?: () => void | Promise<void>;
  readonly onProgress?: (progress: BacktestSweepProgress) => void;
  readonly signal?: AbortSignal;
}

function defaultYieldControl(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Extract a sortable score. Nullable risk-adjusted metrics (`sharpeRatio`,
 * `sortinoRatio`, `calmarRatio`) collapse `null` to NaN, which the
 * comparator always ranks last regardless of direction.
 */
function metricValue(metrics: BacktestMetrics, metric: BacktestSweepMetric): number {
  const value = metrics[metric];
  return value == null ? Number.NaN : value;
}

/** Re-score a completed run for a different ranking metric without re-running it. */
export function scoreBacktestSweepRun(
  run: BacktestSweepRun,
  metric: BacktestSweepMetric,
): BacktestSweepRun {
  return {
    ...run,
    score: metricValue(run.result.metrics, metric),
  };
}

/**
 * Enumerate a Cartesian product in stable input order. The final parameter
 * varies fastest. Duplicate values are removed without reordering so repeated
 * invocations with the same inputs produce identical combination indexes.
 */
export function createParameterSweepCombinations(
  parameters: readonly BacktestSweepParameter[],
  maxCombinations = 100,
): BacktestParameterCombination[] {
  if (!Number.isInteger(maxCombinations) || maxCombinations <= 0) {
    throw new BacktestValidationError("Maximum sweep combinations must be a positive integer.");
  }
  if (parameters.length === 0) {
    throw new BacktestValidationError("At least one sweep parameter is required.");
  }

  const keys = new Set<string>();
  const normalized = parameters.map((parameter) => {
    const key = parameter.key.trim();
    if (!key) throw new BacktestValidationError("Sweep parameter keys must not be empty.");
    if (keys.has(key)) {
      throw new BacktestValidationError(`Duplicate sweep parameter key: ${key}.`);
    }
    keys.add(key);
    if (parameter.values.length === 0) {
      throw new BacktestValidationError(`Sweep parameter ${key} must contain at least one value.`);
    }
    const values: number[] = [];
    for (const value of parameter.values) {
      if (!Number.isFinite(value)) {
        throw new BacktestValidationError(`Sweep parameter ${key} contains a non-finite value.`);
      }
      if (!values.includes(value)) values.push(value);
    }
    return { key, values };
  });

  let rows: Array<Record<string, number>> = [{}];
  for (const parameter of normalized) {
    const next: Array<Record<string, number>> = [];
    for (const row of rows) {
      for (const value of parameter.values) {
        next.push({ ...row, [parameter.key]: value });
      }
    }
    rows = next;
  }

  if (rows.length > maxCombinations) {
    throw new BacktestValidationError(
      `Parameter sweep would create ${rows.length} combinations; the browser safety cap is ${maxCombinations}.`,
    );
  }
  return rows.map((values, index) => ({ index, values }));
}

/** Comparator whose negative result means `left` is better than `right`. */
export function compareBacktestSweepResults(
  left: BacktestSweepRun,
  right: BacktestSweepRun,
  metric: BacktestSweepMetric,
): number {
  const direction = BACKTEST_SWEEP_METRICS[metric].direction;
  const normalize = (value: number): number => {
    if (Number.isNaN(value)) return direction === "max" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    return value;
  };
  const leftValue = normalize(left.score);
  const rightValue = normalize(right.score);
  if (leftValue !== rightValue) {
    const leftBetter =
      direction === "max" ? leftValue > rightValue : leftValue < rightValue;
    return leftBetter ? -1 : 1;
  }
  return left.combinationIndex - right.combinationIndex;
}

/**
 * Re-rank an already completed sweep for a different metric. This is a pure
 * deterministic re-ordering of cached results; it never re-simulates candles
 * or changes the original combination indexes.
 */
export function rerankBacktestSweepSummary(
  summary: BacktestSweepSummary,
  metric: BacktestSweepMetric,
): BacktestSweepSummary {
  if (!(metric in BACKTEST_SWEEP_METRICS)) {
    throw new BacktestValidationError(`Unknown sweep metric: ${metric}.`);
  }
  const results = summary.results
    .map((run) => scoreBacktestSweepRun(run, metric))
    .sort((left, right) => compareBacktestSweepResults(left, right, metric));
  return {
    ...summary,
    metric,
    results,
    best: results[0] ?? null,
  };
}

/**
 * Run a small deterministic browser-side parameter sweep in slices. The input
 * candle array and every factory invocation occur in combination-index order;
 * ordering ties are stable. Default yielding uses a zero timeout so the UI can
 * paint progress between slices, while tests may inject an immediate scheduler.
 */
export async function runBacktestParameterSweep({
  candles,
  parameters,
  createStrategy,
  backtestOptions = {},
  metric = "netProfit",
  maxCombinations = 100,
  sliceSize = 4,
  includeCombination,
  yieldControl = defaultYieldControl,
  onProgress,
  signal,
}: RunBacktestParameterSweepOptions): Promise<BacktestSweepSummary> {
  if (!(metric in BACKTEST_SWEEP_METRICS)) {
    throw new BacktestValidationError(`Unknown sweep metric: ${metric}.`);
  }
  if (!Number.isInteger(sliceSize) || sliceSize <= 0) {
    throw new BacktestValidationError("Sweep slice size must be a positive integer.");
  }
  if (signal?.aborted) throw new DOMException("Parameter sweep was aborted.", "AbortError");

  const candidates = createParameterSweepCombinations(parameters, maxCombinations);
  const combinations = includeCombination
    ? candidates.filter((combination) => includeCombination(combination.values))
    : candidates;
  if (combinations.length === 0) {
    throw new BacktestValidationError("Parameter sweep contains no valid combinations.");
  }
  const runs: BacktestSweepRun[] = [];

  for (const combination of combinations) {
    if (signal?.aborted) throw new DOMException("Parameter sweep was aborted.", "AbortError");
    const strategy = createStrategy(combination.values, combination.index);
    const result = runBacktest(candles, strategy, backtestOptions);
    const run: BacktestSweepRun = {
      combinationIndex: combination.index,
      parameters: { ...combination.values },
      result,
      score: metricValue(result.metrics, metric),
    };
    runs.push(run);
    onProgress?.({
      completed: runs.length,
      total: combinations.length,
      latest: run,
    });
    if (runs.length < combinations.length && runs.length % sliceSize === 0) {
      await yieldControl();
    }
  }

  const results = [...runs].sort((left, right) =>
    compareBacktestSweepResults(left, right, metric),
  );
  return {
    metric,
    totalCombinations: combinations.length,
    completedCombinations: runs.length,
    results,
    best: results[0] ?? null,
  };
}
