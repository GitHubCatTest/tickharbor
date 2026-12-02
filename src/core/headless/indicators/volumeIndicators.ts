import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import {
  assertSameLength,
  closes,
  emaNullable,
  highs,
  isPositiveInteger,
  lows,
  moneyFlowMultiplier,
  nullResult,
  percentageOscillator,
  rollingSum,
  volumes,
  type NullableSeries,
} from "./indicatorUtils";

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

export function moneyFlowVolumeSeries(
  high: number[],
  low: number[],
  close: number[],
  volume: number[],
): number[] {
  assertSameLength("money flow volume", high, low, close, volume);
  return close.map((_, index) => {
    if (
      !Number.isFinite(high[index]) ||
      !Number.isFinite(low[index]) ||
      !Number.isFinite(close[index]) ||
      !Number.isFinite(volume[index])
    ) {
      return NaN;
    }
    return moneyFlowMultiplier(high[index], low[index], close[index]) * volume[index];
  });
}

/**
 * Accumulation/Distribution Line: running total of money-flow volume.
 * Reference: https://school.stockcharts.com/doku.php?id=technical_indicators%3Aaccumulation_distribution_line
 */
export function calculateAdl(
  high: number[],
  low: number[],
  close: number[],
  volume: number[],
): NullableSeries {
  const moneyFlowVolume = moneyFlowVolumeSeries(high, low, close, volume);
  const result: NullableSeries = new Array(close.length).fill(null);
  let cumulative = 0;
  for (let i = 0; i < moneyFlowVolume.length; i++) {
    if (!Number.isFinite(moneyFlowVolume[i])) continue;
    cumulative += moneyFlowVolume[i];
    result[i] = cumulative;
  }
  return result;
}

export const accumulationDistribution: IndicatorTemplate = {
  name: "ADL",
  shortName: "A/D",
  precision: 2,
  shouldFormatBigNumber: true,
  calcParams: [],
  figures: [{ key: "adl", title: "A/D: ", type: "line", styles: () => ({ color: "#2962FF" }) }],
  calc: (dataList: KLineData[]) => {
    const values = calculateAdl(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      volumes(dataList),
    );
    return values.map((value) => ({ adl: value }));
  },
};

/**
 * Chaikin Money Flow: sum(money-flow volume, period) /
 * sum(volume, period). Reference:
 * https://school.stockcharts.com/doku.php?id=technical_indicators%3Achaikin_money_flow_cmf
 */
export function calculateCmf(
  high: number[],
  low: number[],
  close: number[],
  volume: number[],
  period: number,
): NullableSeries {
  const result: NullableSeries = new Array(close.length).fill(null);
  if (!isPositiveInteger(period)) return result;
  const numerator = rollingSum(moneyFlowVolumeSeries(high, low, close, volume), period);
  const denominator = rollingSum(volume, period);
  for (let i = 0; i < close.length; i++) {
    if (numerator[i] !== null && denominator[i] !== null && denominator[i] !== 0) {
      result[i] = numerator[i]! / denominator[i]!;
    }
  }
  return result;
}

export const chaikinMoneyFlow: IndicatorTemplate = {
  name: "CMF",
  shortName: "CMF",
  precision: 4,
  calcParams: [20],
  minValue: -1,
  maxValue: 1,
  figures: [{ key: "cmf", title: "CMF: ", type: "line", styles: () => ({ color: "#26A69A" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return nullResult(dataList.length, ["cmf"]);
    const values = calculateCmf(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      volumes(dataList),
      period,
    );
    return values.map((value) => ({ cmf: value }));
  },
};

/**
 * Chaikin Oscillator: EMA(ADL, fast) - EMA(ADL, slow), normally 3/10.
 * Reference: https://school.stockcharts.com/doku.php?id=technical_indicators%3Achaikin_oscillator
 */
export function calculateChaikinOscillator(
  high: number[],
  low: number[],
  close: number[],
  volume: number[],
  fastPeriod: number,
  slowPeriod: number,
): NullableSeries {
  const result: NullableSeries = new Array(close.length).fill(null);
  if (
    !isPositiveInteger(fastPeriod) ||
    !isPositiveInteger(slowPeriod) ||
    fastPeriod >= slowPeriod
  ) {
    return result;
  }
  const adl = calculateAdl(high, low, close, volume);
  const fast = emaNullable(adl, fastPeriod);
  const slow = emaNullable(adl, slowPeriod);
  for (let i = 0; i < close.length; i++) {
    if (fast[i] !== null && slow[i] !== null) result[i] = fast[i]! - slow[i]!;
  }
  return result;
}

export const chaikinOscillator: IndicatorTemplate = {
  name: "ChaikinOscillator",
  shortName: "Chaikin Osc",
  precision: 2,
  shouldFormatBigNumber: true,
  calcParams: [3, 10],
  figures: [
    { key: "oscillator", title: "Osc: ", type: "line", styles: () => ({ color: "#7E57C2" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [fastPeriod, slowPeriod] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(fastPeriod) ||
      !isPositiveInteger(slowPeriod) ||
      fastPeriod >= slowPeriod
    ) {
      return nullResult(dataList.length, ["oscillator"]);
    }
    const values = calculateChaikinOscillator(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      volumes(dataList),
      fastPeriod,
      slowPeriod,
    );
    return values.map((value) => ({ oscillator: value }));
  },
};

/**
 * Money Flow Index. Typical-price advances contribute positive raw money
 * flow and declines contribute negative raw money flow; MFI is
 * 100*positive/(positive+negative), algebraically the standard RSI-form
 * ratio without a division-by-zero failure. Reference:
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/money-flow-index-mfi
 */
export function calculateMfi(
  high: number[],
  low: number[],
  close: number[],
  volume: number[],
  period: number,
): NullableSeries {
  assertSameLength("MFI", high, low, close, volume);
  const result: NullableSeries = new Array(close.length).fill(null);
  if (!isPositiveInteger(period)) return result;

  const typicalPrice = close.map((_, index) => {
    if (
      !Number.isFinite(high[index]) ||
      !Number.isFinite(low[index]) ||
      !Number.isFinite(close[index])
    ) {
      return NaN;
    }
    return (high[index] + low[index] + close[index]) / 3;
  });
  const rawMoneyFlow = typicalPrice.map((price, index) => price * volume[index]);

  // Bar 0 has no prior typical price. The first full window therefore uses
  // bars 1..period and lands at index `period`.
  for (let i = period; i < close.length; i++) {
    let valid = true;
    let positive = 0;
    let negative = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (
        !Number.isFinite(typicalPrice[j]) ||
        !Number.isFinite(typicalPrice[j - 1]) ||
        !Number.isFinite(rawMoneyFlow[j])
      ) {
        valid = false;
        break;
      }
      if (typicalPrice[j] > typicalPrice[j - 1]) positive += rawMoneyFlow[j];
      else if (typicalPrice[j] < typicalPrice[j - 1]) negative += rawMoneyFlow[j];
    }
    if (!valid) continue;
    const total = positive + negative;
    if (total !== 0) result[i] = (100 * positive) / total;
  }
  return result;
}

export const moneyFlowIndex: IndicatorTemplate = {
  name: "MFI",
  shortName: "MFI",
  precision: 2,
  calcParams: [14],
  minValue: 0,
  maxValue: 100,
  figures: [{ key: "mfi", title: "MFI: ", type: "line", styles: () => ({ color: "#7E57C2" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return nullResult(dataList.length, ["mfi"]);
    const values = calculateMfi(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      volumes(dataList),
      period,
    );
    return values.map((value) => ({ mfi: value }));
  },
};

export const volumeOscillator: IndicatorTemplate = {
  name: "VolumeOscillator",
  shortName: "Vol Osc",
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
      volumes(dataList),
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
 * Elder Force Index: EMA((close - prior close) * volume, period).
 * Reference: https://school.stockcharts.com/doku.php?id=technical_indicators%3Aforce_index
 */
export function calculateElderForceIndex(
  close: number[],
  volume: number[],
  period: number,
): NullableSeries {
  assertSameLength("Elder Force Index", close, volume);
  if (!isPositiveInteger(period)) return new Array(close.length).fill(null);
  const force: NullableSeries = close.map((value, index) => {
    if (
      index === 0 ||
      !Number.isFinite(value) ||
      !Number.isFinite(close[index - 1]) ||
      !Number.isFinite(volume[index])
    ) {
      return null;
    }
    return (value - close[index - 1]) * volume[index];
  });
  return emaNullable(force, period);
}

export const elderForceIndex: IndicatorTemplate = {
  name: "ElderForceIndex",
  shortName: "Force Index",
  precision: 2,
  shouldFormatBigNumber: true,
  calcParams: [13],
  figures: [{ key: "efi", title: "EFI: ", type: "line", styles: () => ({ color: "#26A69A" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return nullResult(dataList.length, ["efi"]);
    const values = calculateElderForceIndex(closes(dataList), volumes(dataList), period);
    return values.map((value) => ({ efi: value }));
  },
};
