import type {
  DataSource,
  DepthLevel,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";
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
import { ManagedSocket } from "./ws";

// Binance documents these hosts for unauthenticated public market data. They
// also have browser CORS enabled, unlike the geo-restricted trading host.
// Source: https://developers.binance.com/en/docs/products/spot/faqs/market_data_only
const REST = "https://data-api.binance.vision/api/v3";
const WS = "wss://data-stream.binance.vision:443/ws";

/** Popular pairs shown instantly before the full symbol list loads. */
/** Static identity metadata for the offline fallback list (numeric constraints are deliberately omitted: they must come from live venue data). */
function fallbackSpotMeta(baseAsset: string, quoteAsset: string): VenueSymbolMetadata {
  return { baseAsset, quoteAsset, marketType: "spot", status: "unknown" };
}

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / TetherUS", pricePrecision: 2, volumePrecision: 5, metadata: fallbackSpotMeta("BTC", "USDT") },
  { ticker: "ETHUSDT", name: "Ethereum / TetherUS", pricePrecision: 2, volumePrecision: 4, metadata: fallbackSpotMeta("ETH", "USDT") },
  { ticker: "SOLUSDT", name: "Solana / TetherUS", pricePrecision: 2, volumePrecision: 2, metadata: fallbackSpotMeta("SOL", "USDT") },
  { ticker: "BNBUSDT", name: "BNB / TetherUS", pricePrecision: 2, volumePrecision: 3, metadata: fallbackSpotMeta("BNB", "USDT") },
  { ticker: "XRPUSDT", name: "XRP / TetherUS", pricePrecision: 4, volumePrecision: 1, metadata: fallbackSpotMeta("XRP", "USDT") },
  { ticker: "DOGEUSDT", name: "Dogecoin / TetherUS", pricePrecision: 5, volumePrecision: 0, metadata: fallbackSpotMeta("DOGE", "USDT") },
  { ticker: "ADAUSDT", name: "Cardano / TetherUS", pricePrecision: 4, volumePrecision: 1, metadata: fallbackSpotMeta("ADA", "USDT") },
  { ticker: "AVAXUSDT", name: "Avalanche / TetherUS", pricePrecision: 2, volumePrecision: 2, metadata: fallbackSpotMeta("AVAX", "USDT") },
  { ticker: "LINKUSDT", name: "Chainlink / TetherUS", pricePrecision: 2, volumePrecision: 2, metadata: fallbackSpotMeta("LINK", "USDT") },
  { ticker: "DOTUSDT", name: "Polkadot / TetherUS", pricePrecision: 3, volumePrecision: 2, metadata: fallbackSpotMeta("DOT", "USDT") },
];

/**
 * Spot kline intervals documented at
 * https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market
 * (1m 3m 5m 15m 30m 1h 2h 4h 6h 8h 12h 1d 3d 1w 1M).
 */
const NATIVE_MINUTES = [1, 3, 5, 15, 30, 60, 120, 240, 360, 480, 720, 1440, 4320];

function formatNativeMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${minutes / 60}h`;
  return `${minutes / 1440}d`;
}

/**
 * Exact period plan for Binance. Native intervals are used verbatim; missing
 * ones (10m, 45m, 3h, years, ...) are aggregated deterministically from the
 * largest documented base interval that evenly divides the target.
 */
export function binancePeriodPlan(period: TerminalPeriod): NativePeriodPlan<string> {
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
      rest: "1w",
      ws: "1w",
      baseMs: 7 * 86_400_000,
      bucket: multiWeekBucket(target.step),
    };
  }
  const calendar = planCalendarTarget(target, { month: true });
  return {
    rest: "1M",
    ws: "1M",
    baseMs: calendar.baseMs,
    bucket: calendar.bucket,
  };
}

/** Native base interval string used for REST/WS (see {@link binancePeriodPlan}). */
export function binancePeriodToInterval(period: TerminalPeriod): string {
  return binancePeriodPlan(period).rest;
}

interface BinanceSymbolFilter {
  filterType: string;
  tickSize?: string;
  stepSize?: string;
  minQty?: string;
  minNotional?: string;
}
interface BinanceSymbolRaw {
  symbol: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  isSpotTradingAllowed: boolean;
  filters: BinanceSymbolFilter[];
}

/**
 * Strictly map an untrusted `/exchangeInfo` payload to symbol entries.
 *
 * Entry-level identity fields (symbol/baseAsset/quoteAsset strings) are
 * required — rows without them are dropped. Filter values are validated
 * individually so one malformed filter never poisons the row; missing filters
 * simply leave the metadata field absent. Documented at
 * https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/general
 * (PRICE_FILTER.tickSize, LOT_SIZE.minQty/stepSize, MIN_NOTIONAL/NOTIONAL).
 */
export function mapBinanceExchangeInfoSymbols(data: unknown): PartialSymbolInfo[] {
  if (!data || typeof data !== "object") return [];
  const symbols = (data as { symbols?: unknown }).symbols;
  if (!Array.isArray(symbols)) return [];

  const out: PartialSymbolInfo[] = [];
  for (const entry of symbols) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Partial<BinanceSymbolRaw> & Record<string, unknown>;
    const ticker = parseVenueSymbol(raw.symbol);
    const baseAsset = parseAssetCode(raw.baseAsset);
    const quoteAsset = parseAssetCode(raw.quoteAsset);
    if (!ticker || !baseAsset || !quoteAsset) continue;
    if (raw.status !== "TRADING" || raw.isSpotTradingAllowed !== true) continue;

    const filters = Array.isArray(raw.filters) ? raw.filters : [];
    const priceFilter = filters.find(
      (f): f is BinanceSymbolFilter =>
        !!f && typeof f === "object" &&
        (f as BinanceSymbolFilter).filterType === "PRICE_FILTER",
    );
    const lotFilter = filters.find(
      (f): f is BinanceSymbolFilter =>
        !!f && typeof f === "object" &&
        (f as BinanceSymbolFilter).filterType === "LOT_SIZE",
    );
    // MIN_NOTIONAL is the legacy name; NOTIONAL is its documented replacement.
    // Both expose `minNotional` in quote units.
    const notionalFilter = filters.find(
      (f): f is BinanceSymbolFilter =>
        !!f && typeof f === "object" &&
        ((f as BinanceSymbolFilter).filterType === "NOTIONAL" ||
          (f as BinanceSymbolFilter).filterType === "MIN_NOTIONAL"),
    );

    const tickSize = parsePositiveNumber(priceFilter?.tickSize);
    const stepSize = parsePositiveNumber(lotFilter?.stepSize);
    const minQuantity = parsePositiveNumber(lotFilter?.minQty);
    const minNotional = parsePositiveNumber(notionalFilter?.minNotional);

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
    if (minQuantity !== undefined) metadata.minQuantity = minQuantity;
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

/** `[openTime, open, high, low, close, volume, closeTime, quoteVolume, ...]`. */
export function mapBinanceKline(k: readonly unknown[]): KLineData {
  return {
    timestamp: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
    turnover: Number(k[7]),
  };
}

export class BinanceDataSource implements DataSource {
  readonly id = "binance";
  readonly label = "Binance";

  // exchangeInfo has a documented IP weight of 20; caching for 30 minutes and
  // backing off failures keeps symbol search far below that public rate budget.
  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  /** Latest base candles per `<ticker>|<baseMs>`, used to seed live aggregators. */
  private readonly baseCandleCache = new Map<string, KLineData[]>();

  /**
   * One WebSocket per active kline stream, keyed by `<symbol>@kline_<interval>`,
   * fanning out to every subscriber of that stream. This lets the chart and the
   * watchlist (and multiple watchlist rows) share a stream without one
   * overwriting another's callback or fighting over a single connection.
   * Aggregated periods share the same base stream, with one aggregator per
   * subscriber inside the {@link BarSubscriberSet}.
   */
  private streams = new Map<
    string,
    { socket: ManagedSocket; subscribers: BarSubscriberSet }
  >();

  /** Lazily fetch & cache the full tradable symbol universe. */
  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      const url = new URL(`${REST}/exchangeInfo`);
      url.searchParams.set("symbolStatus", "TRADING");
      const data = await fetchJson<unknown>(
        url,
        { signal: fetchSignal },
      );
      return mapBinanceExchangeInfoSymbols(data);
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
    const plan = binancePeriodPlan(period);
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
        const url = new URL(`${REST}/klines`);
        url.searchParams.set("symbol", symbol.ticker);
        url.searchParams.set("interval", plan.rest);
        if (effectiveFrom > 0) url.searchParams.set("startTime", String(effectiveFrom));
        // Binance endTime is inclusive; the Datafeed contract is exclusive.
        // The end widens to the bucket boundary so a straddling final candle
        // is complete rather than silently partial.
        url.searchParams.set("endTime", String(Math.max(0, expandedTo - 1)));
        url.searchParams.set("limit", "1000");

        const data = await fetchJson<unknown[][]>(url);
        if (!Array.isArray(data)) throw new Error("Unexpected Binance kline response");
        const candles = sortAndDedupeCandles(data.map(mapBinanceKline));
        if (plan.bucket) {
          const key = `${symbol.ticker}|${plan.baseMs}`;
          mergeBaseCandleCache(
            this.baseCandleCache,
            key,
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

  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void {
    const plan = binancePeriodPlan(period);
    const stream = `${symbol.ticker.toLowerCase()}@kline_${plan.ws}`;

    let aggregator: CandleAggregator | undefined;
    if (plan.bucket) {
      aggregator = new CandleAggregator(plan.bucket);
      const seed = this.baseCandleCache.get(`${symbol.ticker}|${plan.baseMs}`);
      if (seed) aggregator.seed(seed);
    }

    const existing = this.streams.get(stream);
    if (existing) {
      existing.subscribers.add(callback, aggregator);
      return;
    }

    const subscribers = new BarSubscriberSet();
    subscribers.add(callback, aggregator);
    // Raw stream format documented at
    // https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/ws-streams
    const socket = new ManagedSocket(`${WS}/${stream}`, {
      reconnectDelayMs: 1_000,
      onMessage: (raw) => {
        const msg = raw as {
          e?: string;
          k?: { t: number; o: string; h: string; l: string; c: string; v: string; q: string };
        };
        if (msg.e !== "kline" || !msg.k) return;
        const k = msg.k;
        subscribers.publish({
          timestamp: k.t,
          open: parseFloat(k.o),
          high: parseFloat(k.h),
          low: parseFloat(k.l),
          close: parseFloat(k.c),
          volume: parseFloat(k.v),
          turnover: parseFloat(k.q),
        });
      },
    });
    socket.open();
    this.streams.set(stream, { socket, subscribers });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const plan = binancePeriodPlan(period);
    const stream = `${symbol.ticker.toLowerCase()}@kline_${plan.ws}`;
    const entry = this.streams.get(stream);
    if (!entry) return;
    // `unsubscribe` carries no callback identity, but klinecharts pairs one
    // unsubscribe with every successful subscribe. Refcounting therefore keeps
    // a shared stream alive for other chart cells/watchlist consumers.
    entry.subscribers.removeLatest();
    if (entry.subscribers.size > 0) return;
    entry.socket.close();
    this.streams.delete(stream);
  }

  subscribeDepth(
    symbol: SymbolInfo,
    callback: (depth: DepthSnapshot) => void,
  ): () => void {
    // Partial-book stream: a full top-20 snapshot every 100ms (no merge needed).
    const socket = new ManagedSocket(
      `${WS}/${symbol.ticker.toLowerCase()}@depth20@100ms`,
      {
        reconnectDelayMs: 1_000,
        onMessage: (raw) => {
          const msg = raw as {
            bids?: [string, string][];
            asks?: [string, string][];
          };
          if (!Array.isArray(msg.bids) || !Array.isArray(msg.asks)) return;
          const map = (l: [string, string]): DepthLevel => [
            parseFloat(l[0]),
            parseFloat(l[1]),
          ];
          callback({ bids: msg.bids.map(map), asks: msg.asks.map(map) });
        },
      },
    );
    socket.open();
    return () => socket.close();
  }
}
