import { ManagedSocket } from "./ws";
import { OrderBookState } from "./orderbook";
import { filterSymbolUniverse, precisionFromStep, SEARCH_MATCH_LIMIT } from "./search-utils";
import {
  parseAssetCode,
  parsePositiveNumber,
  parseTimestampMs,
  parseVenueSymbol,
  type VenueSymbolMetadata,
} from "./symbol-metadata";
import { fetchJson } from "./http";
import { InFlightCache, UniverseCache } from "./cache";
import {
  aggregateCandlesByBucket,
  alignedLookbackStartMs,
  bucketKey,
  expandFromForBucket,
  expandToForBucket,
  filterCandleWindow,
  CandleAggregator,
  mergeBaseCandleCache,
  partsPerBucketBound,
  sortAndDedupeCandles,
} from "./candles";
import {
  fixedBucket,
  multiWeekBucket,
  type NativePeriodPlan,
  pickFixedBase,
  planCalendarTarget,
  resolvePeriodTarget,
} from "./period-plan";
import { BarSubscriberSet } from "./subscribers";
import type {
  DataSource,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";

const REST = "https://openapi.okx.com/api/v5";
// Candle channels moved to /business in 2023, and OKX retired explicit port
// 8443 in 2026. Order books remain on /public. Sources:
// https://www.okx.com/en-us/help/changes-to-v5-api-websocket-subscription-parameter-and-url
// https://www.okx.com/en-us/help/okx-websocket-port-8443-discontinuation-announcement
const WS_BUSINESS = "wss://ws.okx.com/ws/v5/business";
const WS_PUBLIC = "wss://ws.okx.com/ws/v5/public";

/** Static identity metadata for the offline fallback list (numeric constraints are deliberately omitted: they must come from live venue data). */
function fallbackSpotMeta(baseAsset: string, quoteAsset: string): VenueSymbolMetadata {
  return { baseAsset, quoteAsset, marketType: "spot", status: "unknown" };
}

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTC-USDT", name: "Bitcoin / Tether", pricePrecision: 1, volumePrecision: 6, metadata: fallbackSpotMeta("BTC", "USDT") },
  { ticker: "ETH-USDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5, metadata: fallbackSpotMeta("ETH", "USDT") },
  { ticker: "SOL-USDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2, metadata: fallbackSpotMeta("SOL", "USDT") },
];

/**
 * Documented bar grid: 1m/3m/5m/15m/30m, 1H/2H/4H plus the UTC-aligned
 * 6Hutc/12Hutc, then 1Dutc/1Wutc/1Mutc/3Mutc. The plain 6H/12H bars are
 * aligned to a different timezone, so only the utc variants are exact for
 * epoch-aligned terminal buckets. 1440 represents the daily candle inside the
 * solver grid so multi-day spans aggregate exactly from it.
 * Source: https://www.okx.com/docs-v5/en/ (candlesticks)
 */
const NATIVE_MINUTES = [1, 3, 5, 15, 30, 60, 120, 240, 360, 720, 1440];

function formatBarMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes === 60) return "1H";
  if (minutes === 120) return "2H";
  if (minutes === 240) return "4H";
  if (minutes === 360) return "6Hutc";
  if (minutes === 720) return "12Hutc";
  return "1Dutc";
}

function planForBar(bar: string, baseMs: number, bucket?: NativePeriodPlan<string>["bucket"]): NativePeriodPlan<string> {
  return { rest: bar, ws: `candle${bar}`, baseMs, bucket };
}

/**
 * Exact period plan for OKX. Native bars are used verbatim; missing ones
 * (10m, 45m, 3h, 8h, years, ...) are aggregated deterministically from the
 * largest documented base bar that evenly divides the target.
 */
export function okxPeriodPlan(period: TerminalPeriod): NativePeriodPlan<string> {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") {
    const choice = pickFixedBase(target.minutes, NATIVE_MINUTES);
    return planForBar(
      formatBarMinutes(choice.baseMinutes),
      choice.baseMinutes * 60_000,
      choice.factor > 1 ? fixedBucket(target.minutes) : undefined,
    );
  }
  if (target.kind === "week") {
    return planForBar("1Wutc", 7 * 86_400_000, multiWeekBucket(target.step));
  }
  const calendar = planCalendarTarget(target, { month: true });
  return planForBar("1Mutc", calendar.baseMs, calendar.bucket);
}

/** Native base bar string used for REST/WS (see {@link okxPeriodPlan}). */
export function okxPeriodToBar(period: TerminalPeriod): string {
  return okxPeriodPlan(period).rest;
}

interface OkxInstrument {
  instId: string;
  baseCcy: string;
  quoteCcy: string;
  state: string;
  tickSz: string;
  lotSz: string;
  minSz?: string;
  listTime?: string;
}

/**
 * Strictly map the untrusted `public/instruments?instType=SPOT` list. Rows
 * without valid instId/base/quote identity or a non-live state are dropped;
 * numeric fields are validated individually. OKX documents `tickSz` (price
 * increment), `lotSz` (quantity increment), `minSz` (minimum order size in
 * base units) and `listTime` (listing time in epoch milliseconds) in the
 * public REST reference at https://www.okx.com/docs-v5/en/. No minimum
 * notional is exposed for spot instruments, so that field stays absent.
 */
export function mapOkxSpotInstruments(list: unknown): PartialSymbolInfo[] {
  if (!Array.isArray(list)) return [];
  const out: PartialSymbolInfo[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Partial<OkxInstrument> & Record<string, unknown>;
    const ticker = parseVenueSymbol(raw.instId);
    const baseAsset = parseAssetCode(raw.baseCcy);
    const quoteAsset = parseAssetCode(raw.quoteCcy);
    if (!ticker || !baseAsset || !quoteAsset) continue;
    if (raw.state !== "live") continue;

    const tickSize = parsePositiveNumber(raw.tickSz);
    const stepSize = parsePositiveNumber(raw.lotSz);
    const minQuantity = parsePositiveNumber(raw.minSz);
    const listedAt = parseTimestampMs(raw.listTime);

    const metadata: VenueSymbolMetadata = {
      baseAsset,
      quoteAsset,
      marketType: "spot",
      venueSymbol: ticker,
      status: "trading",
      statusText: typeof raw.state === "string" ? raw.state : undefined,
    };
    if (tickSize !== undefined) metadata.tickSize = tickSize;
    if (stepSize !== undefined) metadata.stepSize = stepSize;
    if (minQuantity !== undefined) metadata.minQuantity = minQuantity;
    if (listedAt !== undefined) metadata.listedAt = listedAt;

    out.push({
      ticker,
      name: `${baseAsset} / ${quoteAsset}`,
      shortName: ticker,
      pricePrecision: tickSize !== undefined ? precisionFromStep(String(tickSize)) : 2,
      volumePrecision: stepSize !== undefined ? precisionFromStep(String(stepSize)) : 2,
      metadata,
    });
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

/** `[ts, open, high, low, close, baseVolume, ccyVolume, quoteVolume, confirm]`. */
export function mapOkxKline(k: readonly string[]): KLineData {
  const quoteTurnover = parseFloat(k[7] ?? "");
  return {
    timestamp: Number(k[0]),
    open: parseFloat(k[1]),
    high: parseFloat(k[2]),
    low: parseFloat(k[3]),
    close: parseFloat(k[4]),
    volume: parseFloat(k[5]),
    turnover: Number.isFinite(quoteTurnover) ? quoteTurnover : parseFloat(k[6]),
  };
}

export class OkxDataSource implements DataSource {
  readonly id = "okx";
  readonly label = "OKX";

  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  /** Latest base candles per `<ticker>|<baseMs>`, used to seed live aggregators. */
  private readonly baseCandleCache = new Map<string, KLineData[]>();

  private socket: ManagedSocket | null = null;
  // arg key `candle<bar>|<instId>` -> subscribers
  private topics = new Map<string, BarSubscriberSet>();

  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      // Instrument metadata documented in the public REST API section of
      // https://www.okx.com/docs-v5/en/
      const data = await fetchJson<{ code?: string; msg?: string; data?: OkxInstrument[] }>(
        `${REST}/public/instruments?instType=SPOT`,
        { signal: fetchSignal },
      );
      if (data.code !== undefined && data.code !== "0") {
        throw new Error(`OKX instruments failed: ${data.msg ?? data.code}`);
      }
      return mapOkxSpotInstruments(data.data);
    }, signal);
  }

  async listFilteredSymbols(
    search: string,
    signal?: AbortSignal,
  ): Promise<PartialSymbolInfo[]> {
    const universe = await this.loadUniverse(signal);
    return filterSymbolUniverse(universe, search, POPULAR);
  }

  async searchSymbols(
    search: string,
    signal?: AbortSignal,
  ): Promise<PartialSymbolInfo[]> {
    const list = await this.listFilteredSymbols(search, signal);
    return list.slice(0, SEARCH_MATCH_LIMIT);
  }

  private async fetchCandleRows(
    path: "candles" | "history-candles",
    symbol: SymbolInfo,
    bar: string,
    from: number,
    to: number,
    limit: number,
  ): Promise<string[][]> {
    const url = new URL(`${REST}/market/${path}`);
    url.searchParams.set("instId", symbol.ticker);
    url.searchParams.set("bar", bar);
    // OKX pagination is deliberately reversed: `after` means earlier than the
    // timestamp and `before` means newer than it; neither bound is included.
    // Source: https://www.okx.com/docs-v5/en/ (pagination and candlesticks)
    url.searchParams.set("after", String(to));
    if (from > 0) url.searchParams.set("before", String(Math.max(0, from - 1)));
    url.searchParams.set("limit", String(limit));

    const data = await fetchJson<{ code?: string; msg?: string; data?: string[][] }>(url);
    if (data.code !== undefined && data.code !== "0") {
      throw new Error(`OKX ${path} failed: ${data.msg ?? data.code}`);
    }
    return data.data ?? [];
  }

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const plan = okxPeriodPlan(period);
    const cacheId = `${symbol.ticker}|${plan.rest}|${plan.bucket ? bucketKey(plan.bucket) : "native"}|${from}|${to}`;
    return this.historyCache.load(
      cacheId,
      async () => {
        // `/market/candles` serves the recent window (documented as the latest
        // 1,440 entries); transparently fall back to `/market/history-candles`
        // for older forward-pagination ranges. Widening the lower bound to the
        // start of its bucket keeps the first aggregated candle complete
        // instead of silently dropping early parts.
        const expandedFrom = expandFromForBucket(plan.bucket, from);
        // The end widens to the bucket boundary so a straddling final candle
        // is complete rather than silently partial.
        const expandedTo = expandToForBucket(plan.bucket, to);
        // Unbounded windows are row-limit anchored; align their start to the
        // bucket grid so the oldest aggregate is complete, never partial.
        const effectiveFrom = expandedFrom > 0
          ? expandedFrom
          : plan.bucket
            ? alignedLookbackStartMs(plan.bucket, plan.baseMs, 300, expandedTo)
            : 0;
        let rows = await this.fetchCandleRows("candles", symbol, plan.rest, effectiveFrom, expandedTo, 300);
        if (rows.length === 0) {
          rows = await this.fetchCandleRows("history-candles", symbol, plan.rest, effectiveFrom, expandedTo, 100);
        }
        // OKX returns newest-first; the chart expects oldest-first.
        const candles = sortAndDedupeCandles(rows.map(mapOkxKline));
        if (plan.bucket) {
          mergeBaseCandleCache(
            this.baseCandleCache,
            `${symbol.ticker}|${plan.baseMs}`,
            candles,
            partsPerBucketBound(plan.bucket, plan.baseMs) + 1,
          );
        }
        const output = plan.bucket
          ? aggregateCandlesByBucket(candles, plan.bucket)
          : candles;
        return filterCandleWindow(output, from, to);
      },
    );
  }

  private argFor(symbol: SymbolInfo, period: TerminalPeriod) {
    return { channel: okxPeriodPlan(period).ws, instId: symbol.ticker };
  }

  private keyOf(arg: { channel: string; instId: string }) {
    return `${arg.channel}|${arg.instId}`;
  }

  private ensureSocket(): ManagedSocket {
    if (!this.socket) {
      this.socket = new ManagedSocket(WS_BUSINESS, {
        ping: () => "ping",
        pingIntervalMs: 25_000,
        livenessTimeoutMs: 75_000,
        onOpen: () => {
          for (const key of this.topics.keys()) {
            const [channel, instId] = key.split("|");
            this.socket?.send({ op: "subscribe", args: [{ channel, instId }] });
          }
        },
        onMessage: (raw) => {
          const msg = raw as {
            arg?: { channel: string; instId: string };
            data?: string[][];
          };
          if (!msg.arg || !msg.data) return;
          const topic = this.topics.get(this.keyOf(msg.arg));
          if (!topic) return;
          for (const k of msg.data) {
            topic.publish(mapOkxKline(k));
          }
        },
      });
    }
    this.socket.open();
    return this.socket;
  }

  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void {
    const arg = this.argFor(symbol, period);
    const key = this.keyOf(arg);
    const plan = okxPeriodPlan(period);
    let aggregator: CandleAggregator | undefined;
    if (plan.bucket) {
      aggregator = new CandleAggregator(plan.bucket);
      const seed = this.baseCandleCache.get(`${symbol.ticker}|${plan.baseMs}`);
      if (seed) aggregator.seed(seed);
    }
    const existing = this.topics.get(key);
    if (existing) {
      existing.add(callback, aggregator);
      return;
    }
    const subscribers = new BarSubscriberSet();
    subscribers.add(callback, aggregator);
    this.topics.set(key, subscribers);
    const socket = this.ensureSocket();
    if (socket.isOpen()) socket.send({ op: "subscribe", args: [arg] });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const arg = this.argFor(symbol, period);
    const key = this.keyOf(arg);
    const state = this.topics.get(key);
    if (!state) return;
    state.removeLatest();
    if (state.size > 0) return;
    this.topics.delete(key);
    if (this.socket?.isOpen()) {
      this.socket.send({ op: "unsubscribe", args: [arg] });
    }
    if (this.topics.size === 0) {
      this.socket?.close();
      this.socket = null;
    }
  }

  subscribeDepth(
    symbol: SymbolInfo,
    callback: (depth: DepthSnapshot) => void,
  ): () => void {
    const arg = { channel: "books", instId: symbol.ticker };
    const book = new OrderBookState();
    const socket = new ManagedSocket(WS_PUBLIC, {
      ping: () => "ping",
      pingIntervalMs: 25_000,
      livenessTimeoutMs: 75_000,
      onOpen: () => socket.send({ op: "subscribe", args: [arg] }),
      onMessage: (raw) => {
        const msg = raw as {
          arg?: { channel: string; instId: string };
          action?: string;
          data?: Array<{ bids?: string[][]; asks?: string[][] }>;
        };
        if (msg.arg?.channel !== "books" || msg.arg.instId !== symbol.ticker || !msg.data) {
          return;
        }
        for (const d of msg.data) {
          if (msg.action === "snapshot") book.applySnapshot(d.bids ?? [], d.asks ?? []);
          else book.applyDelta(d.bids, d.asks);
        }
        // `books` is the documented 400-level incremental channel; retaining
        // that full window keeps top-of-book correct after removals.
        book.truncate(400);
        callback(book.top(20));
      },
    });
    socket.open();
    return () => socket.close();
  }
}
