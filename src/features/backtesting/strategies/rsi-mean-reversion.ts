import { rsi } from "@/features/backtesting/engine/indicators";
import type { BacktestStrategy, OhlcvCandle } from "@/features/backtesting/engine/types";

export interface RsiMeanReversionOptions {
  readonly period?: number;
  readonly oversold?: number;
  readonly overbought?: number;
  /** Longs exit at this RSI level; shorts exit at 100 - exitLevel. */
  readonly exitLevel?: number;
  readonly allowShort?: boolean;
  readonly sizeFraction?: number;
}

/**
 * RSI mean-reversion example: enter long when RSI rises back above oversold,
 * enter short when it falls back below overbought, and exit near the midline.
 */
export function createRsiMeanReversionStrategy(
  options: RsiMeanReversionOptions = {},
): BacktestStrategy {
  const period = options.period ?? 14;
  const oversold = options.oversold ?? 30;
  const overbought = options.overbought ?? 70;
  const exitLevel = options.exitLevel ?? 50;
  const allowShort = options.allowShort ?? true;
  const sizeFraction = options.sizeFraction;

  if (!Number.isInteger(period) || period <= 1) {
    throw new Error("RSI period must be an integer greater than 1.");
  }
  if (!(oversold > 0 && oversold < exitLevel && exitLevel < overbought && overbought < 100)) {
    throw new Error("RSI thresholds must satisfy 0 < oversold < exitLevel < overbought < 100.");
  }

  let values: Array<number | null> | null = null;
  let indicatorSource: readonly OhlcvCandle[] | null = null;
  const sizing = sizeFraction != null ? { sizeFraction } : {};

  return {
    name: `RSI ${period} mean reversion`,
    warmup: period + 1,
    decide({ index, candles, position }) {
      if (!values || indicatorSource !== candles) {
        values = rsi(candles.map((candle) => candle.close), period);
        indicatorSource = candles;
      }
      if (index === 0) return { target: "hold" };
      const previous = values[index - 1];
      const current = values[index];
      if (previous == null || current == null) return { target: "hold" };

      const longEntry = previous <= oversold && current > oversold;
      const shortEntry = previous >= overbought && current < overbought;

      if (longEntry) {
        return { target: "long", reason: `RSI recovered above ${oversold}`, ...sizing };
      }
      if (shortEntry && allowShort) {
        return { target: "short", reason: `RSI rejected below ${overbought}`, ...sizing };
      }
      if (position?.side === "long" && current >= exitLevel) {
        return { target: "flat", reason: `RSI reached ${exitLevel}` };
      }
      if (position?.side === "short" && current <= 100 - exitLevel) {
        return { target: "flat", reason: `RSI reached ${100 - exitLevel}` };
      }
      if (shortEntry && !allowShort) {
        return { target: "flat", reason: `RSI rejected below ${overbought}` };
      }
      return { target: "hold" };
    },
  };
}
