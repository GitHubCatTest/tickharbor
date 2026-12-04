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
  smaNullable,
  type NullableSeries,
} from "./indicatorUtils";

export interface SqueezeMomentumResult {
  momentum: NullableSeries;
  /** 1 = Bollinger Bands inside Keltner Channels, -1 = release, 0 = neither. */
  state: NullableSeries;
}

function trueRanges(high: number[], low: number[], close: number[]): number[] {
  return close.map((_, index) => {
    if (!Number.isFinite(high[index]) || !Number.isFinite(low[index]) || !Number.isFinite(close[index])) {
      return Number.NaN;
    }
    if (index === 0 || !Number.isFinite(close[index - 1])) return high[index] - low[index];
    return Math.max(
      high[index] - low[index],
      Math.abs(high[index] - close[index - 1]),
      Math.abs(low[index] - close[index - 1]),
    );
  });
}

/**
 * LazyBear-style squeeze momentum adapted from Wickline's MIT-licensed
 * implementation: detect Bollinger Bands compressed inside Keltner Channels,
 * then plot linear-regression momentum around the midpoint of the KC window
 * and its close SMA.
 */
export function calculateSqueezeMomentum(
  high: number[],
  low: number[],
  close: number[],
  bollingerPeriod: number,
  bollingerMultiplier: number,
  keltnerPeriod: number,
  keltnerMultiplier: number,
): SqueezeMomentumResult {
  assertSameLength("SqueezeMomentum", high, low, close);
  const length = close.length;
  const momentum: NullableSeries = new Array(length).fill(null);
  const state: NullableSeries = new Array(length).fill(null);
  if (
    !isPositiveInteger(bollingerPeriod) ||
    !isPositiveFiniteNumber(bollingerMultiplier) ||
    !isPositiveInteger(keltnerPeriod) ||
    !isPositiveFiniteNumber(keltnerMultiplier)
  ) {
    return { momentum, state };
  }

  const basis = TA.sma(close, bollingerPeriod);
  const deviation = TA.stdev(close, bollingerPeriod);
  const average = smaNullable(close, keltnerPeriod);
  const range = smaNullable(trueRanges(high, low, close), keltnerPeriod);
  const highExtremes = rollingExtremes(high, keltnerPeriod).max;
  const lowExtremes = rollingExtremes(low, keltnerPeriod).min;

  const source = close.map((value, index) => {
    const hh = highExtremes[index];
    const ll = lowExtremes[index];
    const ma = average[index];
    if (!Number.isFinite(value) || hh === null || ll === null || ma === null) return Number.NaN;
    return value - ((hh + ll) / 2 + ma) / 2;
  });
  const regression = rollingLinearRegression(source, keltnerPeriod);

  for (let index = 0; index < length; index += 1) {
    momentum[index] = regression[index]?.middle ?? null;
    const bbBasis = basis[index];
    const bbDeviation = deviation[index];
    const ma = average[index];
    const tr = range[index];
    if (bbBasis === null || bbDeviation === null || ma === null || tr === null) continue;
    const upperBb = bbBasis + bollingerMultiplier * bbDeviation;
    const lowerBb = bbBasis - bollingerMultiplier * bbDeviation;
    const upperKc = ma + keltnerMultiplier * tr;
    const lowerKc = ma - keltnerMultiplier * tr;
    state[index] = lowerBb > lowerKc && upperBb < upperKc
      ? 1
      : lowerBb < lowerKc && upperBb > upperKc
        ? -1
        : 0;
  }
  return { momentum, state };
}

function momentumStyles(data: any): { color: string } {
  const current = data.current?.momentum ?? 0;
  const previous = data.prev?.momentum ?? 0;
  if (current > 0) return { color: current > previous ? "#26A69A" : "#B2DFDB" };
  if (current < 0) return { color: current < previous ? "#EF5350" : "#FFCDD2" };
  return { color: "#90A4AE" };
}

function squeezeStyles(data: any): { color: string } {
  const state = data.current?.squeezeState;
  return {
    color: state === 1 ? "#F23645" : state === -1 ? "#089981" : "#4FA3F7",
  };
}

export const squeezeMomentum: IndicatorTemplate = {
  name: "SqueezeMomentum",
  shortName: "Squeeze",
  precision: 4,
  calcParams: [20, 2, 20, 1.5],
  figures: [
    { key: "momentum", title: "Momentum: ", type: "bar", baseValue: 0, styles: momentumStyles },
    { key: "squeeze", title: "Squeeze: ", type: "circle", baseValue: 0, styles: squeezeStyles },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [bollingerPeriod, bollingerMultiplier, keltnerPeriod, keltnerMultiplier] = indicator.calcParams as number[];
    if (
      !isPositiveInteger(bollingerPeriod) ||
      !isPositiveFiniteNumber(bollingerMultiplier) ||
      !isPositiveInteger(keltnerPeriod) ||
      !isPositiveFiniteNumber(keltnerMultiplier)
    ) {
      return nullResult(dataList.length, ["momentum", "squeeze"]);
    }
    const values = calculateSqueezeMomentum(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      bollingerPeriod,
      bollingerMultiplier,
      keltnerPeriod,
      keltnerMultiplier,
    );
    return dataList.map((_, index) => ({
      momentum: values.momentum[index],
      squeeze: values.state[index] === null ? null : 0,
      squeezeState: values.state[index],
    }));
  },
};
