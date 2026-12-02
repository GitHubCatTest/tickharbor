import type { KLineData } from "klinecharts";
import TA from "../utils/TA";

export type NullableSeries = (number | null)[];

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

export function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}


export function assertSameLength(label: string, ...series: readonly unknown[][]): void {
  if (series.length < 2) return;
  const expected = series[0].length;
  if (series.some((values) => values.length !== expected)) {
    throw new RangeError(`${label} input series must have equal lengths`);
  }
}

export function nullResult(
  length: number,
  keys: readonly string[],
): Record<string, number | null>[] {
  return Array.from({ length }, () =>
    Object.fromEntries(keys.map((key) => [key, null])),
  );
}

export function closes(dataList: KLineData[]): number[] {
  return dataList.map((data) => data.close);
}

export function highs(dataList: KLineData[]): number[] {
  return dataList.map((data) => data.high);
}

export function lows(dataList: KLineData[]): number[] {
  return dataList.map((data) => data.low);
}

/**
 * Volume is optional in klinecharts. Treat an absent value as zero (the same
 * convention as the existing VWAP implementation), but treat negative or
 * non-finite values as invalid rather than silently inventing volume.
 */
export function volumes(dataList: KLineData[]): number[] {
  return dataList.map((data) => {
    const volume = data.volume ?? 0;
    return Number.isFinite(volume) && volume >= 0 ? volume : NaN;
  });
}

export function toNaN(data: NullableSeries): number[] {
  return data.map((value) => value ?? NaN);
}

export function smaNullable(data: NullableSeries, period: number): NullableSeries {
  return TA.sma(toNaN(data), period);
}

export function emaNullable(data: NullableSeries, period: number): NullableSeries {
  return TA.ema(toNaN(data), period);
}

export function rmaNullable(data: NullableSeries, period: number): NullableSeries {
  return TA.rma(toNaN(data), period);
}

/**
 * Rolling sum with null warm-up. A non-finite input contaminates exactly the
 * windows containing it instead of poisoning the remainder of the series.
 */
export function rollingSum(data: number[], period: number): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period)) return result;

  const queue: number[] = [];
  let sum = 0;
  let invalidCount = 0;
  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    queue.push(value);
    if (Number.isFinite(value)) sum += value;
    else invalidCount += 1;

    if (queue.length > period) {
      const leaving = queue.shift() as number;
      if (Number.isFinite(leaving)) sum -= leaving;
      else invalidCount -= 1;
    }

    if (queue.length === period && invalidCount === 0) {
      result[i] = sum;
    }
  }
  return result;
}

/**
 * Rolling min/max in O(n). Non-finite inputs cannot become extrema and also
 * invalidate every window in which they occur.
 */
export function rollingExtremes(
  data: number[],
  period: number,
): { min: NullableSeries; max: NullableSeries } {
  const min: NullableSeries = new Array(data.length).fill(null);
  const max: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period)) return { min, max };

  const minDeque: number[] = [];
  const maxDeque: number[] = [];
  let minHead = 0;
  let maxHead = 0;
  let invalidCount = 0;

  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    if (!Number.isFinite(value)) invalidCount += 1;

    const minComparable = Number.isFinite(value) ? value : Infinity;
    const maxComparable = Number.isFinite(value) ? value : -Infinity;

    while (
      minDeque.length > minHead &&
      (Number.isFinite(data[minDeque[minDeque.length - 1]!])
        ? data[minDeque[minDeque.length - 1]!]
        : Infinity) >= minComparable
    ) {
      minDeque.pop();
    }
    minDeque.push(i);

    while (
      maxDeque.length > maxHead &&
      (Number.isFinite(data[maxDeque[maxDeque.length - 1]!])
        ? data[maxDeque[maxDeque.length - 1]!]
        : -Infinity) <= maxComparable
    ) {
      maxDeque.pop();
    }
    maxDeque.push(i);

    const outgoing = i - period;
    if (outgoing >= 0) {
      if (!Number.isFinite(data[outgoing])) invalidCount -= 1;
      while (minDeque.length > minHead && minDeque[minHead]! <= outgoing) minHead += 1;
      while (maxDeque.length > maxHead && maxDeque[maxHead]! <= outgoing) maxHead += 1;
    }

    if (i >= period - 1 && invalidCount === 0) {
      min[i] = data[minDeque[minHead]!];
      max[i] = data[maxDeque[maxHead]!];
    }
  }

  return { min, max };
}

export interface LinearRegressionWindow {
  slope: number;
  intercept: number;
  /** Value of the fitted line at the newest bar in the window. */
  middle: number;
  /** Population standard deviation of residuals around the fitted line. */
  deviation: number;
}

/**
 * Ordinary least-squares fit over every trailing window, with x coordinates
 * 0..period-1 ordered oldest-to-newest. This is the standard rolling
 * end-point moving average / regression-channel construction; see
 * https://help.cqg.com/cqgic/26/Documents/movinglinearregressionmlr.htm
 */
export function rollingLinearRegression(
  data: number[],
  period: number,
): (LinearRegressionWindow | null)[] {
  const result: (LinearRegressionWindow | null)[] = new Array(data.length).fill(null);
  if (!Number.isInteger(period) || period < 2) return result;

  const xMean = (period - 1) / 2;
  let xVarianceSum = 0;
  for (let x = 0; x < period; x++) {
    const dx = x - xMean;
    xVarianceSum += dx * dx;
  }

  for (let i = period - 1; i < data.length; i++) {
    const start = i - period + 1;
    let valid = true;
    let ySum = 0;
    for (let x = 0; x < period; x++) {
      const y = data[start + x];
      if (!Number.isFinite(y)) {
        valid = false;
        break;
      }
      ySum += y;
    }
    if (!valid) continue;

    const yMean = ySum / period;
    let covarianceSum = 0;
    for (let x = 0; x < period; x++) {
      covarianceSum += (x - xMean) * (data[start + x] - yMean);
    }
    const slope = covarianceSum / xVarianceSum;
    const intercept = yMean - slope * xMean;

    let residualSumSquares = 0;
    for (let x = 0; x < period; x++) {
      const residual = data[start + x] - (intercept + slope * x);
      residualSumSquares += residual * residual;
    }

    result[i] = {
      slope,
      intercept,
      middle: intercept + slope * (period - 1),
      deviation: Math.sqrt(residualSumSquares / period),
    };
  }
  return result;
}

/** Chaikin money-flow multiplier, with the undefined flat-bar case set to 0. */
export function moneyFlowMultiplier(high: number, low: number, close: number): number {
  const range = high - low;
  if (!Number.isFinite(range) || range === 0) return 0;
  return ((close - low) - (high - close)) / range;
}

export interface PercentageOscillatorResult {
  oscillator: NullableSeries;
  signal: NullableSeries;
  histogram: NullableSeries;
}

/**
 * Percentage oscillator composition used by PPO and PVO:
 * oscillator = 100 * (fast EMA - slow EMA) / slow EMA,
 * signal = EMA(oscillator), histogram = oscillator - signal.
 * Sources: https://www.tradingview.com/support/solutions/43000502346-percentage-price-oscillator-ppo/
 * and https://www.tradingview.com/support/solutions/43000591350-percentage-volume-oscillator-pvo/
 */
export function percentageOscillator(
  data: number[],
  fastPeriod: number,
  slowPeriod: number,
  signalPeriod: number,
): PercentageOscillatorResult {
  const oscillator: NullableSeries = new Array(data.length).fill(null);
  const signal: NullableSeries = new Array(data.length).fill(null);
  const histogram: NullableSeries = new Array(data.length).fill(null);
  if (
    !isPositiveInteger(fastPeriod) ||
    !isPositiveInteger(slowPeriod) ||
    !isPositiveInteger(signalPeriod) ||
    fastPeriod >= slowPeriod
  ) {
    return { oscillator, signal, histogram };
  }

  const fast = TA.ema(data, fastPeriod);
  const slow = TA.ema(data, slowPeriod);
  for (let i = 0; i < data.length; i++) {
    const fastValue = fast[i];
    const slowValue = slow[i];
    if (fastValue !== null && slowValue !== null && slowValue !== 0) {
      oscillator[i] = ((fastValue - slowValue) / slowValue) * 100;
    }
  }

  const signalValues = emaNullable(oscillator, signalPeriod);
  for (let i = 0; i < data.length; i++) {
    signal[i] = signalValues[i];
    if (oscillator[i] !== null && signalValues[i] !== null) {
      histogram[i] = oscillator[i]! - signalValues[i]!;
    }
  }
  return { oscillator, signal, histogram };
}
