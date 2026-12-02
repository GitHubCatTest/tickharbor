import type { IndicatorTemplate, KLineData, Indicator } from "klinecharts";
import TA from "../utils/TA";
import {
  closes,
  isPositiveFiniteNumber,
  isPositiveInteger,
  nullResult,
  type NullableSeries,
} from "./indicatorUtils";

function invalidSingle(dataList: KLineData[], key: string): Record<string, number | null>[] {
  return nullResult(dataList.length, [key]);
}

/**
 * Bollinger %B as a dimensionless ratio: 0 at the lower band, 0.5 at the
 * middle band and 1 at the upper band. Values outside [0,1] are deliberate
 * band overshoots and are not clamped. The bands reuse the terminal's
 * existing population-standard-deviation TA.bollinger basis. When a constant
 * window collapses both bands onto the same price, the only well-defined
 * continuous position is the midpoint, so the documented fallback is 0.5.
 * Warm-up is exactly the Bollinger basis warm-up: the first period-1 bars null.
 * References:
 * https://www.bollingerbands.com/bollinger-band-rules
 * https://ta-lib.org/functions/percentb.html
 */
export function calculateBollingerPercentB(
  data: number[],
  period: number,
  multiplier: number,
): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) return result;
  const bands = TA.bollinger(data, period, multiplier);
  for (let i = 0; i < data.length; i++) {
    const upper = bands.upper[i];
    const lower = bands.lower[i];
    if (upper === null || lower === null || !Number.isFinite(data[i])) continue;
    const width = upper - lower;
    const value = width === 0 ? 0.5 : (data[i] - lower) / width;
    result[i] = Number.isFinite(value) ? value : null;
  }
  return result;
}

export const bollingerPercentB: IndicatorTemplate = {
  name: "BollingerPercentB",
  shortName: "BB %B",
  precision: 4,
  calcParams: [20, 2],
  figures: [
    { key: "percentB", title: "%B: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
      return invalidSingle(dataList, "percentB");
    }
    const values = calculateBollingerPercentB(closes(dataList), period, multiplier);
    return values.map((value) => ({ percentB: value }));
  },
};

/**
 * Bollinger BandWidth in percent units:
 * 100*(upper-lower)/middle, using the same population-standard-deviation
 * Bollinger basis as the terminal's bands. A positive flat-price window has
 * zero width and therefore a valid output of 0. Because this is a normalized
 * width, a zero or negative middle band is not a meaningful positive-price
 * divisor; those bars are guarded and return null rather than Infinity or a
 * sign-flipped width. Warm-up is exactly period-1 leading null bars. Reference:
 * https://school.stockcharts.com/doku.php?id=technical_indicators:bollinger_band_width
 */
export function calculateBollingerBandWidth(
  data: number[],
  period: number,
  multiplier: number,
): NullableSeries {
  const result: NullableSeries = new Array(data.length).fill(null);
  if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) return result;
  const bands = TA.bollinger(data, period, multiplier);
  for (let i = 0; i < data.length; i++) {
    const upper = bands.upper[i];
    const middle = bands.mid[i];
    const lower = bands.lower[i];
    if (upper === null || middle === null || lower === null || middle <= 0) continue;
    const value = (100 * (upper - lower)) / middle;
    result[i] = Number.isFinite(value) ? value : null;
  }
  return result;
}

export const bollingerBandWidth: IndicatorTemplate = {
  name: "BollingerBandWidth",
  shortName: "BB Width",
  precision: 2,
  calcParams: [20, 2],
  figures: [
    { key: "bandwidth", title: "Width: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
      return invalidSingle(dataList, "bandwidth");
    }
    const values = calculateBollingerBandWidth(closes(dataList), period, multiplier);
    return values.map((value) => ({ bandwidth: value }));
  },
};
