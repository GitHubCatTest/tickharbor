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
  rmaNullable,
  type NullableSeries,
} from "./indicatorUtils";

function invalidSingle(dataList: KLineData[], key: string): Record<string, number | null>[] {
  return nullResult(dataList.length, [key]);
}

/** Wilder ATR: true range smoothed by RMA/Wilder's moving average. */
export function calculateAtr(
  high: number[],
  low: number[],
  close: number[],
  period: number,
): NullableSeries {
  assertSameLength("ATR", high, low, close);
  if (!isPositiveInteger(period)) return new Array(close.length).fill(null);
  return TA.atr(high, low, close, period);
}

export const atr: IndicatorTemplate = {
  name: "ATR",
  shortName: "ATR",
  precision: 4,
  calcParams: [14],
  figures: [{ key: "atr", title: "ATR: ", type: "line", styles: () => ({ color: "#FF6D00" }) }],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) return invalidSingle(dataList, "atr");
    const values = calculateAtr(highs(dataList), lows(dataList), closes(dataList), period);
    return values.map((value) => ({ atr: value }));
  },
};

export interface AdxDmiResult {
  adx: NullableSeries;
  plusDi: NullableSeries;
  minusDi: NullableSeries;
}

/**
 * Wilder's directional movement system. +DM/-DM and TR are measured from
 * bar-to-bar changes, Wilder-smoothed over `dmiPeriod`; DX is
 * 100*|+DI−−DI|/(+DI+−DI), and ADX is a Wilder average of DX over
 * `adxPeriod`. Reference:
 * https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/dmi
 */
export function calculateAdxDmi(
  high: number[],
  low: number[],
  close: number[],
  dmiPeriod: number,
  adxPeriod: number,
): AdxDmiResult {
  assertSameLength("ADX/DMI", high, low, close);
  const length = close.length;
  const result: AdxDmiResult = {
    adx: new Array(length).fill(null),
    plusDi: new Array(length).fill(null),
    minusDi: new Array(length).fill(null),
  };
  if (!isPositiveInteger(dmiPeriod) || !isPositiveInteger(adxPeriod)) return result;

  const trueRange: number[] = new Array(length).fill(NaN);
  const plusDm: number[] = new Array(length).fill(NaN);
  const minusDm: number[] = new Array(length).fill(NaN);
  for (let i = 1; i < length; i++) {
    const upMove = high[i] - high[i - 1];
    const downMove = low[i - 1] - low[i];
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    trueRange[i] = Math.max(
      high[i] - low[i],
      Math.abs(high[i] - close[i - 1]),
      Math.abs(low[i] - close[i - 1]),
    );
  }

  const smoothTr = rmaNullable(trueRange, dmiPeriod);
  const smoothPlus = rmaNullable(plusDm, dmiPeriod);
  const smoothMinus = rmaNullable(minusDm, dmiPeriod);
  const dx: NullableSeries = new Array(length).fill(null);

  for (let i = 0; i < length; i++) {
    if (smoothTr[i] !== null && smoothTr[i] !== 0) {
      result.plusDi[i] = (100 * smoothPlus[i]!) / smoothTr[i]!;
      result.minusDi[i] = (100 * smoothMinus[i]!) / smoothTr[i]!;
      const sum = result.plusDi[i]! + result.minusDi[i]!;
      if (sum !== 0) {
        dx[i] = (100 * Math.abs(result.plusDi[i]! - result.minusDi[i]!)) / sum;
      }
    }
  }

  result.adx = rmaNullable(dx, adxPeriod);
  return result;
}

export const adxDmi: IndicatorTemplate = {
  name: "ADX_DMI",
  shortName: "ADX/DMI",
  precision: 2,
  calcParams: [14, 14],
  figures: [
    { key: "adx", title: "ADX: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "plusDi", title: "+DI: ", type: "line", styles: () => ({ color: "#26A69A" }) },
    { key: "minusDi", title: "-DI: ", type: "line", styles: () => ({ color: "#EF5350" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [dmiPeriod, adxPeriod] = indicator.calcParams as number[];
    if (!isPositiveInteger(dmiPeriod) || !isPositiveInteger(adxPeriod)) {
      return nullResult(dataList.length, ["adx", "plusDi", "minusDi"]);
    }
    const values = calculateAdxDmi(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      dmiPeriod,
      adxPeriod,
    );
    return dataList.map((_, index) => ({
      adx: values.adx[index],
      plusDi: values.plusDi[index],
      minusDi: values.minusDi[index],
    }));
  },
};

/**
 * Aroon uses windows of period+1 bars so the oldest admissible extreme is
 * exactly `period` bars old: up/down = 100*(period-age)/period. Ties resolve
 * to the most recent extreme. Reference:
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/aroon
 */
export function calculateAroon(
  high: number[],
  low: number[],
  period: number,
): { up: NullableSeries; down: NullableSeries; oscillator: NullableSeries } {
  assertSameLength("Aroon", high, low);
  const length = high.length;
  const up: NullableSeries = new Array(length).fill(null);
  const down: NullableSeries = new Array(length).fill(null);
  const oscillator: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period)) return { up, down, oscillator };

  for (let i = period; i < length; i++) {
    const start = i - period;
    let valid = true;
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = start; j <= i; j++) {
      if (!Number.isFinite(high[j]) || !Number.isFinite(low[j])) {
        valid = false;
        break;
      }
      highest = Math.max(highest, high[j]);
      lowest = Math.min(lowest, low[j]);
    }
    if (!valid) continue;

    let highAge = 0;
    for (let j = i; j >= start; j--) {
      if (high[j] === highest) {
        highAge = i - j;
        break;
      }
    }
    let lowAge = 0;
    for (let j = i; j >= start; j--) {
      if (low[j] === lowest) {
        lowAge = i - j;
        break;
      }
    }

    up[i] = (100 * (period - highAge)) / period;
    down[i] = (100 * (period - lowAge)) / period;
    oscillator[i] = up[i]! - down[i]!;
  }
  return { up, down, oscillator };
}

export const aroon: IndicatorTemplate = {
  name: "Aroon",
  shortName: "Aroon",
  precision: 2,
  calcParams: [14],
  minValue: -100,
  maxValue: 100,
  figures: [
    { key: "up", title: "Up: ", type: "line", styles: () => ({ color: "#26A69A" }) },
    { key: "down", title: "Down: ", type: "line", styles: () => ({ color: "#EF5350" }) },
    { key: "oscillator", title: "Osc: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const period = indicator.calcParams[0];
    if (!isPositiveInteger(period)) {
      return nullResult(dataList.length, ["up", "down", "oscillator"]);
    }
    const values = calculateAroon(highs(dataList), lows(dataList), period);
    return dataList.map((_, index) => ({
      up: values.up[index],
      down: values.down[index],
      oscillator: values.oscillator[index],
    }));
  },
};

export interface AtrTrailingStopResult {
  stop: NullableSeries;
  /** +1 while trailing below price in a long state, -1 while trailing above. */
  direction: (number | null)[];
}

/**
 * A close-anchored trailing ATR stop. Candidate stops are close ∓
 * multiplier*ATR; the long candidate may only ratchet upward while the prior
 * close remains above the prior stop, and the short candidate may only
 * ratchet downward symmetrically. A close through the active candidate flips
 * state. This is an explicit, deterministic variant of the widely used
 * close-based ATR trailing-stop construction.
 */
export function calculateAtrTrailingStop(
  high: number[],
  low: number[],
  close: number[],
  period: number,
  multiplier: number,
): AtrTrailingStopResult {
  assertSameLength("ATR trailing stop", high, low, close);
  const length = close.length;
  const stop: NullableSeries = new Array(length).fill(null);
  const direction: (number | null)[] = new Array(length).fill(null);
  if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
    return { stop, direction };
  }

  const atrValues = TA.atr(high, low, close, period);
  let longStop: number | null = null;
  let shortStop: number | null = null;
  let trend = 1;

  for (let i = 0; i < length; i++) {
    const currentAtr = atrValues[i];
    if (currentAtr === null || !Number.isFinite(close[i])) {
      longStop = null;
      shortStop = null;
      continue;
    }

    const basicLong = close[i] - multiplier * currentAtr;
    const basicShort = close[i] + multiplier * currentAtr;
    if (longStop === null || shortStop === null) {
      longStop = basicLong;
      shortStop = basicShort;
      trend = i > 0 && close[i] < close[i - 1] ? -1 : 1;
    } else {
      const previousClose = close[i - 1];
      longStop =
        previousClose > longStop ? Math.max(basicLong, longStop) : basicLong;
      shortStop =
        previousClose < shortStop ? Math.min(basicShort, shortStop) : basicShort;

      if (trend === 1 && close[i] < longStop) trend = -1;
      else if (trend === -1 && close[i] > shortStop) trend = 1;
    }

    direction[i] = trend;
    stop[i] = trend === 1 ? longStop : shortStop;
  }
  return { stop, direction };
}

export const atrTrailingStop: IndicatorTemplate = {
  name: "ATRTrailingStop",
  shortName: "ATR Stop",
  series: "price",
  calcParams: [14, 3],
  figures: [
    {
      key: "stop",
      title: "Stop: ",
      type: "line",
      styles: (data: any) => ({
        color: (data.current?.direction ?? 1) === 1 ? "#26A69A" : "#EF5350",
      }),
    },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
      return nullResult(dataList.length, ["stop", "direction"]);
    }
    const values = calculateAtrTrailingStop(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      period,
      multiplier,
    );
    return dataList.map((_, index) => ({
      stop: values.stop[index],
      direction: values.direction[index],
    }));
  },
};

/**
 * SMA-centered ATR bands: middle = SMA(close, period), upper/lower =
 * middle ± multiplier*ATR(period). This is the common moving-average
 * envelope form of ATR bands (distinct from Keltner's EMA basis).
 */
export function calculateAtrBands(
  high: number[],
  low: number[],
  close: number[],
  period: number,
  multiplier: number,
): { upper: NullableSeries; middle: NullableSeries; lower: NullableSeries } {
  assertSameLength("ATR bands", high, low, close);
  const length = close.length;
  const upper: NullableSeries = new Array(length).fill(null);
  const middle: NullableSeries = new Array(length).fill(null);
  const lower: NullableSeries = new Array(length).fill(null);
  if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
    return { upper, middle, lower };
  }

  const basis = TA.sma(close, period);
  const atrValues = TA.atr(high, low, close, period);
  for (let i = 0; i < length; i++) {
    if (basis[i] !== null && atrValues[i] !== null) {
      middle[i] = basis[i];
      upper[i] = basis[i]! + multiplier * atrValues[i]!;
      lower[i] = basis[i]! - multiplier * atrValues[i]!;
    }
  }
  return { upper, middle, lower };
}

export const atrBands: IndicatorTemplate = {
  name: "ATRBands",
  shortName: "ATR Bands",
  series: "price",
  calcParams: [14, 2],
  figures: [
    { key: "upper", title: "Upper: ", type: "line", styles: () => ({ color: "#2962FF" }) },
    { key: "middle", title: "Middle: ", type: "line", styles: () => ({ color: "#FF6D00" }) },
    { key: "lower", title: "Lower: ", type: "line", styles: () => ({ color: "#2962FF" }) },
  ],
  calc: (dataList: KLineData[], indicator: Indicator) => {
    const [period, multiplier] = indicator.calcParams as number[];
    if (!isPositiveInteger(period) || !isPositiveFiniteNumber(multiplier)) {
      return nullResult(dataList.length, ["upper", "middle", "lower"]);
    }
    const values = calculateAtrBands(
      highs(dataList),
      lows(dataList),
      closes(dataList),
      period,
      multiplier,
    );
    return dataList.map((_, index) => ({
      upper: values.upper[index],
      middle: values.middle[index],
      lower: values.lower[index],
    }));
  },
};
