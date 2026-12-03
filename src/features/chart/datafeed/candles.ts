import type { KLineData, TerminalPeriod } from "./types";

/** Approximate duration, used only to size REST lookback windows. */
export function approximatePeriodMs(period: TerminalPeriod): number {
  const unit: Record<string, number> = {
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 604_800_000,
    month: 31 * 86_400_000,
    year: 366 * 86_400_000,
  };
  return (unit[period.type] ?? 86_400_000) * period.span;
}

function finiteCandle(candle: KLineData): boolean {
  return (
    Number.isFinite(Number(candle.timestamp)) &&
    Number.isFinite(candle.open) &&
    Number.isFinite(candle.high) &&
    Number.isFinite(candle.low) &&
    Number.isFinite(candle.close)
  );
}


/** Apply the Datafeed time window: inclusive `from` (when positive), exclusive `to`. */
export function filterCandleWindow(
  candles: KLineData[],
  from: number,
  to: number,
): KLineData[] {
  return candles.filter(
    (bar) => bar.timestamp < to && (from <= 0 || bar.timestamp >= from),
  );
}

/**
 * Enforce the Datafeed loader contract: ascending timestamps with at most one
 * bar per timestamp. Later duplicates win because exchange websocket/retry
 * payloads sometimes carry a fresher correction for the same candle.
 */
export function sortAndDedupeCandles(candles: KLineData[]): KLineData[] {
  const byTimestamp = new Map<number, KLineData>();
  for (const candle of candles) {
    if (!finiteCandle(candle)) continue;
    byTimestamp.set(Number(candle.timestamp), {
      ...candle,
      timestamp: Number(candle.timestamp),
    });
  }
  return [...byTimestamp.values()].sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Aggregation target for client-side candle construction.
 *
 * - `fixed`: epoch-aligned fixed-width buckets (minutes/hours/days). Correct
 *   whenever the base candle interval evenly divides `intervalMs`, because
 *   exchange base candles are themselves epoch-aligned.
 * - `calendar`: UTC calendar weeks, months, or years, optionally grouped in
 *   multi-unit steps (`2W`, `3M`, `2Y`, ...). Their lengths vary — or, for
 *   multi-week buckets, must remain Monday-aligned — so they cannot be
 *   represented safely as simple epoch-fixed millisecond intervals.
 */
export type CandleBucket =
  | { kind: "fixed"; intervalMs: number }
  | { kind: "calendar"; unit: "week" | "month" | "year"; step?: number };

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
// A Monday epoch anchor. Multi-week buckets phase-align to Mondays rather
// than to Thursday 1970-01-01, which a naive millisecond modulus would use.
const UTC_MONDAY_EPOCH_MS = Date.UTC(1970, 0, 5);

function calendarStep(bucket: Extract<CandleBucket, { kind: "calendar" }>): number {
  return Number.isInteger(bucket.step) && (bucket.step as number) > 0
    ? (bucket.step as number)
    : 1;
}

function utcMonthStart(monthIndex: number): number {
  const year = Math.floor(monthIndex / 12);
  const month = monthIndex - year * 12;
  return Date.UTC(year, month, 1);
}

function utcWeekStartMs(timestamp: number): number {
  const date = new Date(timestamp);
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  return midnight - mondayOffset * DAY_MS;
}

/** Start timestamp of the bucket containing `timestamp`. */
export function bucketStartMs(bucket: CandleBucket, timestamp: number): number {
  if (bucket.kind === "fixed") {
    return Math.floor(timestamp / bucket.intervalMs) * bucket.intervalMs;
  }
  const step = calendarStep(bucket);
  const date = new Date(timestamp);
  if (bucket.unit === "week") {
    const weekStart = utcWeekStartMs(timestamp);
    const stepMs = step * WEEK_MS;
    return UTC_MONDAY_EPOCH_MS + Math.floor((weekStart - UTC_MONDAY_EPOCH_MS) / stepMs) * stepMs;
  }
  if (bucket.unit === "month") {
    const monthIndex = date.getUTCFullYear() * 12 + date.getUTCMonth();
    return utcMonthStart(Math.floor(monthIndex / step) * step);
  }
  return Date.UTC(Math.floor(date.getUTCFullYear() / step) * step, 0, 1);
}

/** End (exclusive) of the bucket containing `timestamp`. */
export function bucketEndMs(bucket: CandleBucket, timestamp: number): number {
  if (bucket.kind === "fixed") {
    return bucketStartMs(bucket, timestamp) + bucket.intervalMs;
  }
  const step = calendarStep(bucket);
  const start = bucketStartMs(bucket, timestamp);
  if (bucket.unit === "week") return start + step * WEEK_MS;
  if (bucket.unit === "month") {
    const startDate = new Date(start);
    const monthIndex = startDate.getUTCFullYear() * 12 + startDate.getUTCMonth() + step;
    return utcMonthStart(monthIndex);
  }
  return Date.UTC(new Date(start).getUTCFullYear() + step, 0, 1);
}

/**
 * Expand an exclusive upper window bound up to the end of the bucket
 * containing its last included timestamp. Without this, a window ending
 * mid-bucket would aggregate only the base candles before `to` and silently
 * emit a partial final candle. When `to` is exactly bucket-aligned this is a
 * no-op, so contiguous pagination windows never over-fetch.
 */
export function expandToForBucket(bucket: CandleBucket | undefined, to: number): number {
  if (!bucket || to <= 0) return to;
  return bucketEndMs(bucket, to - 1);
}

/**
 * Compute a bucket-aligned lower bound for a row-limit-anchored history
 * window. Exchanges size unbounded (`from=0`) responses by row count, which
 * would start the window mid-bucket and silently make the oldest aggregated
 * candle partial. Aligning the start down to the bucket boundary — with one
 * bucket of row slack so end-anchored venues never truncate the newest rows —
 * keeps every emitted aggregate complete (except genuine listing-start
 * partials, which are the correct representation of available data).
 */
export function alignedLookbackStartMs(
  bucket: CandleBucket,
  baseMs: number,
  maxRows: number,
  endMs: number,
): number {
  const slackRows = Math.max(1, maxRows - partsPerBucketBound(bucket, baseMs));
  const earliest = endMs - slackRows * baseMs;
  return Math.max(0, bucketStartMs(bucket, earliest));
}

/** Stable cache/log key for a bucket specification. */
export function bucketKey(bucket: CandleBucket): string {
  if (bucket.kind === "fixed") return `fixed:${bucket.intervalMs}`;
  const step = calendarStep(bucket);
  return step === 1 ? `calendar:${bucket.unit}` : `calendar:${bucket.unit}:${step}`;
}

/**
 * Upper bound on how many base candles of `baseMs` fall inside one bucket.
 * Used to size base-candle seed caches; calendar units use their longest
 * possible length.
 */
export function partsPerBucketBound(bucket: CandleBucket, baseMs: number): number {
  if (bucket.kind === "fixed") {
    return Math.max(1, Math.ceil(bucket.intervalMs / baseMs));
  }
  const unitLongestMs =
    bucket.unit === "week" ? WEEK_MS : bucket.unit === "month" ? 31 * DAY_MS : 366 * DAY_MS;
  return Math.max(1, Math.ceil((unitLongestMs * calendarStep(bucket)) / baseMs));
}

/**
 * Expand an inclusive lower window bound down to the start of the bucket that
 * contains it. Aggregating base candles fetched only from `from` onward would
 * silently produce a wrong first candle (missing its earlier parts), so REST
 * windows must be widened before fetching and re-tightened after aggregation.
 */
export function expandFromForBucket(bucket: CandleBucket | undefined, from: number): number {
  if (!bucket || from <= 0) return from;
  return bucketStartMs(bucket, from);
}

/**
 * Merge freshly fetched base candles into a small seed cache used to prime
 * live aggregators. Keeps only the newest `keep` candles: enough to seed the
 * in-progress bucket, without letting forward-pagination responses overwrite
 * fresher seeds or grow the cache for every scrolled window.
 */
export function mergeBaseCandleCache(
  cache: Map<string, KLineData[]>,
  key: string,
  candles: KLineData[],
  keep: number,
): void {
  const merged = sortAndDedupeCandles([...(cache.get(key) ?? []), ...candles]);
  cache.set(key, merged.slice(-Math.max(1, keep)));
}

function aggregateParts(parts: KLineData[], timestamp: number): KLineData | null {
  const ordered = sortAndDedupeCandles(parts);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  if (!first || !last) return null;

  let volume: number | undefined;
  let turnover: number | undefined;
  let high = -Infinity;
  let low = Infinity;
  for (const part of ordered) {
    high = Math.max(high, part.high);
    low = Math.min(low, part.low);
    if (typeof part.volume === "number" && Number.isFinite(part.volume)) {
      volume = (volume ?? 0) + part.volume;
    }
    if (typeof part.turnover === "number" && Number.isFinite(part.turnover)) {
      turnover = (turnover ?? 0) + part.turnover;
    }
  }

  return {
    timestamp,
    open: first.open,
    high,
    low,
    close: last.close,
    ...(volume !== undefined ? { volume } : {}),
    ...(turnover !== undefined ? { turnover } : {}),
  };
}

/** Aggregate ascending candles into the given bucket grid. */
export function aggregateCandlesByBucket(
  candles: KLineData[],
  bucket: CandleBucket,
): KLineData[] {
  const out: KLineData[] = [];
  let current = -1;
  let parts: KLineData[] = [];

  const flush = () => {
    const aggregated = aggregateParts(parts, current);
    if (aggregated) out.push(aggregated);
    parts = [];
  };

  for (const candle of sortAndDedupeCandles(candles)) {
    const nextBucket = bucketStartMs(bucket, candle.timestamp);
    if (current !== nextBucket) {
      if (parts.length > 0) flush();
      current = nextBucket;
    }
    parts.push(candle);
  }
  if (parts.length > 0) flush();
  return out;
}

/** Aggregate ascending candles into a fixed millisecond interval. */
export function aggregateCandles(
  candles: KLineData[],
  intervalMs: number,
): KLineData[] {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error("aggregateCandles requires a positive interval");
  }
  return aggregateCandlesByBucket(candles, { kind: "fixed", intervalMs });
}

/**
 * Incremental bucket aggregator for websocket base candles. Repeating updates
 * for the same base candle replace that candle rather than adding its volume
 * again, which is essential because kline streams publish partial bars.
 *
 * The aggregator never fabricates history: when a stream starts mid-bucket
 * without a seed, the incomplete bucket is suppressed (the chart keeps its
 * REST-loaded candle) until a bucket boundary is crossed or the aggregator is
 * seeded with the missing earlier parts.
 */
export class CandleAggregator {
  private bucketStart = -1;
  private bucketComplete = false;
  private readonly parts = new Map<number, KLineData>();

  constructor(private readonly bucket: CandleBucket) {
    if (bucket.kind === "fixed" && (!Number.isFinite(bucket.intervalMs) || bucket.intervalMs <= 0)) {
      throw new Error("CandleAggregator requires a positive interval");
    }
  }

  /**
   * Seed already-loaded base candles without emitting anything. Live partial
   * bars replace their seeded counterparts, while completed earlier parts keep
   * the aggregate's open/high/low/volume correct.
   */
  seed(candles: KLineData[]): void {
    this.reset();
    for (const candle of sortAndDedupeCandles(candles)) {
      const timestamp = Number(candle.timestamp);
      const bucketStart = bucketStartMs(this.bucket, timestamp);
      if (bucketStart !== this.bucketStart) {
        this.bucketStart = bucketStart;
        this.parts.clear();
        this.bucketComplete = timestamp === bucketStart;
      }
      this.parts.set(timestamp, { ...candle, timestamp });
    }
  }

  push(candle: KLineData): KLineData | null {
    if (!finiteCandle(candle)) return null;
    const timestamp = Number(candle.timestamp);
    const bucketStart = bucketStartMs(this.bucket, timestamp);
    if (bucketStart !== this.bucketStart) {
      this.bucketStart = bucketStart;
      this.parts.clear();
      // A stream that starts mid-aggregate knows only the current base candle.
      // Suppress that incomplete bucket rather than overwriting a correct REST
      // candle; the next boundary is guaranteed to be complete.
      this.bucketComplete = timestamp === bucketStart;
    }
    this.parts.set(timestamp, { ...candle, timestamp });
    if (!this.bucketComplete) return null;
    return aggregateParts([...this.parts.values()], bucketStart);
  }

  reset(): void {
    this.bucketStart = -1;
    this.bucketComplete = false;
    this.parts.clear();
  }
}

/** Backwards-compatible fixed-interval specialization of {@link CandleAggregator}. */
export class FixedIntervalCandleAggregator extends CandleAggregator {
  constructor(intervalMs: number) {
    super({ kind: "fixed", intervalMs });
  }
}
