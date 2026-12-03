import { ManagedSocket } from "./ws";
import { OrderBookState } from "./orderbook";
import { filterSymbolUniverse, precisionFromStep, SEARCH_MATCH_LIMIT } from "./search-utils";
import {
  parseAssetCode,
  parsePositiveNumber,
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

const REST = "https://api.bybit.com/v5";
const WS = "wss://stream.bybit.com/v5/public/spot";

/** Static identity metadata for the offline fallback list (numeric constraints are deliberately omitted: they must come from live venue data). */
function fallbackSpotMeta(baseAsset: string, quoteAsset: string): VenueSymbolMetadata {
  return { baseAsset, quoteAsset, marketType: "spot", status: "unknown" };
}

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / Tether", pricePrecision: 2, volumePrecision: 6, metadata: fallbackSpotMeta("BTC", "USDT") },
  { ticker: "ETHUSDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5, metadata: fallbackSpotMeta("ETH", "USDT") },
  { ticker: "SOLUSDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2, metadata: fallbackSpotMeta("SOL", "USDT") },
];

/**
 * Intervals documented at https://bybit-exchange.github.io/docs/v5/market/kline
 * (1 3 5 15 30 60 120 240 360 720 minutes, D W M). 1440 represents the daily
 * candle inside the solver grid so multi-day spans aggregate exactly from it.
 */
const NATIVE_MINUTES = [1, 3, 5, 15, 30, 60, 120, 240, 360, 720, 1440];

function formatNativeMinutes(minutes: number): string {
  return minutes === 1440 ? "D" : String(minutes);
}

/**
 * Exact period plan for Bybit. Native intervals are used verbatim; missing
 * ones (10m, 45m, 3h, 8h, years, ...) are aggregated deterministically from
 * the largest documented base interval that evenly divides the target.
 */
export function bybitPeriodPlan(period: TerminalPeriod): NativePeriodPlan<string> {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") {
    const choice = pickFixedBase(target.minutes, NATIVE_MINUTES);
    const base = formatNativeMinutes(choice.baseMinutes);
    return {
      rest: base,
      ws: base,
      baseMs: choice.baseMinutes * 60_000,
      bucket: choice.factor > 1 ? fixedBucket(target.minutes) : undefined,
    };
  }
  if (target.kind === "week") {
    return {
      rest: "W",
      ws: "W",
      baseMs: 7 * 86_400_000,
      bucket: multiWeekBucket(target.step),
    };
  }
  const calendar = planCalendarTarget(target, { month: true });
  return {
    rest: "M",
    ws: "M",
    baseMs: calendar.baseMs,
    bucket: calendar.bucket,
  };
}

/** Native base interval string used for REST/WS (see {@link bybitPeriodPlan}). */
export function bybitPeriodToInterval(period: TerminalPeriod): string {
  return bybitPeriodPlan(period).rest;
}

interface BybitInstrument {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  status: string;
  priceFilter?: { tickSize?: string };
  lotSizeFilter?: {
    basePrecision?: string;
    minOrderQty?: string;
    minOrderAmt?: string;
  };
}

/**
 * Strictly map the untrusted `instruments-info?category=spot` list. Rows
 * without a valid symbol/base/quote identity or a non-"Trading" status are
 * dropped; numeric filters are validated individually so malformed values
 * degrade to absent metadata rather than corrupting precision. Documented at
 * https://bybit-exchange.github.io/docs/v5/market/instrument
 * (priceFilter.tickSize, lotSizeFilter.basePrecision/minOrderAmt). Spot
 * `minOrderQty` is documented as deprecated and no longer enforced ("check
 * minOrderAmt instead"), so it is deliberately not exported as a minimum
 * quantity — surfacing an unenforced bound would mislead order validation.
 */
export function mapBybitSpotInstruments(list: unknown): PartialSymbolInfo[] {
  if (!Array.isArray(list)) return [];
  const out: PartialSymbolInfo[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Partial<BybitInstrument> & Record<string, unknown>;
    const ticker = parseVenueSymbol(raw.symbol);
    const baseAsset = parseAssetCode(raw.baseCoin);
    const quoteAsset = parseAssetCode(raw.quoteCoin);
    if (!ticker || !baseAsset || !quoteAsset) continue;
    if (raw.status !== "Trading") continue;

    const tickSize = parsePositiveNumber(raw.priceFilter?.tickSize);
    const stepSize = parsePositiveNumber(raw.lotSizeFilter?.basePrecision);
    const minNotional = parsePositiveNumber(raw.lotSizeFilter?.minOrderAmt);

    const metadata: VenueSymbolMetadata = {
      baseAsset,
      quoteAsset,
      marketType: "spot",
      venueSymbol: ticker,
      status: "trading",
      statusText: typeof raw.status === "string" ? raw.status : undefined,
    };
    if (tickSize !== undefined) metadata.tickSize = tickSize;
    if (stepSize !== undefined) metadata.stepSize = stepSize;
    if (minNotional !== undefined) metadata.minNotional = minNotional;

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

/** `[startTime, open, high, low, close, volume, turnover]`. */
export function mapBybitKline(k: readonly string[]): KLineData {
  return {
    timestamp: Number(k[0]),
    open: parseFloat(k[1]),
    high: parseFloat(k[2]),
    low: parseFloat(k[3]),
    close: parseFloat(k[4]),
    volume: parseFloat(k[5]),
    turnover: parseFloat(k[6]),
  };
}

export class BybitDataSource implements DataSource {
  readonly id = "bybit";
  readonly label = "Bybit";

  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  /** Latest base candles per `<ticker>|<baseMs>`, used to seed live aggregators. */
  private readonly baseCandleCache = new Map<string, KLineData[]>();

  private socket: ManagedSocket | null = null;
  private topics = new Map<string, BarSubscriberSet>();

  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      // Spot instruments are unpaged and include price/quantity precision.
      // Source: https://bybit-exchange.github.io/docs/v5/market/instrument
      const data = await fetchJson<{
        retCode?: number;
        retMsg?: string;
        result?: { list?: BybitInstrument[] };
      }>(`${REST}/market/instruments-info?category=spot`, { signal: fetchSignal });
      if ((data.retCode ?? 0) !== 0) {
        throw new Error(`Bybit instruments failed: ${data.retMsg ?? data.retCode}`);
      }
      return mapBybitSpotInstruments(data.result?.list);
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

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const plan = bybitPeriodPlan(period);
    const cacheId = `${symbol.ticker}|${plan.rest}|${plan.bucket ? bucketKey(plan.bucket) : "native"}|${from}|${to}`;
    return this.historyCache.load(
      cacheId,
      async () => {
        // Widening the lower bound to the start of its bucket keeps the first
        // aggregated candle complete instead of silently dropping early parts.
        const expandedFrom = expandFromForBucket(plan.bucket, from);
        const expandedTo = expandToForBucket(plan.bucket, to);
        // Unbounded windows are row-limit anchored; align their start to the
        // bucket grid so the oldest aggregate is complete, never partial.
        const effectiveFrom = expandedFrom > 0
          ? expandedFrom
          : plan.bucket
            ? alignedLookbackStartMs(plan.bucket, plan.baseMs, 1000, expandedTo)
            : 0;
        const url = new URL(`${REST}/market/kline`);
        url.searchParams.set("category", "spot");
        url.searchParams.set("symbol", symbol.ticker);
        url.searchParams.set("interval", plan.rest);
        if (effectiveFrom > 0) url.searchParams.set("start", String(effectiveFrom));
        url.searchParams.set("end", String(Math.max(0, expandedTo - 1)));
        url.searchParams.set("limit", "1000");

        const data = await fetchJson<{
          retCode?: number;
          retMsg?: string;
          result?: { list?: string[][] };
        }>(url);
        if ((data.retCode ?? 0) !== 0) {
          throw new Error(`Bybit kline failed: ${data.retMsg ?? data.retCode}`);
        }
        // Bybit returns newest-first; the chart expects oldest-first.
        const candles = sortAndDedupeCandles((data.result?.list ?? []).map(mapBybitKline));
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

  private ensureSocket(): ManagedSocket {
    if (!this.socket) {
      this.socket = new ManagedSocket(WS, {
        ping: () => ({ op: "ping" }),
        pingIntervalMs: 20_000,
        livenessTimeoutMs: 60_000,
        onOpen: () => {
          // Restore all topics after a (re)connect. Initial subscriptions made
          // while CONNECTING are intentionally not queued: this hook sees the
          // current topic map and sends each exactly once.
          for (const topic of this.topics.keys()) {
            this.socket?.send({ op: "subscribe", args: [topic] });
          }
        },
        onMessage: (raw) => {
          const msg = raw as {
            topic?: string;
            data?: Array<{
              start: number;
              open: string;
              high: string;
              low: string;
              close: string;
              volume: string;
              turnover: string;
            }>;
          };
          if (!msg.topic || !msg.data) return;
          const topic = this.topics.get(msg.topic);
          if (!topic) return;
          for (const k of msg.data) {
            topic.publish({
              timestamp: Number(k.start),
              open: parseFloat(k.open),
              high: parseFloat(k.high),
              low: parseFloat(k.low),
              close: parseFloat(k.close),
              volume: parseFloat(k.volume),
              turnover: parseFloat(k.turnover),
            });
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
    // Topic format documented at
    // https://bybit-exchange.github.io/docs/v5/websocket/public/kline
    const plan = bybitPeriodPlan(period);
    const topic = `kline.${plan.ws}.${symbol.ticker}`;
    let aggregator: CandleAggregator | undefined;
    if (plan.bucket) {
      aggregator = new CandleAggregator(plan.bucket);
      const seed = this.baseCandleCache.get(`${symbol.ticker}|${plan.baseMs}`);
      if (seed) aggregator.seed(seed);
    }
    const existing = this.topics.get(topic);
    if (existing) {
      existing.add(callback, aggregator);
      return;
    }
    const subscribers = new BarSubscriberSet();
    subscribers.add(callback, aggregator);
    this.topics.set(topic, subscribers);
    const socket = this.ensureSocket();
    if (socket.isOpen()) socket.send({ op: "subscribe", args: [topic] });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const plan = bybitPeriodPlan(period);
    const topic = `kline.${plan.ws}.${symbol.ticker}`;
    const state = this.topics.get(topic);
    if (!state) return;
    state.removeLatest();
    if (state.size > 0) return;
    this.topics.delete(topic);
    if (this.socket?.isOpen()) {
      this.socket.send({ op: "unsubscribe", args: [topic] });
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
    const topic = `orderbook.50.${symbol.ticker}`;
    const book = new OrderBookState();
    const socket = new ManagedSocket(WS, {
      ping: () => ({ op: "ping" }),
      pingIntervalMs: 20_000,
      livenessTimeoutMs: 60_000,
      onOpen: () => socket.send({ op: "subscribe", args: [topic] }),
      onMessage: (raw) => {
        const msg = raw as {
          topic?: string;
          type?: string;
          data?: { b?: string[][]; a?: string[][] };
        };
        if (msg.topic !== topic || !msg.data) return;
        // Snapshot/delta rules documented at
        // https://bybit-exchange.github.io/docs/v5/websocket/public/orderbook
        if (msg.type === "snapshot") book.applySnapshot(msg.data.b ?? [], msg.data.a ?? []);
        else book.applyDelta(msg.data.b, msg.data.a);
        book.truncate(50);
        callback(book.top(20));
      },
    });
    socket.open();
    return () => socket.close();
  }
}
