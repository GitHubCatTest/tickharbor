import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  closes,
  isPositiveInteger,
  type NullableSeries,
} from "./indicatorUtils";

export const ENVELOPE_SMA = 0;
export const ENVELOPE_EMA = 1;

export interface EnvelopeResult {
  upper: NullableSeries;
  middle: NullableSeries;
  lower: NullableSeries;
}

/**
 * Moving-average envelope with close as the fixed source. `percent` is in
 * percent units (10 means ±10%, not 0.10), and `maType` is the numeric basis
 * selector required by positional calcParams: 0 = SMA, 1 = EMA. Formulas:
 * middle = MA(close, period), upper = middle*(1+percent/100), lower =
 * middle*(1-percent/100). A zero percent width is valid and collapses all
 * three lines onto the basis; negative or non-finite widths and unknown
 * maType values are invalid. Warm-up is the underlying moving average's
 * exact period-1 leading null placement.
 * Reference:
 * https://www.tradingview.com/support/solutions/43000502260-envelope-env/
 */
export function calculateEnvelope(
  data: number[],
  period: number,
  percent: number,
  maType: number,
): EnvelopeResult {
  const length = data.length;
  const result: EnvelopeResult = {
    upper: new Array(length).fill(null),
    middle: new Array(length).fill(null),
    lower: new Array(length).fill(null),
  };
  if (
    !isPositiveInteger(period) ||
    typeof percent !== "number" ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    (maType !== ENVELOPE_SMA && maType !== ENVELOPE_EMA)
  ) {
    return result;
  }

  const basis = maType === ENVELOPE_EMA ? TA.ema(data, period) : TA.sma(data, period);
  const fraction = percent / 100;
  for (let i = 0; i < length; i++) {
    const middle = basis[i];
    if (middle !== null) {
      const upper = middle * (1 + fraction);
      const lower = middle * (1 - fraction);
      result.middle[i] = middle;
      result.upper[i] = Number.isFinite(upper) ? upper : null;
      result.lower[i] = Number.isFinite(lower) ? lower : null;
    }
  }
  return result;
}

export const envelope: IndicatorTemplate = {
  name: "Envelope",
  shortName: "Envelope",
  series: "price",
  calcParams: [20, 10, 0],
  figures: [
    { key: "upper", title: "Upper: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "middle", title: "Basis: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
    { key: "lower", title: "Lower: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, percent, maType] = indicator.calcParams as number[];
    const values = calculateEnvelope(closes(dataList), period, percent, maType);
    return dataList.map((_, index) => ({
      upper: values.upper[index],
      middle: values.middle[index],
      lower: values.lower[index],
    }));
  },
};
