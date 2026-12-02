import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  assertSameLength,
  closes,
  emaNullable,
  isPositiveFiniteNumber,
  isPositiveInteger,
  rollingSum,
  volumes,
  type NullableSeries,
} from "./indicatorUtils";

const BLUE = "#2962FF";
const ORANGE = "#FF6D00";
const TEAL = "#26A69A";
const PURPLE = "#7E57C2";
const RED = "#EF5350";
const YELLOW = "#FDD835";
const CYAN = "#00BCD4";

function lineTemplate(
  name: string,
  shortName: string,
  key: string,
  title: string,
  color: string,
  calcParams: number[],
  calculate: (dataList: KLineData[], indicator: Indicator) => NullableSeries,
): IndicatorTemplate {
  return {
    name,
    shortName,
    series: "price",
    calcParams,
    figures: [
      {
        key,
        title,
        type: "line",
        styles: () => ({ color }),
      },
    ],
    calc: (dataList, indicator) => {
      const values = calculate(dataList, indicator);
      return values.map((value) => ({ [key]: value }));
    },
  };
}

/** VWMA = sum(close * volume, period) / sum(volume, period). */
export function calculateVwma(
  close: number[],
  volume: number[],
  period: number,
): NullableSeries {
  assertSameLength("VWMA", close, volume);
  const result: NullableSeries = new Array(close.length).fill(null);
  if (!isPositiveInteger(period)) return result;
  const priceVolume = close.map((price, index) => price * volume[index]);
  const numerator = rollingSum(priceVolume, period);
  const denominator = rollingSum(volume, period);
  for (let i = 0; i < close.length; i++) {
    if (numerator[i] !== null && denominator[i] !== null && denominator[i] !== 0) {
      result[i] = numerator[i]! / denominator[i]!;
    }
  }
  return result;
}

/**
 * DEMA = 2*EMA(x,n) - EMA(EMA(x,n),n).
 * Reference: https://ta-lib.org/functions/dema.html
 */
export function calculateDema(data: number[], period: number): NullableSeries {
  if (!isPositiveInteger(period)) return new Array(data.length).fill(null);
  const ema1 = emaNullable(data, period);
  const ema2 = emaNullable(ema1, period);
  return data.map((_, index) =>
    ema1[index] !== null && ema2[index] !== null
      ? 2 * ema1[index]! - ema2[index]!
      : null,
  );
}

/**
 * TEMA = 3*EMA1 - 3*EMA2 + EMA3, where each EMA is applied to the previous
 * EMA series. Reference: https://ta-lib.org/functions/tema.html
 */
export function calculateTema(data: number[], period: number): NullableSeries {
  if (!isPositiveInteger(period)) return new Array(data.length).fill(null);
  const ema1 = emaNullable(data, period);
  const ema2 = emaNullable(ema1, period);
  const ema3 = emaNullable(ema2, period);
  return data.map((_, index) =>
    ema1[index] !== null && ema2[index] !== null && ema3[index] !== null
      ? 3 * ema1[index]! - 3 * ema2[index]! + ema3[index]!
      : null,
  );
}

/**
 * Kaufman Adaptive Moving Average. The efficiency ratio is the absolute net
 * change over `erPeriod` bars divided by the sum of absolute one-bar changes;
 * the squared smoothing constant interpolates between fast and slow EMA
 * constants. Reference:
 * https://www.tradingview.com/support/solutions/43000773012-kaufman-s-adaptive-moving-average-kama/
 */
export function calculateKama(
  data: number[],
  erPeriod: number,
  fastPeriod: number,
  slowPeriod: number,
): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (
    !isPositiveInteger(erPeriod) ||
    !isPositiveInteger(fastPeriod) ||
    !isPositiveInteger(slowPeriod) ||
    fastPeriod >= slowPeriod
  ) {
    return result;
  }

  const changes = data.map((value, index) => {
    if (index === 0) return NaN;
    return Math.abs(value - data[index - 1]);
  });
  const volatility = rollingSum(changes, erPeriod);
  const fastSc = 2 / (fastPeriod + 1);
  const slowSc = 2 / (slowPeriod + 1);
  let previous: number | null = null;

  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) {
      previous = null;
      continue;
    }
    if (i < erPeriod || volatility[i] === null || !Number.isFinite(data[i - erPeriod])) {
      continue;
    }

    const direction = Math.abs(data[i] - data[i - erPeriod]);
    const er = volatility[i] === 0 ? 0 : direction / volatility[i]!;
    const smoothingConstant = (er * (fastSc - slowSc) + slowSc) ** 2;
    if (previous === null) {
      // Match the public Pine-style recursion nz(KAMA[1], price): the first
      // calculable value is the price itself rather than a one-bar stale seed.
      previous = data[i];
      result[i] = previous;
      continue;
    }
    previous = previous + smoothingConstant * (data[i] - previous);
    result[i] = previous;
  }
  return result;
}

/**
 * Arnaud Legoux Moving Average. Gaussian weights are
 * exp(-((j-m)^2)/(2*s^2)), m=floor(offset*(period-1)), s=period/sigma,
 * normalized over the window. Reference: https://ta-lib.org/functions/alma.html
 */
export function calculateAlma(
  data: number[],
  period: number,
  sigma: number,
  offset: number,
): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (
    !isPositiveInteger(period) ||
    !isPositiveFiniteNumber(sigma) ||
    typeof offset !== "number" ||
    !Number.isFinite(offset) ||
    offset < 0 ||
    offset > 1
  ) {
    return result;
  }

  const m = Math.floor(offset * (period - 1));
  const s = period / sigma;
  const weights: number[] = [];
  let weightSum = 0;
  for (let j = 0; j < period; j++) {
    const weight = Math.exp(-((j - m) ** 2) / (2 * s * s));
    weights.push(weight);
    weightSum += weight;
  }

  for (let i = period - 1; i < data.length; i++) {
    const start = i - period + 1;
    let valid = true;
    let weighted = 0;
    for (let j = 0; j < period; j++) {
      const value = data[start + j];
      if (!Number.isFinite(value)) {
        valid = false;
        break;
      }
      weighted += value * weights[j];
    }
    if (valid) result[i] = weighted / weightSum;
  }
  return result;
}

/**
 * ZLEMA applies an EMA to the de-lagged series 2*price - price[lag],
 * lag=floor((period-1)/2). Reference: https://ta-lib.org/functions/zlema.html
 */
export function calculateZlema(data: number[], period: number): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period)) return result;
  const lag = Math.floor((period - 1) / 2);
  const deLagged: NullableSeries = data.map((value, index) =>
    index >= lag && Number.isFinite(value) && Number.isFinite(data[index - lag])
      ? 2 * value - data[index - lag]
      : null,
  );
  return emaNullable(deLagged, period);
}

/**
 * McGinley Dynamic: MD = previous + (price - previous) /
 * (period * (price / previous)^4). The recursion is seeded from the first
 * finite price but hidden during the initial period-1 warm-up bars.
 * Reference: https://ta-lib.org/functions/mcgd.html
 */
export function calculateMcGinley(data: number[], period: number): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period)) return result;

  let previous: number | null = null;
  for (let i = 0; i < data.length; i++) {
    const price = data[i];
    if (!Number.isFinite(price)) {
      previous = null;
      continue;
    }
    if (previous === null) {
      previous = price;
    } else if (previous !== 0) {
      const denominator: number = period * (price / previous) ** 4;
      if (Number.isFinite(denominator) && denominator !== 0) {
        previous = previous + (price - previous) / denominator;
      }
    }
    if (i >= period - 1 && previous !== null && Number.isFinite(previous)) {
      result[i] = previous;
    }
  }
  return result;
}

export const wma: IndicatorTemplate = lineTemplate(
  "WMA",
  "WMA",
  "wma",
  "WMA: ",
  BLUE,
  [20],
  (dataList, indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) {
      return new Array(dataList.length).fill(null);
    }
    return TA.wma(closes(dataList), period);
  },
);

export const vwma: IndicatorTemplate = lineTemplate(
  "VWMA",
  "VWMA",
  "vwma",
  "VWMA: ",
  ORANGE,
  [20],
  (dataList, indicator) =>
    calculateVwma(closes(dataList), volumes(dataList), indicator.calcParams[0] as number),
);

export const dema: IndicatorTemplate = lineTemplate(
  "DEMA",
  "DEMA",
  "dema",
  "DEMA: ",
  TEAL,
  [20],
  (dataList, indicator) => calculateDema(closes(dataList), indicator.calcParams[0] as number),
);

export const tema: IndicatorTemplate = lineTemplate(
  "TEMA",
  "TEMA",
  "tema",
  "TEMA: ",
  PURPLE,
  [20],
  (dataList, indicator) => calculateTema(closes(dataList), indicator.calcParams[0] as number),
);

export const kama: IndicatorTemplate = lineTemplate(
  "KAMA",
  "KAMA",
  "kama",
  "KAMA: ",
  YELLOW,
  [10, 2, 30],
  (dataList, indicator) =>
    calculateKama(
      closes(dataList),
      indicator.calcParams[0] as number,
      indicator.calcParams[1] as number,
      indicator.calcParams[2] as number,
    ),
);

export const alma: IndicatorTemplate = lineTemplate(
  "ALMA",
  "ALMA",
  "alma",
  "ALMA: ",
  CYAN,
  [9, 6, 0.85],
  (dataList, indicator) =>
    calculateAlma(
      closes(dataList),
      indicator.calcParams[0] as number,
      indicator.calcParams[1] as number,
      indicator.calcParams[2] as number,
    ),
);

export const zlema: IndicatorTemplate = lineTemplate(
  "ZLEMA",
  "ZLEMA",
  "zlema",
  "ZLEMA: ",
  RED,
  [20],
  (dataList, indicator) => calculateZlema(closes(dataList), indicator.calcParams[0] as number),
);

export const mcGinley: IndicatorTemplate = lineTemplate(
  "McGinley",
  "McGinley",
  "mcginley",
  "McGinley: ",
  "#AB47BC",
  [14],
  (dataList, indicator) => calculateMcGinley(closes(dataList), indicator.calcParams[0] as number),
);
