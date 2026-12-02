import {
  createEmaCrossoverStrategy,
  createRsiMeanReversionStrategy,
  createSmaCrossoverStrategy,
} from "../strategies";
import type { BacktestStrategy } from "../engine/types";

export type BacktestStrategyId = "sma-cross" | "ema-cross" | "rsi-mean-reversion";

export const STRATEGY_OPTIONS: Array<{ id: BacktestStrategyId; label: string }> = [
  { id: "sma-cross", label: "SMA crossover" },
  { id: "ema-cross", label: "EMA crossover" },
  { id: "rsi-mean-reversion", label: "RSI mean reversion" },
];

export interface StrategyParameterDefinition {
  readonly key: string;
  readonly label: string;
  readonly defaultText: string;
  readonly integer?: boolean;
  readonly min?: number;
  readonly max?: number;
}

export const STRATEGY_PARAMETER_DEFINITIONS: Record<
  BacktestStrategyId,
  readonly StrategyParameterDefinition[]
> = {
  "sma-cross": [
    { key: "fastPeriod", label: "Fast SMA", defaultText: "10", integer: true, min: 1, max: 500 },
    { key: "slowPeriod", label: "Slow SMA", defaultText: "30", integer: true, min: 2, max: 1000 },
  ],
  "ema-cross": [
    { key: "fastPeriod", label: "Fast EMA", defaultText: "12", integer: true, min: 1, max: 500 },
    { key: "slowPeriod", label: "Slow EMA", defaultText: "26", integer: true, min: 2, max: 1000 },
  ],
  "rsi-mean-reversion": [
    { key: "period", label: "RSI period", defaultText: "14", integer: true, min: 2, max: 200 },
    { key: "oversold", label: "Oversold", defaultText: "30", min: 1, max: 49.5 },
    { key: "exitLevel", label: "Exit level", defaultText: "50", min: 2, max: 98 },
    { key: "overbought", label: "Overbought", defaultText: "70", min: 50.5, max: 99 },
  ],
};

export type ParameterTextState = Record<BacktestStrategyId, Record<string, string>>;

export function createDefaultParameterTextState(): ParameterTextState {
  return {
    "sma-cross": Object.fromEntries(
      STRATEGY_PARAMETER_DEFINITIONS["sma-cross"].map((parameter) => [parameter.key, parameter.defaultText]),
    ),
    "ema-cross": Object.fromEntries(
      STRATEGY_PARAMETER_DEFINITIONS["ema-cross"].map((parameter) => [parameter.key, parameter.defaultText]),
    ),
    "rsi-mean-reversion": Object.fromEntries(
      STRATEGY_PARAMETER_DEFINITIONS["rsi-mean-reversion"].map((parameter) => [parameter.key, parameter.defaultText]),
    ),
  };
}

export function parsePositiveField(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive finite number.`);
  }
  return parsed;
}

export function parseNonNegativeField(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative finite number.`);
  }
  return parsed;
}

/** Parse comma/whitespace-separated numeric values while preserving user order. */
export function parseParameterValues(
  text: string,
  definition: StrategyParameterDefinition,
): number[] {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`${definition.label} requires at least one numeric value.`);
  }
  if (parts.length > 12) {
    throw new Error(`${definition.label} accepts at most 12 sweep values to keep browser batches small.`);
  }
  return parts.map((part) => {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      throw new Error(`${definition.label} contains a non-numeric value: ${part}.`);
    }
    if (definition.integer && !Number.isInteger(value)) {
      throw new Error(`${definition.label} must use integer values.`);
    }
    if (definition.min != null && value < definition.min) {
      throw new Error(`${definition.label} values must be at least ${definition.min}.`);
    }
    if (definition.max != null && value > definition.max) {
      throw new Error(`${definition.label} values must be at most ${definition.max}.`);
    }
    return value;
  });
}

function requiredParameter(values: Readonly<Record<string, number>>, key: string): number {
  const value = values[key];
  if (!Number.isFinite(value)) throw new Error(`Missing strategy parameter ${key}.`);
  return value;
}

export function createStrategyFromParameters(
  strategyId: BacktestStrategyId,
  values: Readonly<Record<string, number>>,
  allowShort: boolean,
): BacktestStrategy {
  if (strategyId === "rsi-mean-reversion") {
    return createRsiMeanReversionStrategy({
      period: requiredParameter(values, "period"),
      oversold: requiredParameter(values, "oversold"),
      exitLevel: requiredParameter(values, "exitLevel"),
      overbought: requiredParameter(values, "overbought"),
      allowShort,
    });
  }

  const options = {
    fastPeriod: requiredParameter(values, "fastPeriod"),
    slowPeriod: requiredParameter(values, "slowPeriod"),
    allowShort,
  };
  return strategyId === "ema-cross"
    ? createEmaCrossoverStrategy(options)
    : createSmaCrossoverStrategy(options);
}


export function isValidStrategyParameterSet(
  strategyId: BacktestStrategyId,
  values: Readonly<Record<string, number>>,
): boolean {
  try {
    createStrategyFromParameters(strategyId, values, true);
    return true;
  } catch {
    return false;
  }
}

export function formatParameterSet(values: Readonly<Record<string, number>>): string {
  return Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join(", ");
}
