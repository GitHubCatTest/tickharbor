import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import {
  closes,
  highs,
  isPositiveFiniteNumber,
  isPositiveInteger,
  lows,
  nullResult,
  rollingExtremes,
  type NullableSeries,
} from "./indicatorUtils";
import { calculateAtr } from "./volatility";

/**
 * Chandelier Exit stops adapted from Wickline's MIT-licensed implementation:
 * long stop = highest high(length) - ATR(length) * multiplier;
 * short stop = lowest low(length) + ATR(length) * multiplier.
 * Reference: Chuck LeBeau's Chandelier Exit.
 */
export function calculateChandelierExit(
  high: number[],
  low: number[],
  close: number[],
  period: number,
  multiplier: number,
): { longStop: NullableSeries; shortStop: NullableSeries } {
  const length = close.length;
  const longStop: NullableSeries = new Array(length).fill(null);
  const shortStop: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
    return { longStop, shortStop };
  }
  const atr = calculateAtr(high, low, close, period);
  const extremes = rollingExtremes(high, period);
  const lowExtremes = rollingExtremes(low, period);
  for (let index = 0; index < length; index += 1) {
    const atrValue = atr[index];
    const highest = extremes.max[index];
    const lowest = lowExtremes.min[index];
    if (atrValue === null || highest === null || lowest === null) continue;
    longStop[index] = highest - multiplier * atrValue;
    shortStop[index] = lowest + multiplier * atrValue;
  }
  return { longStop, shortStop };
}

export const chandelierExit: IndicatorTemplate = {
  name: "ChandelierExit",
  shortName: "ChandExit",
  precision: 4,
  series: "price",
  calcParams: [22, 3],
  figures: [
    { key: "longStop", title: "Long stop: ", type: "line", styles: () => ({ color: "#26A69A" }) },
    { key: "shortStop", title: "Short stop: ", type: "line", styles: () => ({ color: "#EF5350" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
      return nullResult(dataList.length, ["longStop", "shortStop"]);
    }
    const values = calculateChandelierExit(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      period,
      multiplier,
    );
    return dataList.map((_, index) => ({
      longStop: values.longStop[index],
      shortStop: values.shortStop[index],
    }));
  },
};
