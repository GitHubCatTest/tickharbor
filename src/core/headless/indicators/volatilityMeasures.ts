import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  assertSameLength,
  closes,
  emaNullable,
  highs,
  isPositiveFiniteNumber,
  isPositiveInteger,
  lows,
  nullResult,
  rollingSum,
  toNaN,
  type NullableSeries,
} from "./indicatorUtils";

function invalidResult(
  dataList: KLineData[],
  keys: readonly string[],
): Record<string, number | null>[] {
  return nullResult(dataList.length, keys);
}

/**
 * Close-to-close historical (realized) volatility in annualized percent:
 * sample standard deviation of the trailing `period` log returns multiplied
 * by sqrt(`periodsPerYear`) and by 100. Thus 50 means 50% annualized, not a
 * 0.50 decimal ratio. The default 365 periods-per-year is deliberate crypto
 * semantics for daily bars because crypto trades every day, rather than the
 * equity-market 252 convention; the parameter is exposed because the correct
 * bar count changes with the chart timeframe. Log returns are defined only
 * for positive finite closes. Flat positive prices yield 0, while windows
 * containing a non-positive/non-finite close are null. With contiguous valid
 * input the first output is at zero-based index `period` (period returns).
 * References:
 * https://screamer.readthedocs.io/en/stable/guide/volatility/close-to-close.html
 * https://docs.koinju.io/sql-cookbook/historical-volatility
 */
export function calculateHistoricalVolatility(
  data: number[],
  period: number,
  periodsPerYear: number,
): NullableSeries {
  const length = data.length;
  const result: NullableSeries = new Array(length).fill(null);
  if (!Number.isInteger(period) || period < 2 || !isPositiveFiniteNumber(periodsPerYear)) {
    return result;
  }

  const logReturns: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    const current = data[i];
    const previous = data[i - 1];
    if (Number.isFinite(current) && Number.isFinite(previous) && current > 0 && previous > 0) {
      logReturns[i] = Math.log(current / previous);
    }
  }

  for (let i = period; i < length; i++) {
    const start = i - period + 1;
    let valid = true;
    let sum = 0;
    for (let j = start; j <= i; j++) {
      if (!Number.isFinite(logReturns[j])) {
        valid = false;
        break;
      }
      sum += logReturns[j];
    }
    if (!valid) continue;

    const mean = sum / period;
    let squaredDeviations = 0;
    for (let j = start; j <= i; j++) {
      const deviation = logReturns[j] - mean;
      squaredDeviations += deviation * deviation;
    }
    const sampleStdDev = Math.sqrt(squaredDeviations / (period - 1));
    const value = sampleStdDev * Math.sqrt(periodsPerYear) * 100;
    result[i] = Number.isFinite(value) ? value : null;
  }
  return result;
}

export const historicalVolatility: IndicatorTemplate = {
  name: "HistoricalVolatility",
  shortName: "HV",
  precision: 2,
  calcParams: [20, 365],
  figures: [{ key: "hv", title: "HV: ", type: "line", styles: () => ({ color: "#7E57C2" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, periodsPerYear] = indicator.calcParams as number[];
    if (!Number.isInteger(period) || period < 2 || !isPositiveFiniteNumber(periodsPerYear)) {
      return invalidResult(dataList, ["hv"]);
    }
    const values = calculateHistoricalVolatility(closes(dataList), period, periodsPerYear);
    return values.map((value) => ({ hv: value }));
  },
};

/**
 * Vortex Indicator. Bar-to-bar movement starts at index 1:
 * +VM = |high - prior low|, -VM = |low - prior high|, and each is divided by
 * the same rolling sum of true range. A full window therefore first appears
 * at zero-based index `period`. Zero total true range (a perfectly flat
 * window) has no
 * meaningful normalization and returns null. Reference:
 * https://www.tradingview.com/support/solutions/43000591352-vortex-indicator/
 */
export function calculateVortexIndicator(
  high: number[],
  low: number[],
  close: number[],
  period: number,
): { plusVi: NullableSeries; minusVi: NullableSeries } {
  assertSameLength("Vortex Indicator", high, low, close);
  const length = close.length;
  const plusVi: NullableSeries = new Array(length).fill(null);
  const minusVi: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period)) return { plusVi, minusVi };

  const trueRange: number[] = new Array(length).fill(NaN);
  const plusMovement: number[] = new Array(length).fill(NaN);
  const minusMovement: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    if (
      !Number.isFinite(high[i]) ||
      !Number.isFinite(low[i]) ||
      !Number.isFinite(close[i]) ||
      !Number.isFinite(high[i - 1]) ||
      !Number.isFinite(low[i - 1]) ||
      !Number.isFinite(close[i - 1])
    ) {
      continue;
    }
    trueRange[i] = Math.max(
      high[i] - low[i],
      Math.abs(high[i] - close[i - 1]),
      Math.abs(low[i] - close[i - 1]),
    );
    plusMovement[i] = Math.abs(high[i] - low[i - 1]);
    minusMovement[i] = Math.abs(low[i] - high[i - 1]);
  }

  const trSum = rollingSum(trueRange, period);
  const plusSum = rollingSum(plusMovement, period);
  const minusSum = rollingSum(minusMovement, period);
  for (let i = 0; i < length; i++) {
    if (
      trSum[i] !== null &&
      plusSum[i] !== null &&
      minusSum[i] !== null &&
      trSum[i] !== 0
    ) {
      const plusValue = plusSum[i]! / trSum[i]!;
      const minusValue = minusSum[i]! / trSum[i]!;
      plusVi[i] = Number.isFinite(plusValue) ? plusValue : null;
      minusVi[i] = Number.isFinite(minusValue) ? minusValue : null;
    }
  }
  return { plusVi, minusVi };
}

export const vortexIndicator: IndicatorTemplate = {
  name: "VortexIndicator",
  shortName: "Vortex",
  precision: 4,
  calcParams: [14],
  figures: [
    { key: "plusVi", title: "+VI: ", type: "line", styles: () => ({ color: "#26A69A" }) },
    { key: "minusVi", title: "-VI: ", type: "line", styles: () => ({ color: "#EF5350" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return invalidResult(dataList, ["plusVi", "minusVi"]);
    const values = calculateVortexIndicator(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      period,
    );
    return dataList.map((_, index) => ({
      plusVi: values.plusVi[index],
      minusVi: values.minusVi[index],
    }));
  },
};

/**
 * Donald Dorsey's Mass Index: sum the ratio
 * EMA(high-low, emaPeriod) / EMA(EMA(high-low, emaPeriod), emaPeriod)
 * over `sumPeriod` bars. It uses the plain high-low range, not true range.
 * EMAs use the terminal's deterministic SMA seeding. A zero double-EMA
 * denominator (for example a perfectly flat high-low series) makes that
 * ratio undefined and the containing sums null rather than NaN. With valid
 * contiguous input the first sum is at zero-based index
 * 2*emaPeriod+sumPeriod-3.
 * Reference:
 * https://school.stockcharts.com/doku.php?id=technical_indicators:mass_index
 */
export function calculateMassIndex(
  high: number[],
  low: number[],
  emaPeriod: number,
  sumPeriod: number,
): NullableSeries {
  assertSameLength("Mass Index", high, low);
  const length = high.length;
  const result: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(emaPeriod) || !isPositiveInteger(sumPeriod)) return result;

  const ranges: number[] = high.map((value, index) =>
    Number.isFinite(value) && Number.isFinite(low[index]) ? value - low[index] : NaN,
  );
  const single = TA.ema(ranges, emaPeriod);
  const double = emaNullable(single, emaPeriod);
  const ratios: NullableSeries = new Array(length).fill(null);
  for (let i = 0; i < length; i++) {
    if (single[i] !== null && double[i] !== null && double[i] !== 0) {
      const value = single[i]! / double[i]!;
      ratios[i] = Number.isFinite(value) ? value : null;
    }
  }
  return rollingSum(toNaN(ratios), sumPeriod);
}

export const massIndex: IndicatorTemplate = {
  name: "MassIndex",
  shortName: "Mass Index",
  precision: 2,
  calcParams: [9, 25],
  figures: [{ key: "mass", title: "Mass: ", type: "line", styles: () => ({ color: "#FDD835" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [emaPeriod, sumPeriod] = indicator.calcParams as number[];
    if (!isPositiveInteger(emaPeriod) || !isPositiveInteger(sumPeriod)) {
      return invalidResult(dataList, ["mass"]);
    }
    const values = calculateMassIndex(highs(dataList), lows(dataList), emaPeriod, sumPeriod);
    return values.map((value) => ({ mass: value }));
  },
};
