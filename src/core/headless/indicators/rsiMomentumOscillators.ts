import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  closes,
  emaNullable,
  isPositiveInteger,
  nullResult,
  rollingExtremes,
  rollingSum,
  smaNullable,
  type NullableSeries,
} from "./indicatorUtils";

const BLUE = "#2962FF";
const ORANGE = "#FF6D00";
const PURPLE = "#7E57C2";
const TEAL = "#26A69A";

function invalidResult(
  length: number,
  keys: readonly string[],
): Record<string, number | null>[] {
  return nullResult(length, keys);
}

/**
 * Stochastic RSI on the modern charting 0–100 scale (not Chande and Kroll's
 * original 0–1 scale). The raw value is
 * 100 * (RSI - lowest RSI) / (highest RSI - lowest RSI), %K is its SMA over
 * `smoothK`, and %D is the SMA of %K over `smoothD`. Overbought/oversold
 * context for this scale is therefore 80/20. With valid contiguous input the
 * raw series first appears at zero-based index rsiPeriod+stochasticPeriod-1;
 * %K and %D then add their own smoothK-1 and smoothD-1 leading nulls. A
 * zero-width RSI range is undefined and remains null instead of being forced
 * to an endpoint.
 * References:
 * https://www.tradingview.com/support/solutions/43000502333-stochastic-rsi-stoch-rsi/
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/stochastic-rsi
 */
export function calculateStochasticRsi(
  data: number[],
  rsiPeriod: number,
  stochasticPeriod: number,
  smoothK: number,
  smoothD: number,
): { k: NullableSeries; d: NullableSeries } {
  const length = data.length;
  const empty = {
    k: new Array(length).fill(null) as NullableSeries,
    d: new Array(length).fill(null) as NullableSeries,
  };
  if (
    length === 0 ||
    !isPositiveInteger(rsiPeriod) ||
    !isPositiveInteger(stochasticPeriod) ||
    !isPositiveInteger(smoothK) ||
    !isPositiveInteger(smoothD)
  ) {
    return empty;
  }

  // Convert warm-up nulls to NaN for the rolling window helper: any window
  // that still contains the RSI warm-up is itself warm-up output.
  const rsi = TA.rsi(data, rsiPeriod).map((value) => value ?? NaN);
  const extremes = rollingExtremes(rsi, stochasticPeriod);
  const raw: NullableSeries = new Array(length).fill(null);
  for (let i = 0; i < length; i++) {
    const lowest = extremes.min[i];
    const highest = extremes.max[i];
    if (lowest === null || highest === null) continue;
    const range = highest - lowest;
    if (range !== 0) {
      const value = (100 * (rsi[i] - lowest)) / range;
      raw[i] = Number.isFinite(value) ? value : null;
    }
  }

  const k = smaNullable(raw, smoothK);
  return { k, d: smaNullable(k, smoothD) };
}

export const stochasticRsi: IndicatorTemplate = {
  name: "StochasticRSI",
  shortName: "Stoch RSI",
  precision: 2,
  calcParams: [14, 14, 3, 3],
  minValue: 0,
  maxValue: 100,
  figures: [
    { key: "k", title: "%K: ", type: "line", styles: () => ({ color: BLUE }) },
    { key: "d", title: "%D: ", type: "line", styles: () => ({ color: ORANGE }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [rsiPeriod, stochasticPeriod, smoothK, smoothD] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(rsiPeriod) ||
      !isPositiveInteger(stochasticPeriod) ||
      !isPositiveInteger(smoothK) ||
      !isPositiveInteger(smoothD)
    ) {
      return invalidResult(dataList.length, ["k", "d"]);
    }
    const values = calculateStochasticRsi(
      closes(dataList),
      rsiPeriod,
      stochasticPeriod,
      smoothK,
      smoothD,
    );
    return dataList.map((_, index) => ({ k: values.k[index], d: values.d[index] }));
  },
};

/**
 * William Blau's True Strength Index in percent units:
 *   TSI = 100 * EMA(EMA(momentum, long), short)
 *       / EMA(EMA(|momentum|, long), short)
 * where momentum is the one-bar close change. The output is a percentage
 * bounded by ±100, not a bare ±1 ratio. The signal line is EMA(TSI, signal).
 * With valid contiguous input the first TSI is at zero-based index
 * longPeriod+shortPeriod-1, and the first signal is signalPeriod-1 bars later.
 * A zero absolute-momentum denominator (a fully flat effective window) is
 * undefined and produces null. EMAs intentionally use the terminal's
 * deterministic SMA-seeded TA.ema convention. Reference:
 * https://school.stockcharts.com/doku.php?id=technical_indicators:true_strength_index
 */
export function calculateTrueStrengthIndex(
  data: number[],
  longPeriod: number,
  shortPeriod: number,
  signalPeriod: number,
): { tsi: NullableSeries; signal: NullableSeries } {
  const length = data.length;
  const tsi: NullableSeries = new Array(length).fill(null);
  const signal: NullableSeries = new Array(length).fill(null);
  if (
    !isPositiveInteger(longPeriod) ||
    !isPositiveInteger(shortPeriod) ||
    !isPositiveInteger(signalPeriod) ||
    shortPeriod >= longPeriod
  ) {
    return { tsi, signal };
  }

  const momentum: number[] = new Array(length).fill(NaN);
  const absoluteMomentum: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    if (!Number.isFinite(data[i]) || !Number.isFinite(data[i - 1])) continue;
    momentum[i] = data[i] - data[i - 1];
    absoluteMomentum[i] = Math.abs(momentum[i]);
  }

  const smoothedMomentum = emaNullable(TA.ema(momentum, longPeriod), shortPeriod);
  const smoothedAbsolute = emaNullable(TA.ema(absoluteMomentum, longPeriod), shortPeriod);
  for (let i = 0; i < length; i++) {
    const numerator = smoothedMomentum[i];
    const denominator = smoothedAbsolute[i];
    if (numerator !== null && denominator !== null && denominator !== 0) {
      const value = (100 * numerator) / denominator;
      tsi[i] = Number.isFinite(value) ? value : null;
    }
  }
  return { tsi, signal: emaNullable(tsi, signalPeriod) };
}

export const trueStrengthIndex: IndicatorTemplate = {
  name: "TrueStrengthIndex",
  shortName: "TSI",
  precision: 2,
  calcParams: [25, 13, 7],
  minValue: -100,
  maxValue: 100,
  figures: [
    { key: "tsi", title: "TSI: ", type: "line", styles: () => ({ color: PURPLE }) },
    { key: "signal", title: "Signal: ", type: "line", styles: () => ({ color: ORANGE }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [longPeriod, shortPeriod, signalPeriod] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(longPeriod) ||
      !isPositiveInteger(shortPeriod) ||
      !isPositiveInteger(signalPeriod) ||
      shortPeriod >= longPeriod
    ) {
      return invalidResult(dataList.length, ["tsi", "signal"]);
    }
    const values = calculateTrueStrengthIndex(
      closes(dataList),
      longPeriod,
      shortPeriod,
      signalPeriod,
    );
    return dataList.map((_, index) => ({
      tsi: values.tsi[index],
      signal: values.signal[index],
    }));
  },
};

/**
 * Chande Momentum Oscillator: plain rolling sums of upward and downward
 * one-bar close changes, 100*(upSum-downSum)/(upSum+downSum), in ±100
 * units. The window contains exactly `period` close-to-close changes, so the
 * first possible output is at index `period`. A fully flat window has a zero
 * denominator and is null (undefined), not an invented neutral zero.
 * Reference formula:
 * https://trendspider.com/learning-center/chande-momentum-oscillator/
 */
export function calculateChandeMomentumOscillator(
  data: number[],
  period: number,
): NullableSeries {
  const length = data.length;
  const result: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period)) return result;

  const ups: number[] = new Array(length).fill(NaN);
  const downs: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    if (!Number.isFinite(data[i]) || !Number.isFinite(data[i - 1])) continue;
    const change = data[i] - data[i - 1];
    ups[i] = Math.max(change, 0);
    downs[i] = Math.max(-change, 0);
  }

  const upSums = rollingSum(ups, period);
  const downSums = rollingSum(downs, period);
  for (let i = 0; i < length; i++) {
    if (upSums[i] === null || downSums[i] === null) continue;
    const denominator = upSums[i]! + downSums[i]!;
    if (denominator !== 0) {
      result[i] = (100 * (upSums[i]! - downSums[i]!)) / denominator;
    }
  }
  return result;
}

export const chandeMomentumOscillator: IndicatorTemplate = {
  name: "ChandeMomentumOscillator",
  shortName: "CMO",
  precision: 2,
  calcParams: [14],
  minValue: -100,
  maxValue: 100,
  figures: [{ key: "cmo", title: "CMO: ", type: "line", styles: () => ({ color: TEAL }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return invalidResult(dataList.length, ["cmo"]);
    const values = calculateChandeMomentumOscillator(closes(dataList), period);
    return values.map((value) => ({ cmo: value }));
  },
};

function signedStreakSeries(data: number[]): number[] {
  const streak: number[] = new Array(data.length).fill(NaN);
  let previousStreak: number | null = null;
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) {
      previousStreak = null;
      continue;
    }
    if (i === 0 || !Number.isFinite(data[i - 1])) {
      // No trustworthy prior comparison. Seed a neutral zero streak; this is
      // also the deterministic restart point after a non-finite input gap.
      streak[i] = 0;
      previousStreak = 0;
      continue;
    }
    if (data[i] > data[i - 1]) {
      streak[i] = previousStreak !== null && previousStreak > 0 ? previousStreak + 1 : 1;
    } else if (data[i] < data[i - 1]) {
      streak[i] = previousStreak !== null && previousStreak < 0 ? previousStreak - 1 : -1;
    } else {
      streak[i] = 0;
    }
    previousStreak = streak[i];
  }
  return streak;
}

/**
 * Connors RSI = average of three independently bounded 0–100 components:
 * RSI(close, rsiPeriod), RSI(signed streak, streakPeriod), and a percent
 * rank of the latest one-bar return against the `rankPeriod` immediately
 * preceding return observations (the current return is excluded from its own
 * comparison set). The rank is intentionally strict: 100 times the count of
 * those previous returns strictly below the current return divided by
 * `rankPeriod`; ties do not count. It is not plain ROC. Components that are
 * undefined (for example a flat RSI denominator or a zero previous close in
 * the return) make the composite null rather than contaminating it with NaN.
 * With valid contiguous input the first composite is at zero-based index
 * max(rsiPeriod, streakPeriod, rankPeriod+1).
 * References:
 * https://school.stockcharts.com/doku.php?id=technical_indicators:connorsrsi
 * https://alvarezquanttrading.com/wp-content/uploads/2016/05/ConnorsRSIGuidebook.pdf
 */
export function calculateConnorsRsi(
  data: number[],
  rsiPeriod: number,
  streakPeriod: number,
  rankPeriod: number,
): NullableSeries {
  const length = data.length;
  const result: NullableSeries = new Array(length).fill(null);
  if (
    length === 0 ||
    !isPositiveInteger(rsiPeriod) ||
    !isPositiveInteger(streakPeriod) ||
    !isPositiveInteger(rankPeriod)
  ) {
    return result;
  }

  const priceRsi = TA.rsi(data, rsiPeriod);
  const streakRsi = TA.rsi(signedStreakSeries(data), streakPeriod);
  const returns: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    const previous = data[i - 1];
    if (!Number.isFinite(data[i]) || !Number.isFinite(previous) || previous === 0) continue;
    returns[i] = 100 * (data[i] / previous - 1);
  }

  const percentRank: NullableSeries = new Array(length).fill(null);
  // The first possible rank is at index rankPeriod + 1: returns occupy
  // indices 1..i, and the comparison set [i-rankPeriod, i-1] must contain
  // exactly rankPeriod prior returns. This follows Connors' "previous price
  // changes" definition rather than the inclusive ta.percentrank variant.
  for (let i = rankPeriod + 1; i < length; i++) {
    const start = i - rankPeriod;
    if (!Number.isFinite(returns[i])) continue;
    let valid = true;
    let below = 0;
    for (let j = start; j < i; j++) {
      if (!Number.isFinite(returns[j])) {
        valid = false;
        break;
      }
      if (returns[j] < returns[i]) below += 1;
    }
    if (valid) percentRank[i] = (100 * below) / rankPeriod;
  }

  for (let i = 0; i < length; i++) {
    if (priceRsi[i] !== null && streakRsi[i] !== null && percentRank[i] !== null) {
      result[i] = (priceRsi[i]! + streakRsi[i]! + percentRank[i]!) / 3;
    }
  }
  return result;
}

export const connorsRsi: IndicatorTemplate = {
  name: "ConnorsRSI",
  shortName: "CRSI",
  precision: 2,
  calcParams: [3, 2, 100],
  minValue: 0,
  maxValue: 100,
  figures: [{ key: "crsi", title: "CRSI: ", type: "line", styles: () => ({ color: BLUE }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [rsiPeriod, streakPeriod, rankPeriod] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(rsiPeriod) ||
      !isPositiveInteger(streakPeriod) ||
      !isPositiveInteger(rankPeriod)
    ) {
      return invalidResult(dataList.length, ["crsi"]);
    }
    const values = calculateConnorsRsi(closes(dataList), rsiPeriod, streakPeriod, rankPeriod);
    return values.map((value) => ({ crsi: value }));
  },
};
