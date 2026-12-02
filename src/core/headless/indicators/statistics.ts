import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import { closes, isPositiveInteger, type NullableSeries } from "./indicatorUtils";

/**
 * Population standard deviation of close over a trailing window, matching the
 * existing TA.stdev convention used by the terminal's Bollinger Bands.
 */
export function calculateStdDev(data: number[], period: number): NullableSeries {
  if (!isPositiveInteger(period)) return new Array(data.length).fill(null);
  return TA.stdev(data, period);
}

/** Population variance (the square of population standard deviation). */
export function calculateVariance(data: number[], period: number): NullableSeries {
  if (!isPositiveInteger(period)) return new Array(data.length).fill(null);
  return TA.stdev(data, period).map((value) => (value === null ? null : value * value));
}

function makeStatisticTemplate(
  name: string,
  shortName: string,
  key: string,
  title: string,
  precision: number,
  calculate: (data: number[], period: number) => NullableSeries,
): IndicatorTemplate {
  return {
    name,
    shortName,
    precision,
    calcParams: [20],
    figures: [{ key, title, type: "line", styles: () => ({ color: "#2962FF" }) }],
    calc: (dataList: KLineData[], indicator: Indicator) => {
      const values = calculate(closes(dataList), indicator.calcParams[0] as number);
      return values.map((value) => ({ [key]: value }));
    },
  };
}

export const stdDev = makeStatisticTemplate(
  "StdDev",
  "StdDev",
  "stddev",
  "StdDev: ",
  4,
  calculateStdDev,
);

export const variance = makeStatisticTemplate(
  "Variance",
  "Variance",
  "variance",
  "Variance: ",
  6,
  calculateVariance,
);
