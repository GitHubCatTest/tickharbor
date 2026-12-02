import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  assertSameLength,
  closes,
  highs,
  isPositiveFiniteNumber,
  isPositiveInteger,
  lows,
  nullResult,
  rollingExtremes,
  rollingLinearRegression,
  type NullableSeries,
} from "./indicatorUtils";

function invalidChannel(dataList: KLineData[]): Record<string, number | null>[] {
  return nullResult(dataList.length, ["upper", "middle", "lower"]);
}

/**
 * Donchian channels are the trailing highest high and lowest low with their
 * midpoint. This implementation includes the current bar in the trailing
 * window. Reference:
 * https://www.tradingview.com/support/solutions/43000502253-donchian-channels-dc/
 */
export function calculateDonchian(
  high: number[],
  low: number[],
  period: number,
): { upper: NullableSeries; middle: NullableSeries; lower: NullableSeries } {
  assertSameLength("Donchian", high, low);
  const length = high.length;
  const upper: NullableSeries = new Array(length).fill(null);
  const middle: NullableSeries = new Array(length).fill(null);
  const lower: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period)) return { upper, middle, lower };

  const highExtremes = rollingExtremes(high, period).max;
  const lowExtremes = rollingExtremes(low, period).min;
  for (let i = 0; i < length; i++) {
    upper[i] = highExtremes[i];
    lower[i] = lowExtremes[i];
    middle[i] =
      upper[i] !== null && lower[i] !== null ? (upper[i]! + lower[i]!) / 2 : null;
  }
  return { upper, middle, lower };
}

export const donchian: IndicatorTemplate = {
  name: "Donchian",
  shortName: "Donchian",
  series: "price",
  calcParams: [20],
  figures: [
    { key: "upper", title: "Upper: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "middle", title: "Middle: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
    { key: "lower", title: "Lower: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return invalidChannel(dataList);
    const values = calculateDonchian(highs(dataList), lows(dataList), period);
    return dataList.map((_, index) => ({
      upper: values.upper[index],
      middle: values.middle[index],
      lower: values.lower[index],
    }));
  },
};

/**
 * Modern Raschke-form Keltner channels:
 * middle = EMA(close, emaPeriod)
 * upper/lower = middle ± multiplier * ATR(atrPeriod)
 * Reference: https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/keltner-channels
 */
export function calculateKeltner(
  high: number[],
  low: number[],
  close: number[],
  emaPeriod: number,
  atrPeriod: number,
  multiplier: number,
): { upper: NullableSeries; middle: NullableSeries; lower: NullableSeries } {
  assertSameLength("Keltner", high, low, close);
  const length = close.length;
  const upper: NullableSeries = new Array(length).fill(null);
  const middle: NullableSeries = new Array(length).fill(null);
  const lower: NullableSeries = new Array(length).fill(null);
  if (
    !isPositiveInteger(emaPeriod) ||
    !isPositiveInteger(atrPeriod) ||
    !isPositiveFiniteNumber(multiplier)
  ) {
    return { upper, middle, lower };
  }

  const basis = TA.ema(close, emaPeriod);
  const atr = TA.atr(high, low, close, atrPeriod);
  for (let i = 0; i < length; i++) {
    if (basis[i] !== null && atr[i] !== null) {
      middle[i] = basis[i];
      upper[i] = basis[i]! + multiplier * atr[i]!;
      lower[i] = basis[i]! - multiplier * atr[i]!;
    }
  }
  return { upper, middle, lower };
}

export const keltner: IndicatorTemplate = {
  name: "Keltner",
  shortName: "Keltner",
  series: "price",
  calcParams: [20, 10, 2],
  figures: [
    { key: "upper", title: "Upper: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "middle", title: "Middle: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
    { key: "lower", title: "Lower: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [emaPeriod, atrPeriod, multiplier] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(emaPeriod) ||
      !isPositiveInteger(atrPeriod) ||
      !isPositiveFiniteNumber(multiplier)
    ) {
      return invalidChannel(dataList);
    }
    const values = calculateKeltner(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      emaPeriod,
      atrPeriod,
      multiplier,
    );
    return dataList.map((_, index) => ({
      upper: values.upper[index],
      middle: values.middle[index],
      lower: values.lower[index],
    }));
  },
};

/**
 * Rolling linear-regression curve: the newest end point of the OLS line
 * fitted over each trailing window. Also called LSMA or end-point MA.
 */
export function calculateLinearRegressionCurve(
  data: number[],
  period: number,
): NullableSeries {
  if (!Number.isInteger(period) || period < 2) {
    return new Array(data.length).fill(null);
  }
  return rollingLinearRegression(data, period).map((fit) => fit?.middle ?? null);
}

export const linearRegression: IndicatorTemplate = {
  name: "LinearRegression",
  shortName: "LinReg",
  series: "price",
  calcParams: [20],
  figures: [
    { key: "regression", title: "LinReg: ", type: "line", styles: () => ({ color: "#FDD835" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const values = calculateLinearRegressionCurve(
      closes(dataList),
      indicator.calcParams[0] as number,
    );
    return values.map((value) => ({ regression: value }));
  },
};

/**
 * Rolling linear-regression channel: regression end point ± multiplier times
 * the population standard deviation of residuals in the same window.
 * Reference: https://www.quantconnect.com/docs/v2/writing-algorithms/indicators/supported-indicators/regression-channel
 */
export function calculateLinearRegressionChannel(
  data: number[],
  period: number,
  multiplier: number,
): { upper: NullableSeries; middle: NullableSeries; lower: NullableSeries } {
  const upper: NullableSeries = new Array(data.length).fill(null);
  const middle: NullableSeries = new Array(data.length).fill(null);
  const lower: NullableSeries = new Array(data.length).fill(null);
  if (!Number.isInteger(period) || period < 2 || !isPositiveFiniteNumber(multiplier)) {
    return { upper, middle, lower };
  }

  const fits = rollingLinearRegression(data, period);
  for (let i = 0; i < data.length; i++) {
    const fit = fits[i];
    if (fit) {
      middle[i] = fit.middle;
      upper[i] = fit.middle + multiplier * fit.deviation;
      lower[i] = fit.middle - multiplier * fit.deviation;
    }
  }
  return { upper, middle, lower };
}

export const linearRegressionChannel: IndicatorTemplate = {
  name: "LinearRegressionChannel",
  shortName: "LinReg Channel",
  series: "price",
  calcParams: [20, 2],
  figures: [
    { key: "upper", title: "Upper: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "middle", title: "Middle: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
    { key: "lower", title: "Lower: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!Number.isInteger(period) || period < 2 || !isPositiveFiniteNumber(multiplier)) {
      return invalidChannel(dataList);
    }
    const values = calculateLinearRegressionChannel(closes(dataList), period, multiplier);
    return dataList.map((_, index) => ({
      upper: values.upper[index],
      middle: values.middle[index],
      lower: values.lower[index],
    }));
  },
};
