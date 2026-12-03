import type { BacktestMetrics, BacktestResult } from "@/features/backtesting/engine";

export const BACKTEST_COMPARISON_STORAGE_KEY = "tickharbor.backtesting.comparison.v1";

export const BACKTEST_COMPARISON_METRICS = [
  "netProfit",
  "totalReturnPct",
  "maxDrawdownPct",
  "winRate",
  "profitFactor",
  "sharpeRatio",
  "totalTrades",
] as const;

export type BacktestComparisonMetricKey = (typeof BACKTEST_COMPARISON_METRICS)[number];
export type BacktestComparisonMetrics = Pick<BacktestMetrics, BacktestComparisonMetricKey>;

/** Compact, browser-local metadata for comparing the visible report with one saved run. */
export interface BacktestRunSnapshot {
  readonly version: 1;
  readonly savedAt: number;
  readonly strategyName: string;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly dataContext?: string;
  readonly parameterSummary?: string;
  readonly metrics: BacktestComparisonMetrics;
}

export interface BacktestComparisonStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type StoredMetricValue = number | null | "Infinity" | "-Infinity" | "NaN";

function encodeMetricValue(value: number | null): StoredMetricValue {
  if (value == null) return null;
  if (Number.isNaN(value)) return "NaN";
  if (value === Number.POSITIVE_INFINITY) return "Infinity";
  if (value === Number.NEGATIVE_INFINITY) return "-Infinity";
  return value;
}

function decodeMetricValue(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value === "NaN") return Number.NaN;
  if (value === "Infinity") return Number.POSITIVE_INFINITY;
  if (value === "-Infinity") return Number.NEGATIVE_INFINITY;
  throw new Error("Invalid comparison metric value.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Invalid comparison snapshot number.");
  }
  return value;
}

export function createBacktestRunSnapshot(
  result: BacktestResult,
  options: { savedAt?: number; dataContext?: string; parameterSummary?: string } = {},
): BacktestRunSnapshot {
  const metrics = Object.fromEntries(
    BACKTEST_COMPARISON_METRICS.map((key) => [key, result.metrics[key]]),
  ) as BacktestComparisonMetrics;

  return {
    version: 1,
    savedAt: options.savedAt ?? Date.now(),
    strategyName: result.strategyName,
    startedAt: result.startedAt,
    endedAt: result.endedAt,
    initialCash: result.initialCash,
    finalEquity: result.finalEquity,
    ...(options.dataContext ? { dataContext: options.dataContext } : {}),
    ...(options.parameterSummary ? { parameterSummary: options.parameterSummary } : {}),
    metrics,
  };
}

/** Serialize with explicit non-finite metric sentinels; JSON alone would turn them into null. */
export function serializeBacktestRunSnapshot(snapshot: BacktestRunSnapshot): string {
  const metrics = Object.fromEntries(
    BACKTEST_COMPARISON_METRICS.map((key) => [key, encodeMetricValue(snapshot.metrics[key])]),
  );
  return JSON.stringify({ ...snapshot, metrics });
}

export function parseBacktestRunSnapshot(text: string): BacktestRunSnapshot | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed.version !== 1) return null;
    if (typeof parsed.strategyName !== "string" || parsed.strategyName.trim() === "") return null;
    if (parsed.dataContext != null && typeof parsed.dataContext !== "string") return null;
    if (parsed.parameterSummary != null && typeof parsed.parameterSummary !== "string") return null;
    if (!isRecord(parsed.metrics)) return null;
    const storedMetrics = parsed.metrics;

    const metrics = Object.fromEntries(
      BACKTEST_COMPARISON_METRICS.map((key) => {
        if (!(key in storedMetrics)) throw new Error("Missing comparison metric.");
        return [key, decodeMetricValue(storedMetrics[key])];
      }),
    ) as BacktestComparisonMetrics;

    return {
      version: 1,
      savedAt: finiteNumber(parsed.savedAt),
      strategyName: parsed.strategyName,
      startedAt: finiteNumber(parsed.startedAt),
      endedAt: finiteNumber(parsed.endedAt),
      initialCash: finiteNumber(parsed.initialCash),
      finalEquity: finiteNumber(parsed.finalEquity),
      ...(typeof parsed.dataContext === "string" ? { dataContext: parsed.dataContext } : {}),
      ...(typeof parsed.parameterSummary === "string"
        ? { parameterSummary: parsed.parameterSummary }
        : {}),
      metrics,
    };
  } catch {
    return null;
  }
}

export function readBacktestComparisonSnapshot(
  storage: BacktestComparisonStorage | null | undefined,
): BacktestRunSnapshot | null {
  if (!storage) return null;
  try {
    const text = storage.getItem(BACKTEST_COMPARISON_STORAGE_KEY);
    return text ? parseBacktestRunSnapshot(text) : null;
  } catch {
    return null;
  }
}

export function writeBacktestComparisonSnapshot(
  snapshot: BacktestRunSnapshot,
  storage: BacktestComparisonStorage | null | undefined,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(BACKTEST_COMPARISON_STORAGE_KEY, serializeBacktestRunSnapshot(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearBacktestComparisonSnapshot(
  storage: BacktestComparisonStorage | null | undefined,
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(BACKTEST_COMPARISON_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Numeric delta for display. Infinities only compare equal to themselves;
 * otherwise a non-finite delta would be misleading and is suppressed.
 */
export function compareComparisonMetricValues(
  current: number | null,
  baseline: number | null,
): number | null {
  if (current == null || baseline == null) return null;
  if (Number.isNaN(current) || Number.isNaN(baseline)) return null;
  if (!Number.isFinite(current) || !Number.isFinite(baseline)) {
    return current === baseline ? 0 : null;
  }
  return current - baseline;
}
