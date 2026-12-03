import type {
  BacktestSideMetrics,
  BacktestTrade,
  EquityCurvePoint,
  MonthlyReturnEntry,
} from "./types";

const EPSILON = 1e-12;
/** Mean length of a calendar year in milliseconds (365.25 days). */
export const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

function round(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 1e10) / 1e10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Median spacing between consecutive timestamps, robust to a few irregular
 * or missing bars. Returns `null` when fewer than two timestamps exist or
 * the spacing is non-positive/non-finite.
 */
export function inferBarSpacingMs(timestamps: readonly number[]): number | null {
  if (timestamps.length < 2) return null;
  const spacings: number[] = [];
  for (let index = 1; index < timestamps.length; index += 1) {
    const spacing = timestamps[index] - timestamps[index - 1];
    if (Number.isFinite(spacing) && spacing > 0) spacings.push(spacing);
  }
  if (spacings.length === 0) return null;
  spacings.sort((left, right) => left - right);
  const middle = Math.floor(spacings.length / 2);
  return spacings.length % 2 === 1
    ? spacings[middle]
    : (spacings[middle - 1] + spacings[middle]) / 2;
}

/**
 * Simple per-bar equity returns. Returns whose previous equity is
 * non-positive are skipped because a sign change in the denominator would
 * invert their meaning; this keeps the statistic deterministic and honest
 * for contract-style accounts that can dip to or below zero.
 */
export function computeEquityReturns(
  equityCurve: readonly EquityCurvePoint[],
): number[] {
  const returns: number[] = [];
  for (let index = 1; index < equityCurve.length; index += 1) {
    const previous = equityCurve[index - 1].equity;
    const current = equityCurve[index].equity;
    if (!Number.isFinite(previous) || !Number.isFinite(current)) continue;
    if (previous <= 0) continue;
    returns.push((current - previous) / previous);
  }
  return returns;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Annualized Sharpe ratio with a zero risk-free rate. Uses the sample
 * standard deviation (n-1). Returns `null` when fewer than two returns
 * exist or the ratio is undefined (zero mean and zero variance); returns
 * signed infinity when variance is zero but the mean is not.
 */
export function computeSharpeRatio(
  returns: readonly number[],
  periodsPerYear: number,
): number | null {
  if (returns.length < 2) return null;
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) return null;
  const avg = mean(returns);
  const variance =
    returns.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (returns.length - 1);
  const std = Math.sqrt(variance);
  if (std <= EPSILON) {
    if (Math.abs(avg) <= EPSILON) return null;
    return avg > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  }
  return round((avg / std) * Math.sqrt(periodsPerYear));
}

/**
 * Annualized Sortino ratio against a target return of zero. Downside
 * deviation is the root-mean-square of negative returns over all periods
 * (positive periods contribute zero), matching the common trading-desk
 * convention. Null/infinity conventions mirror `computeSharpeRatio`.
 */
export function computeSortinoRatio(
  returns: readonly number[],
  periodsPerYear: number,
): number | null {
  if (returns.length < 2) return null;
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) return null;
  const avg = mean(returns);
  const downsideSquares =
    returns.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / returns.length;
  const downsideDeviation = Math.sqrt(downsideSquares);
  if (downsideDeviation <= EPSILON) {
    if (Math.abs(avg) <= EPSILON) return null;
    return avg > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  }
  return round((avg / downsideDeviation) * Math.sqrt(periodsPerYear));
}

/**
 * Compound annual growth rate in percent. `null` when the time span is not
 * positive or final equity is non-positive (geometric growth undefined).
 */
export function computeCagrPct(
  initialEquity: number,
  finalEquity: number,
  spanMs: number,
): number | null {
  if (!(spanMs > 0) || !Number.isFinite(spanMs)) return null;
  if (!(initialEquity > 0) || !(finalEquity > 0)) return null;
  const years = spanMs / MS_PER_YEAR;
  if (!(years > 0)) return null;
  return round((Math.pow(finalEquity / initialEquity, 1 / years) - 1) * 100);
}

/**
 * CAGR divided by max drawdown percent; see `BacktestMetrics.calmarRatio`.
 * Explosive annualization of very short spans can produce infinite CAGR;
 * that infinity propagates rather than hiding, because the underlying
 * geometric math genuinely diverges there. Only NaN/null are undefined.
 */
export function computeCalmarRatio(
  cagrPct: number | null,
  maxDrawdownPct: number,
): number | null {
  if (cagrPct == null || Number.isNaN(cagrPct)) return null;
  if (!(maxDrawdownPct > 0)) {
    if (Math.abs(cagrPct) <= EPSILON) return null;
    return cagrPct > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  }
  return round(cagrPct / maxDrawdownPct);
}

export interface DrawdownDuration {
  readonly bars: number;
  readonly ms: number;
}

/**
 * Longest underwater episode: the span from the last peak-setting bar
 * before equity drops below its running peak until the bar where a new peak
 * is set (exclusive), or the end of the curve when it never recovers.
 * Measured both in bars and in milliseconds of candle timestamps.
 */
export function computeLongestDrawdownDuration(
  equityCurve: readonly EquityCurvePoint[],
  initialCash: number,
): DrawdownDuration {
  let peak = initialCash;
  let peakIndex = 0;
  let peakTimestamp = equityCurve[0]?.timestamp ?? 0;
  let bestBars = 0;
  let bestMs = 0;

  for (let index = 0; index < equityCurve.length; index += 1) {
    const point = equityCurve[index];
    if (point.equity >= peak) {
      peak = point.equity;
      peakIndex = index;
      peakTimestamp = point.timestamp;
      continue;
    }
    const bars = index - peakIndex;
    const ms = point.timestamp - peakTimestamp;
    if (bars > bestBars || (bars === bestBars && ms > bestMs)) {
      bestBars = bars;
      bestMs = ms;
    }
  }
  return { bars: bestBars, ms: Math.max(0, bestMs) };
}

export interface ConsecutiveStats {
  readonly maxWins: number;
  readonly maxLosses: number;
}

/**
 * Longest consecutive win/loss runs in trade order. A breakeven trade
 * (net PnL of exactly zero) resets both runs because it is neither a win
 * nor a loss.
 */
export function computeConsecutiveStats(
  trades: readonly BacktestTrade[],
): ConsecutiveStats {
  let currentWins = 0;
  let currentLosses = 0;
  let maxWins = 0;
  let maxLosses = 0;
  for (const trade of trades) {
    if (trade.netPnl > 0) {
      currentWins += 1;
      currentLosses = 0;
    } else if (trade.netPnl < 0) {
      currentLosses += 1;
      currentWins = 0;
    } else {
      currentWins = 0;
      currentLosses = 0;
    }
    maxWins = Math.max(maxWins, currentWins);
    maxLosses = Math.max(maxLosses, currentLosses);
  }
  return { maxWins, maxLosses };
}

/** Aggregate closed-trade statistics for one side (or for all trades). */
export function computeSideMetrics(trades: readonly BacktestTrade[]): BacktestSideMetrics {
  const winning = trades.filter((trade) => trade.netPnl > 0);
  const losing = trades.filter((trade) => trade.netPnl < 0);
  const grossProfit = round(winning.reduce((sum, trade) => sum + trade.netPnl, 0));
  const grossLoss = round(Math.abs(losing.reduce((sum, trade) => sum + trade.netPnl, 0)));
  return {
    trades: trades.length,
    winningTrades: winning.length,
    losingTrades: losing.length,
    winRate: trades.length > 0 ? (winning.length / trades.length) * 100 : 0,
    netPnl: round(trades.reduce((sum, trade) => sum + trade.netPnl, 0)),
    grossProfit,
    grossLoss,
    profitFactor:
      grossLoss > EPSILON
        ? grossProfit / grossLoss
        : grossProfit > EPSILON
          ? Number.POSITIVE_INFINITY
          : 0,
  };
}

/**
 * Time-weighted share of the candle span with an open position, 0..100.
 * An inter-bar interval counts as exposed when the position is open at the
 * interval's first point. By construction nothing can be measured past the
 * final bar, so exposure on the last bar alone contributes nothing.
 */
export function computeTimeInMarketPct(
  equityCurve: readonly EquityCurvePoint[],
): number {
  if (equityCurve.length < 2) return 0;
  const first = equityCurve[0].timestamp;
  const last = equityCurve[equityCurve.length - 1].timestamp;
  const span = last - first;
  if (!(span > 0)) return 0;
  let exposedMs = 0;
  for (let index = 0; index < equityCurve.length - 1; index += 1) {
    if (equityCurve[index].positionQuantity !== 0) {
      exposedMs += equityCurve[index + 1].timestamp - equityCurve[index].timestamp;
    }
  }
  return round((exposedMs / span) * 100);
}

/**
 * UTC calendar-month returns. The first month is measured from initial
 * cash; later months are measured from the previous present month's closing
 * equity. Months without curve points are omitted (never zero-filled), so
 * sparse series stay honest. Grouping uses UTC exclusively so results are
 * identical regardless of the machine timezone.
 */
export function computeMonthlyReturns(
  equityCurve: readonly EquityCurvePoint[],
  initialCash: number,
): MonthlyReturnEntry[] {
  if (equityCurve.length < 2) return [];

  const buckets = new Map<string, { year: number; month: number; endEquity: number }>();
  const order: string[] = [];
  for (const point of equityCurve) {
    const date = new Date(point.timestamp);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (!buckets.has(key)) {
      buckets.set(key, { year, month, endEquity: point.equity });
      order.push(key);
    }
    buckets.get(key)!.endEquity = point.equity;
  }

  const entries: MonthlyReturnEntry[] = [];
  let previousEquity = initialCash;
  for (const key of order) {
    const bucket = buckets.get(key)!;
    const startEquity = previousEquity;
    entries.push({
      year: bucket.year,
      month: bucket.month,
      endEquity: round(bucket.endEquity),
      returnPct:
        startEquity > 0
          ? round(((bucket.endEquity - startEquity) / startEquity) * 100)
          : null,
    });
    previousEquity = bucket.endEquity;
  }
  return entries;
}

/** Passive buy-and-hold return percent, first close to last close. */
export function computeBuyHoldReturnPct(
  firstClose: number,
  lastClose: number,
): number {
  if (!(firstClose > 0)) return 0;
  return round(((lastClose - firstClose) / firstClose) * 100);
}
