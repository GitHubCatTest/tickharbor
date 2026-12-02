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

/** Aggregate ascending candles into a fixed millisecond interval. */
export function aggregateCandles(
  candles: KLineData[],
  intervalMs: number,
): KLineData[] {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error("aggregateCandles requires a positive interval");
  }

  const out: KLineData[] = [];
  let bucket = -1;
  let parts: KLineData[] = [];

  const flush = () => {
    const aggregated = aggregateParts(parts, bucket);
    if (aggregated) out.push(aggregated);
    parts = [];
  };

  for (const candle of sortAndDedupeCandles(candles)) {
    const nextBucket = Math.floor(candle.timestamp / intervalMs) * intervalMs;
    if (bucket !== nextBucket) {
      if (parts.length > 0) flush();
      bucket = nextBucket;
    }
    parts.push(candle);
  }
  if (parts.length > 0) flush();
  return out;
}

/**
 * Incremental fixed-interval aggregator for websocket base candles. Repeating
 * updates for the same base candle replace that candle rather than adding its
 * volume again, which is essential because kline streams publish partial bars.
 */
export class FixedIntervalCandleAggregator {
  private bucket = -1;
  private bucketComplete = false;
  private readonly parts = new Map<number, KLineData>();

  constructor(private readonly intervalMs: number) {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      throw new Error("FixedIntervalCandleAggregator requires a positive interval");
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
      const bucket = Math.floor(timestamp / this.intervalMs) * this.intervalMs;
      if (bucket !== this.bucket) {
        this.bucket = bucket;
        this.parts.clear();
        this.bucketComplete = timestamp === bucket;
      }
      this.parts.set(timestamp, { ...candle, timestamp });
    }
  }

  push(candle: KLineData): KLineData | null {
    if (!finiteCandle(candle)) return null;
    const timestamp = Number(candle.timestamp);
    const bucket = Math.floor(timestamp / this.intervalMs) * this.intervalMs;
    if (bucket !== this.bucket) {
      this.bucket = bucket;
      this.parts.clear();
      // A stream that starts mid-aggregate knows only the current base candle.
      // Suppress that incomplete bucket rather than overwriting a correct REST
      // candle; the next boundary is guaranteed to be complete.
      this.bucketComplete = timestamp === bucket;
    }
    this.parts.set(timestamp, { ...candle, timestamp });
    if (!this.bucketComplete) return null;
    return aggregateParts([...this.parts.values()], bucket);
  }

  reset(): void {
    this.bucket = -1;
    this.bucketComplete = false;
    this.parts.clear();
  }
}
