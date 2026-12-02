import { crossover, ema, sma } from "@/features/backtesting/engine/indicators";
import type {
  BacktestStrategy,
  BacktestStrategyDecision,
  OhlcvCandle,
} from "@/features/backtesting/engine/types";

export interface MovingAverageCrossoverOptions {
  readonly fastPeriod: number;
  readonly slowPeriod: number;
  readonly type?: "sma" | "ema";
  readonly allowShort?: boolean;
  readonly sizeFraction?: number;
}

function validatePeriods(options: MovingAverageCrossoverOptions): void {
  if (!Number.isInteger(options.fastPeriod) || options.fastPeriod <= 0) {
    throw new Error("Fast moving-average period must be a positive integer.");
  }
  if (!Number.isInteger(options.slowPeriod) || options.slowPeriod <= 0) {
    throw new Error("Slow moving-average period must be a positive integer.");
  }
  if (options.fastPeriod >= options.slowPeriod) {
    throw new Error("Fast moving-average period must be smaller than the slow period.");
  }
}

/** SMA/EMA crossover strategy. Cross up targets long; cross down exits or reverses short. */
export function createMovingAverageCrossoverStrategy(
  options: MovingAverageCrossoverOptions,
): BacktestStrategy {
  validatePeriods(options);
  const type = options.type ?? "sma";
  const allowShort = options.allowShort ?? true;
  const sizeFraction = options.sizeFraction;
  let fastValues: Array<number | null> | null = null;
  let slowValues: Array<number | null> | null = null;
  let indicatorSource: readonly OhlcvCandle[] | null = null;

  return {
    name: `${type.toUpperCase()} ${options.fastPeriod}/${options.slowPeriod} crossover`,
    warmup: options.slowPeriod,
    decide({ index, candles }) {
      if (!fastValues || !slowValues || indicatorSource !== candles) {
        const closes = candles.map((candle) => candle.close);
        const calculator = type === "ema" ? ema : sma;
        fastValues = calculator(closes, options.fastPeriod);
        slowValues = calculator(closes, options.slowPeriod);
        indicatorSource = candles;
      }

      const cross = crossover(fastValues, slowValues, index);
      const sizing = sizeFraction != null ? { sizeFraction } : {};
      if (cross === "up") {
        return {
          target: "long",
          reason: `${type.toUpperCase()} bullish crossover`,
          ...sizing,
        } satisfies BacktestStrategyDecision;
      }
      if (cross === "down") {
        return allowShort
          ? {
              target: "short",
              reason: `${type.toUpperCase()} bearish crossover`,
              ...sizing,
            }
          : {
              target: "flat",
              reason: `${type.toUpperCase()} bearish crossover`,
            };
      }
      return { target: "hold" };
    },
  };
}

export function createSmaCrossoverStrategy(options: {
  readonly fastPeriod: number;
  readonly slowPeriod: number;
  readonly allowShort?: boolean;
  readonly sizeFraction?: number;
}): BacktestStrategy {
  return createMovingAverageCrossoverStrategy({ ...options, type: "sma" });
}

export function createEmaCrossoverStrategy(options: {
  readonly fastPeriod: number;
  readonly slowPeriod: number;
  readonly allowShort?: boolean;
  readonly sizeFraction?: number;
}): BacktestStrategy {
  return createMovingAverageCrossoverStrategy({ ...options, type: "ema" });
}
