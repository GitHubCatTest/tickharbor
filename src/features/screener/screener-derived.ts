import type { ScreenerNumericFilterField, ScreenerTicker } from "./types";

export interface ScreenerDerivedValues {
  /** Absolute 24h price move inferred from the current price and percent move. */
  changeAbs: number | null;
  /** Quote-currency turnover; uses venue-reported turnover before estimation. */
  volumeValue: number | null;
  /** 24h high-low span as a percentage of the 24h low. */
  rangePercent: number | null;
  /** Signed distance from price to the 24h high, usually zero or negative. */
  distanceFromHigh: number | null;
  /** Signed distance from price to the 24h low, usually zero or positive. */
  distanceFromLow: number | null;
  /** Log high/low range in percent; a coarse single-session volatility proxy. */
  volatilityProxy: number | null;
}

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function deriveScreenerValues(row: ScreenerTicker): ScreenerDerivedValues {
  const denominator = 1 + row.changePercent / 100;
  const changeAbs =
    finitePositive(row.price) && Number.isFinite(row.changePercent) && denominator !== 0
      ? row.price - row.price / denominator
      : null;

  const volumeValue = Number.isFinite(row.quoteVolume)
    ? (row.quoteVolume as number)
    : Number.isFinite(row.volume) && Number.isFinite(row.price)
      ? row.volume * row.price
      : null;

  const validRange =
    finitePositive(row.high) &&
    finitePositive(row.low) &&
    row.high >= row.low;
  const rangePercent = validRange ? ((row.high - row.low) / row.low) * 100 : null;

  const distanceFromHigh =
    finitePositive(row.price) && finitePositive(row.high)
      ? (row.price / row.high - 1) * 100
      : null;
  const distanceFromLow =
    finitePositive(row.price) && finitePositive(row.low)
      ? (row.price / row.low - 1) * 100
      : null;
  const volatilityProxy = validRange ? Math.log(row.high / row.low) * 100 : null;

  return {
    changeAbs,
    volumeValue,
    rangePercent,
    distanceFromHigh,
    distanceFromLow,
    volatilityProxy,
  };
}

export function screenerMetricValue(
  row: ScreenerTicker,
  field: ScreenerNumericFilterField,
): number | null {
  switch (field) {
    case "price":
      return Number.isFinite(row.price) ? row.price : null;
    case "change":
      return Number.isFinite(row.changePercent) ? row.changePercent : null;
    case "volume":
      return Number.isFinite(row.volume) ? row.volume : null;
    case "high":
      return Number.isFinite(row.high) ? row.high : null;
    case "low":
      return Number.isFinite(row.low) ? row.low : null;
    case "changeAbs":
      return deriveScreenerValues(row).changeAbs;
    case "volumeValue":
      return deriveScreenerValues(row).volumeValue;
    case "rangePercent":
      return deriveScreenerValues(row).rangePercent;
    case "distanceFromHigh":
      return deriveScreenerValues(row).distanceFromHigh;
    case "distanceFromLow":
      return deriveScreenerValues(row).distanceFromLow;
    case "volatilityProxy":
      return deriveScreenerValues(row).volatilityProxy;
  }
}
