import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import {
  assertSameLength,
  closes,
  highs,
  isPositiveInteger,
  lows,
  nullResult,
  percentageOscillator,
  rollingExtremes,
  rollingSum,
  smaNullable,
  type NullableSeries,
} from "./indicatorUtils";

/**
 * Larry Williams' Ultimate Oscillator. Buying pressure and true range are
 * summed independently over the three windows, then combined with fixed
 * 4/2/1 weights. Reference:
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/ultimate-oscillator
 */
export function calculateUltimateOscillator(
  high: number[],
  low: number[],
  close: number[],
  fastPeriod: number,
  middlePeriod: number,
  slowPeriod: number,
): NullableSeries {
  assertSameLength("Ultimate Oscillator", high, low, close);
  const result: NullableSeries = new Array(close.length).fill(null);
  if (
    !isPositiveInteger(fastPeriod) ||
    !isPositiveInteger(middlePeriod) ||
    !isPositiveInteger(slowPeriod) ||
    !(fastPeriod < middlePeriod && middlePeriod < slowPeriod)
  ) {
    return result;
  }

  const buyingPressure: number[] = new Array(close.length).fill(NaN);
  const trueRange: number[] = new Array(close.length).fill(NaN);
  for (let i = 0; i < close.length; i++) {
    if (!Number.isFinite(high[i]) || !Number.isFinite(low[i]) || !Number.isFinite(close[i])) {
      continue;
    }
    const previousClose = i > 0 && Number.isFinite(close[i - 1]) ? close[i - 1] : close[i];
    const trueLow = Math.min(low[i], previousClose);
    const trueHigh = Math.max(high[i], previousClose);
    buyingPressure[i] = close[i] - trueLow;
    trueRange[i] = trueHigh - trueLow;
  }

  const averageFor = (period: number): NullableSeries => {
    const bpSum = rollingSum(buyingPressure, period);
    const trSum = rollingSum(trueRange, period);
    return close.map((_, index) =>
      bpSum[index] !== null && trSum[index] !== null && trSum[index] !== 0
        ? bpSum[index]! / trSum[index]!
        : null,
    );
  };
  const fastAverage = averageFor(fastPeriod);
  const middleAverage = averageFor(middlePeriod);
  const slowAverage = averageFor(slowPeriod);

  for (let i = 0; i < close.length; i++) {
    if (fastAverage[i] !== null && middleAverage[i] !== null && slowAverage[i] !== null) {
      result[i] =
        (100 * (4 * fastAverage[i]! + 2 * middleAverage[i]! + slowAverage[i]!)) / 7;
    }
  }
  return result;
}

export const ultimateOscillator: IndicatorTemplate = {
  name: "UltimateOscillator",
  shortName: "Ultimate",
  precision: 2,
  calcParams: [7, 14, 28],
  minValue: 0,
  maxValue: 100,
  figures: [{ key: "uo", title: "UO: ", type: "line", styles: () => ({ color: "#7E57C2" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [fastPeriod, middlePeriod, slowPeriod] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(fastPeriod) ||
      !isPositiveInteger(middlePeriod) ||
      !isPositiveInteger(slowPeriod) ||
      !(fastPeriod < middlePeriod && middlePeriod < slowPeriod)
    ) {
      return nullResult(dataList.length, ["uo"]);
    }
    const values = calculateUltimateOscillator(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      fastPeriod,
      middlePeriod,
      slowPeriod,
    );
    return values.map((value) => ({ uo: value }));
  },
};

function histogramStyles(data: any): { color: string } {
  const current = data.current?.histogram ?? 0;
  const previous = data.prev?.histogram ?? 0;
  const color =
    current > 0
      ? current > previous
        ? "#26A69A"
        : "#B2DFDB"
      : current < 0
        ? current < previous
          ? "#FF5252"
          : "#FFCDD2"
        : "#B2DFDB";
  return { color };
}

/** Percentage price oscillator: fast/slow close EMA gap in percent. */
export const priceOscillator: IndicatorTemplate = {
  name: "PriceOscillator",
  shortName: "Price Osc",
  precision: 2,
  calcParams: [12, 26, 9],
  figures: [
    { key: "histogram", title: "Histogram: ", type: "bar", baseValue: 0, styles: histogramStyles },
    { key: "oscillator", title: "Osc: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "signal", title: "Signal: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [fastPeriod, slowPeriod, signalPeriod] = indicator.calcParams as number[];
    const values = percentageOscillator(
      closes(dataList),
      fastPeriod,
      slowPeriod,
      signalPeriod,
    );
    return dataList.map((_, index) => ({
      oscillator: values.oscillator[index],
      signal: values.signal[index],
      histogram: values.histogram[index],
    }));
  },
};

/**
 * Balance of Power = (close-open)/(high-low), with the undefined zero-range
 * bar treated as neutral zero. A secondary SMA figure applies the commonly
 * recommended smoothing. Reference:
 * https://www.tradingview.com/support/solutions/43000589100-balance-of-power-bop/
 */
export function calculateBalanceOfPower(
  open: number[],
  high: number[],
  low: number[],
  close: number[],
  smoothPeriod: number,
): { bop: NullableSeries; average: NullableSeries } {
  assertSameLength("Balance of Power", open, high, low, close);
  const length = close.length;
  const bop: NullableSeries = new Array(length).fill(null);
  const average: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(smoothPeriod)) return { bop, average };

  for (let i = 0; i < length; i++) {
    if (
      !Number.isFinite(open[i]) ||
      !Number.isFinite(high[i]) ||
      !Number.isFinite(low[i]) ||
      !Number.isFinite(close[i])
    ) {
      continue;
    }
    const range = high[i] - low[i];
    bop[i] = range === 0 ? 0 : (close[i] - open[i]) / range;
  }
  return { bop, average: smaNullable(bop, smoothPeriod) };
}

export const balanceOfPower: IndicatorTemplate = {
  name: "BalanceOfPower",
  shortName: "BOP",
  precision: 4,
  calcParams: [14],
  minValue: -1,
  maxValue: 1,
  figures: [
    {
      key: "bop",
      title: "BOP: ",
      type: "bar",
      baseValue: 0,
      styles: (data: any) => ({
        color: (data.current?.bop ?? 0) >= 0 ? "#26A69A" : "#EF5350",
      }),
    },
    { key: "average", title: "MA: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return nullResult(dataList.length, ["bop", "average"]);
    const values = calculateBalanceOfPower(
      dataList.map((data) => data.open),
      highs(dataList),
      lows(dataList),
      closes(dataList),
      period,
    );
    return dataList.map((_, index) => ({
      bop: values.bop[index],
      average: values.average[index],
    }));
  },
};

/**
 * Ehlers Fisher Transform of the HL2 midpoint's position in its rolling
 * channel. The recursive normalized value is clamped inside (-1,1), the
 * transform is blended with its prior value, and trigger is the prior Fisher
 * output. References: Ehlers, "Using the Fisher Transform"
 * (https://www.mesasoftware.com/papers/UsingTheFisherTransform.pdf) and
 * https://ta-lib.org/functions/fisher.html
 */
export function calculateFisherTransform(
  high: number[],
  low: number[],
  period: number,
): { fisher: NullableSeries; trigger: NullableSeries } {
  assertSameLength("Fisher Transform", high, low);
  const length = high.length;
  const fisher: NullableSeries = new Array(length).fill(null);
  const trigger: NullableSeries = new Array(length).fill(null);
  if (!Number.isInteger(period) || period < 2) return { fisher, trigger };

  const midpoint = high.map((value, index) =>
    Number.isFinite(value) && Number.isFinite(low[index]) ? (value + low[index]) / 2 : NaN,
  );
  const extremes = rollingExtremes(midpoint, period);
  let previousValue = 0;
  let previousFisher = 0;
  let hasPreviousOutput = false;

  for (let i = 0; i < length; i++) {
    const highest = extremes.max[i];
    const lowest = extremes.min[i];
    if (highest === null || lowest === null) continue;

    const range = highest - lowest;
    const position = range === 0 ? 0.5 : (midpoint[i] - lowest) / range;
    let value = 0.66 * (position - 0.5) + 0.67 * previousValue;
    value = Math.max(-0.999, Math.min(0.999, value));
    const current = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * previousFisher;

    fisher[i] = current;
    trigger[i] = hasPreviousOutput ? previousFisher : null;
    previousValue = value;
    previousFisher = current;
    hasPreviousOutput = true;
  }
  return { fisher, trigger };
}

export const fisherTransform: IndicatorTemplate = {
  name: "FisherTransform",
  shortName: "Fisher",
  precision: 2,
  calcParams: [10],
  figures: [
    { key: "fisher", title: "Fisher: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "trigger", title: "Trigger: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0] as number;
    if (!Number.isInteger(period) || period < 2) {
      return nullResult(dataList.length, ["fisher", "trigger"]);
    }
    const values = calculateFisherTransform(highs(dataList), lows(dataList), period);
    return dataList.map((_, index) => ({
      fisher: values.fisher[index],
      trigger: values.trigger[index],
    }));
  },
};
