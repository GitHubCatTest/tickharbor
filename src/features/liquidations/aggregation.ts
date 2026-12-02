import type { LiquidationEvent } from "./types";

export interface LiquidationWindowSummary {
  windowMs: number;
  start: number;
  end: number;
  count: number;
  longCount: number;
  shortCount: number;
  totalNotional: number;
  longNotional: number;
  shortNotional: number;
  largestNotional: number;
  largestEvent: LiquidationEvent | null;
  symbolCount: number;
}

export interface LiquidationHeatBucket {
  index: number;
  start: number;
  end: number;
  count: number;
  totalNotional: number;
  longNotional: number;
  shortNotional: number;
  largestNotional: number;
  /** Linear 0..1 intensity of the larger side in this bucket. */
  intensity: number;
  longIntensity: number;
  shortIntensity: number;
}

export interface LiquidationAggregatorSnapshot {
  events: LiquidationEvent[];
  updatedAt: number;
  ingestedCount: number;
}

export interface LiquidationAggregatorOptions {
  maxEvents?: number;
  retentionMs?: number;
  throttleMs?: number;
  now?: () => number;
}

const DEFAULT_MAX_EVENTS = 5_000;
const DEFAULT_RETENTION_MS = 60 * 60_000;
const DEFAULT_THROTTLE_MS = 500;

export function eventTimestamp(event: LiquidationEvent): number {
  return Number.isFinite(event.tradeTime) && event.tradeTime > 0
    ? event.tradeTime
    : event.eventTime;
}

/**
 * Executed notional uses filled quantity × average fill price. The order's
 * original quantity × original price is only a fallback for malformed/partial
 * feeds that omit execution fields.
 */
export function liquidationNotional(
  averagePrice: number,
  filledQuantity: number,
  fallbackPrice = 0,
  fallbackQuantity = 0,
): number {
  const executed = averagePrice * filledQuantity;
  if (Number.isFinite(executed) && executed > 0) return executed;
  const requested = fallbackPrice * fallbackQuantity;
  if (Number.isFinite(requested) && requested > 0) return requested;
  return 0;
}

export function isLiquidationInWindow(
  event: LiquidationEvent,
  windowMs: number,
  now: number,
): boolean {
  const timestamp = eventTimestamp(event);
  return timestamp >= now - windowMs && timestamp <= now;
}

export function filterLiquidationsInWindow(
  events: readonly LiquidationEvent[],
  windowMs: number,
  now: number,
): LiquidationEvent[] {
  return events.filter((event) => isLiquidationInWindow(event, windowMs, now));
}

export function summarizeLiquidations(
  events: readonly LiquidationEvent[],
  windowMs: number,
  now: number,
): LiquidationWindowSummary {
  const start = now - windowMs;
  const symbols = new Set<string>();
  const summary: LiquidationWindowSummary = {
    windowMs,
    start,
    end: now,
    count: 0,
    longCount: 0,
    shortCount: 0,
    totalNotional: 0,
    longNotional: 0,
    shortNotional: 0,
    largestNotional: 0,
    largestEvent: null,
    symbolCount: 0,
  };

  for (const event of events) {
    if (!isLiquidationInWindow(event, windowMs, now)) continue;
    const notional = Number.isFinite(event.notional) ? Math.max(0, event.notional) : 0;
    summary.count += 1;
    summary.totalNotional += notional;
    symbols.add(event.symbol);

    if (event.positionSide === "LONG") {
      summary.longCount += 1;
      summary.longNotional += notional;
    } else {
      summary.shortCount += 1;
      summary.shortNotional += notional;
    }

    if (notional > summary.largestNotional) {
      summary.largestNotional = notional;
      summary.largestEvent = event;
    }
  }

  summary.symbolCount = symbols.size;
  return summary;
}

export function buildLiquidationHeatBuckets(
  events: readonly LiquidationEvent[],
  windowMs: number,
  bucketCount: number,
  now: number,
): LiquidationHeatBucket[] {
  const count = Math.max(1, Math.floor(bucketCount));
  const start = now - windowMs;
  const width = windowMs / count;
  const buckets: LiquidationHeatBucket[] = Array.from({ length: count }, (_, index) => ({
    index,
    start: start + index * width,
    end: start + (index + 1) * width,
    count: 0,
    totalNotional: 0,
    longNotional: 0,
    shortNotional: 0,
    largestNotional: 0,
    intensity: 0,
    longIntensity: 0,
    shortIntensity: 0,
  }));

  for (const event of events) {
    if (!isLiquidationInWindow(event, windowMs, now)) continue;
    const timestamp = eventTimestamp(event);
    const index = Math.min(count - 1, Math.max(0, Math.floor((timestamp - start) / width)));
    const bucket = buckets[index];
    const notional = Number.isFinite(event.notional) ? Math.max(0, event.notional) : 0;
    bucket.count += 1;
    bucket.totalNotional += notional;
    bucket.largestNotional = Math.max(bucket.largestNotional, notional);
    if (event.positionSide === "LONG") bucket.longNotional += notional;
    else bucket.shortNotional += notional;
  }

  const maxSideNotional = Math.max(
    0,
    ...buckets.map((bucket) => Math.max(bucket.longNotional, bucket.shortNotional)),
  );

  for (const bucket of buckets) {
    if (maxSideNotional > 0) {
      bucket.longIntensity = bucket.longNotional / maxSideNotional;
      bucket.shortIntensity = bucket.shortNotional / maxSideNotional;
      bucket.intensity = Math.max(bucket.longIntensity, bucket.shortIntensity);
    }
  }

  return buckets;
}

/**
 * Keeps a bounded rolling event set and emits aggregate-ready snapshots at a
 * trailing throttle. Events are never sampled or dropped by the throttle; the
 * throttle only limits how often consumers re-render.
 */
export class ThrottledLiquidationAggregator {
  private events: LiquidationEvent[] = [];
  private readonly listeners = new Set<(snapshot: LiquidationAggregatorSnapshot) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastFlushAt = 0;
  private ingestedCount = 0;
  private snapshot: LiquidationAggregatorSnapshot = {
    events: [],
    updatedAt: 0,
    ingestedCount: 0,
  };

  private readonly maxEvents: number;
  private readonly retentionMs: number;
  private readonly throttleMs: number;
  private readonly now: () => number;

  constructor(options: LiquidationAggregatorOptions = {}) {
    this.maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    this.retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    this.throttleMs = options.throttleMs ?? DEFAULT_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  ingest(event: LiquidationEvent): boolean {
    if (!event.symbol || !Number.isFinite(eventTimestamp(event)) || !Number.isFinite(event.notional)) {
      return false;
    }
    this.events.push(event);
    this.ingestedCount += 1;
    this.scheduleFlush();
    return true;
  }

  ingestMany(events: readonly LiquidationEvent[]): number {
    let accepted = 0;
    for (const event of events) {
      if (this.ingest(event)) accepted += 1;
    }
    return accepted;
  }

  subscribe(listener: (snapshot: LiquidationAggregatorSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): LiquidationAggregatorSnapshot {
    return this.snapshot;
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const now = this.now();
    const cutoff = now - this.retentionMs;
    this.lastFlushAt = now;
    this.events = this.events
      .filter((event) => eventTimestamp(event) >= cutoff)
      .sort((a, b) => eventTimestamp(b) - eventTimestamp(a))
      .slice(0, this.maxEvents);
    this.snapshot = {
      events: [...this.events],
      updatedAt: now,
      ingestedCount: this.ingestedCount,
    };
    for (const listener of this.listeners) listener(this.snapshot);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.listeners.clear();
    this.events = [];
  }

  private scheduleFlush(): void {
    if (this.timer) return;
    const elapsed = this.lastFlushAt === 0 ? this.throttleMs : this.now() - this.lastFlushAt;
    const delay = Math.max(0, this.throttleMs - elapsed);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, delay);
  }
}
