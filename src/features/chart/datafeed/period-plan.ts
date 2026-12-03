import type { CandleBucket } from "./candles";
import type { TerminalPeriod } from "./types";

/**
 * Shared timeframe planning for exchange adapters.
 *
 * The terminal never silently substitutes a different timeframe: every period
 * either maps to a venue-native candle interval or is built deterministically
 * by aggregating a documented native base interval whose length evenly divides
 * the target (so no base candle ever straddles a bucket boundary — both grids
 * are epoch/UTC aligned). Periods that cannot be represented exactly throw
 * {@link UnsupportedPeriodError} instead of falling back to a wrong interval.
 */
export class UnsupportedPeriodError extends Error {
  constructor(period: TerminalPeriod, source: string) {
    super(
      `${source} cannot represent period ${period.span} ${period.type}(s) exactly`,
    );
    this.name = "UnsupportedPeriodError";
  }
}

/** What a period fundamentally needs, independent of any venue. */
export type PeriodTarget =
  | { kind: "fixed"; minutes: number }
  | { kind: "week"; step: number }
  | { kind: "month"; step: number }
  | { kind: "year"; step: number };

function assertPositiveInteger(value: number, period: TerminalPeriod): void {
  if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
    throw new UnsupportedPeriodError(period, "terminal");
  }
}

/**
 * Reduce a period to its target shape. Positive integer calendar spans are
 * preserved as grouped calendar targets; non-integer/zero spans are rejected.
 * Grouped months/years are aggregated on true UTC calendar boundaries rather
 * than being approximated as fixed-width buckets.
 */
export function resolvePeriodTarget(period: TerminalPeriod): PeriodTarget {
  const { span, type } = period;
  switch (type) {
    case "minute":
    case "hour":
    case "day": {
      const unitMinutes = type === "minute" ? 1 : type === "hour" ? 60 : 1440;
      const minutes = span * unitMinutes;
      assertPositiveInteger(minutes, period);
      return { kind: "fixed", minutes };
    }
    case "week":
      assertPositiveInteger(span, period);
      return { kind: "week", step: span };
    case "month":
      assertPositiveInteger(span, period);
      return { kind: "month", step: span };
    case "year":
      assertPositiveInteger(span, period);
      return { kind: "year", step: span };
    default:
      throw new UnsupportedPeriodError(period, "terminal");
  }
}

export interface FixedBaseChoice {
  /** Native base interval in minutes to fetch/subscribe. */
  baseMinutes: number;
  /** Target minutes / base minutes; 1 means the venue natively serves the target. */
  factor: number;
}

/**
 * Pick the largest native fixed interval (in minutes) that exactly divides the
 * target. Every venue grid includes a 1-minute entry, so any positive integer
 * minute target is exactly representable; if the target itself is native the
 * factor is 1 and no aggregation happens.
 */
export function pickFixedBase(
  targetMinutes: number,
  nativeMinuteGrid: readonly number[],
): FixedBaseChoice {
  if (!Number.isInteger(targetMinutes) || targetMinutes <= 0) {
    throw new Error(`pickFixedBase requires a positive integer target, got ${targetMinutes}`);
  }
  const grid = [...nativeMinuteGrid].sort((a, b) => a - b);
  if (grid.length === 0) throw new Error("pickFixedBase requires a non-empty native grid");
  if (grid.includes(targetMinutes)) return { baseMinutes: targetMinutes, factor: 1 };

  for (let i = grid.length - 1; i >= 0; i -= 1) {
    const candidate = grid[i];
    if (candidate < targetMinutes && targetMinutes % candidate === 0) {
      return { baseMinutes: candidate, factor: targetMinutes / candidate };
    }
  }
  const smallest = grid[0];
  if (targetMinutes % smallest !== 0) {
    throw new Error(`native grid cannot exactly build ${targetMinutes} minutes`);
  }
  return { baseMinutes: smallest, factor: targetMinutes / smallest };
}

/** Fixed-aggregation bucket for a target that is not venue-native. */
export function fixedBucket(targetMinutes: number): CandleBucket {
  return { kind: "fixed", intervalMs: targetMinutes * 60_000 };
}

/**
 * Uniform shape every venue plan returns. `rest`/`ws` are venue-native base
 * interval identifiers in the venue's own format (minutes for Kraken, bar
 * strings for OKX, granularities for Bitget, ...) and always name an interval
 * the venue documents — never an invented one.
 */
export interface NativePeriodPlan<N> {
  /** Native base interval identifier for REST history requests. */
  rest: N;
  /** Native base interval identifier for websocket subscriptions. */
  ws: N;
  /** Milliseconds of one base candle; monthly bases use a 31-day upper bound. */
  baseMs: number;
  /**
   * Aggregation required to reach the requested period, or undefined when the
   * venue natively serves the exact period.
   */
  bucket?: CandleBucket;
}

const DAY_MS = 86_400_000;
const MONTH_BASE_MS = 31 * DAY_MS;

export interface CalendarSupport {
  /** Venue natively serves UTC calendar-month candles. */
  month: boolean;
}

/**
 * Resolve a calendar week/month/year target into base + bucket form.
 * Weeks are always native on every integrated venue (callers map their native
 * week identifier separately), so this helper only handles month/year.
 */
export function planCalendarTarget(
  target: { kind: "month" | "year"; step: number },
  support: CalendarSupport,
): { baseMinutes: number | "month"; baseMs: number; bucket?: CandleBucket } {
  const bucket = (unit: "month" | "year"): CandleBucket =>
    target.step === 1
      ? { kind: "calendar", unit }
      : { kind: "calendar", unit, step: target.step };

  if (target.kind === "month") {
    if (support.month && target.step === 1) {
      return { baseMinutes: "month", baseMs: MONTH_BASE_MS };
    }
    if (support.month) {
      return {
        baseMinutes: "month",
        baseMs: MONTH_BASE_MS,
        bucket: bucket("month"),
      };
    }
    // No native month: build exact UTC calendar month groups from daily candles.
    return {
      baseMinutes: 1440,
      baseMs: DAY_MS,
      bucket: bucket("month"),
    };
  }
  // Years are native nowhere: aggregate the venue's monthly candles when it
  // has them, otherwise daily candles, into exact UTC calendar-year groups.
  if (support.month) {
    return {
      baseMinutes: "month",
      baseMs: MONTH_BASE_MS,
      bucket: bucket("year"),
    };
  }
  return {
    baseMinutes: 1440,
    baseMs: DAY_MS,
    bucket: bucket("year"),
  };
}

/** Calendar bucket used to construct grouped weeks from a native 1-week base. */
export function multiWeekBucket(step: number): CandleBucket | undefined {
  return step === 1 ? undefined : { kind: "calendar", unit: "week", step };
}
