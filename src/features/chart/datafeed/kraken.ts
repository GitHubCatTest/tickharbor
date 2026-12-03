import { ManagedSocket } from "./ws";
import { OrderBookState } from "./orderbook";
import { filterSymbolUniverse, SEARCH_MATCH_LIMIT } from "./search-utils";
import {
  parseAssetCode,
  parseNonNegativeInt,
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

const REST = "https://api.kraken.com/0/public";
const WS = "wss://ws.kraken.com/v2";
const KRAKEN_ROW_LIMIT = 720;

/** Static identity metadata for the offline fallback list (numeric constraints are deliberately omitted: they must come from live venue data). */
function fallbackSpotMeta(baseAsset: string, quoteAsset: string): VenueSymbolMetadata {
  return { baseAsset, quoteAsset, marketType: "spot", status: "unknown" };
}

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTC/USD", name: "Bitcoin / US Dollar", pricePrecision: 1, volumePrecision: 8, metadata: fallbackSpotMeta("BTC", "USD") },
  { ticker: "ETH/USD", name: "Ethereum / US Dollar", pricePrecision: 2, volumePrecision: 8, metadata: fallbackSpotMeta("ETH", "USD") },
  { ticker: "SOL/USD", name: "Solana / US Dollar", pricePrecision: 3, volumePrecision: 4, metadata: fallbackSpotMeta("SOL", "USD") },
];

export type KrakenPeriodPlan = NativePeriodPlan<number> & {
  /** REST interval in minutes / websocket `interval` parameter. */
  interval: number;
};

/**
 * Kraken supports 1, 5, 15, 30, 60, 240, 1440, 10080 and 21600 minutes.
 * Sources:
 * https://docs.kraken.com/api-reference/market-data/get-ohlc-data
 * https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/ohlc
 *
 * 21600 minutes is 15 days — not a calendar month — so it is never used as a
 * month substitute: calendar months/years are instead aggregated exactly from
 * the documented daily interval. 10080 (one week) is handled outside the
 * fixed solver grid.
 */
const NATIVE_MINUTES = [1, 5, 15, 30, 60, 240, 1440];

function minutePlan(interval: number, bucket?: KrakenPeriodPlan["bucket"]): KrakenPeriodPlan {
  return {
    rest: interval,
    ws: interval,
    interval,
    baseMs: interval * 60_000,
    bucket,
  };
}

/**
 * Exact period plan for Kraken. Native intervals are used verbatim; missing
 * ones (3m, 10m, 45m, 2h, 3h, 6h, 8h, 12h) are aggregated deterministically
 * from the largest documented base interval that evenly divides the target,
 * and calendar months/years are built from daily candles because Kraken has
 * no true calendar-month interval.
 */
export function krakenPeriodPlan(period: TerminalPeriod): KrakenPeriodPlan {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") {
    const choice = pickFixedBase(target.minutes, NATIVE_MINUTES);
    return minutePlan(
      choice.baseMinutes,
      choice.factor > 1 ? fixedBucket(target.minutes) : undefined,
    );
  }
  if (target.kind === "week") {
    return minutePlan(10080, multiWeekBucket(target.step));
  }
  const calendar = planCalendarTarget(target, { month: false });
  // Kraken has no calendar-month interval; both months and years aggregate
  // the documented daily base (1440) client-side.
  return minutePlan(1440, calendar.bucket);
}

interface KrakenPairRaw {
  altname?: string;
  wsname?: string;
  aclass_base?: string;
  base?: string;
  quote?: string;
  pair_decimals?: number;
  lot_decimals?: number;
  ordermin?: string;
  costmin?: string;
  tick_size?: string;
  status?: string;
}

/**
 * Strictly map the untrusted `/AssetPairs` result record. Entries without a
 * valid key/base/quote identity or a non-online status are dropped. Kraken
 * documents `ordermin` (minimum order volume in base units), `costmin`
 * (minimum order cost in quote units) and optionally `tick_size`; when the
 * tick size is absent the price increment falls back to 10^-pair_decimals,
 * and the quantity step likewise to 10^-lot_decimals. `wsname` is the
 * websocket-native symbol form. Source:
 * https://docs.kraken.com/api-reference/market-data/get-tradable-asset-pairs
 */
export function mapKrakenAssetPairs(result: unknown): PartialSymbolInfo[] {
  if (!result || typeof result !== "object" || Array.isArray(result)) return [];
  const out: PartialSymbolInfo[] = [];
  for (const [key, value] of Object.entries(result as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const pair = value as KrakenPairRaw & Record<string, unknown>;
    const ticker = parseVenueSymbol(key);
    if (!ticker) continue;
    if (pair.status !== "online" || pair.aclass_base !== "currency") continue;

    const fallbackBase = ticker.split("/")[0];
    const fallbackQuote = ticker.split("/")[1];
    const baseAsset = parseAssetCode(pair.base) ?? parseAssetCode(fallbackBase);
    const quoteAsset = parseAssetCode(pair.quote) ?? parseAssetCode(fallbackQuote);
    if (!baseAsset || !quoteAsset) continue;

    const priceDigits = parseNonNegativeInt(pair.pair_decimals);
    const quantityDigits = parseNonNegativeInt(pair.lot_decimals);
    const explicitTick = parsePositiveNumber(pair.tick_size);
    const tickSize =
      explicitTick ??
      (priceDigits !== undefined ? 1 / 10 ** priceDigits : undefined);
    const stepSize =
      quantityDigits !== undefined ? 1 / 10 ** quantityDigits : undefined;
    const minQuantity = parsePositiveNumber(pair.ordermin);
    const minNotional = parsePositiveNumber(pair.costmin);

    const metadata: VenueSymbolMetadata = {
      baseAsset,
      quoteAsset,
      marketType: "spot",
      // The assetVersion=1 result key is what this adapter passes to both REST
      // (`pair`) and websocket v2 subscriptions. Kraken's `wsname` canonical
      // form (e.g. XBT/USD) is deliberately not exposed here: surfacing it as
      // the venue symbol would describe a string the terminal never uses.
      venueSymbol: ticker,
      status: "trading",
      statusText: typeof pair.status === "string" ? pair.status : undefined,
    };
    if (tickSize !== undefined) metadata.tickSize = tickSize;
    if (stepSize !== undefined) metadata.stepSize = stepSize;
    if (minQuantity !== undefined) metadata.minQuantity = minQuantity;
    if (minNotional !== undefined) metadata.minNotional = minNotional;

    out.push({
      ticker,
      name: `${baseAsset} / ${quoteAsset}`,
      shortName: typeof pair.altname === "string" && pair.altname.trim() ? pair.altname : ticker,
      pricePrecision: priceDigits ?? 2,
      volumePrecision: quantityDigits ?? 4,
      metadata,
    });
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

/** `[time(seconds), open, high, low, close, vwap, volume, count]`. */
export function mapKrakenOhlcRow(k: readonly unknown[]): KLineData {
  const vwap = parseFloat(String(k[5]));
  const volume = parseFloat(String(k[6]));
  return {
    timestamp: Number(k[0]) * 1000,
    open: parseFloat(String(k[1])),
    high: parseFloat(String(k[2])),
    low: parseFloat(String(k[3])),
    close: parseFloat(String(k[4])),
    volume,
    turnover: Number.isFinite(vwap) && Number.isFinite(volume) ? vwap * volume : undefined,
  };
}

interface KrakenWsCandle {
  symbol?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vwap?: number;
  volume: number;
  interval_begin: string;
  interval: number;
}

export function mapKrakenWsCandle(k: KrakenWsCandle): KLineData {
  return {
    timestamp: Date.parse(k.interval_begin),
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
    turnover:
      typeof k.vwap === "number" && Number.isFinite(k.vwap)
        ? k.vwap * k.volume
        : undefined,
  };
}



export class KrakenDataSource implements DataSource {
  readonly id = "kraken";
  readonly label = "Kraken";

  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  private readonly baseCandleCache = new Map<string, KLineData[]>();
  private socket: ManagedSocket | null = null;
  private readonly topics = new Map<string, BarSubscriberSet>();

  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      const url = new URL(`${REST}/AssetPairs`);
      // assetVersion=1 makes keys/base/quote use display names (BTC/USD), which
      // is also the websocket v2 symbol format. Source:
      // https://docs.kraken.com/api-reference/market-data/get-tradable-asset-pairs
      url.searchParams.set("assetVersion", "1");
      url.searchParams.set("aclass_base", "currency");
      const data = await fetchJson<{
        error?: string[];
        result?: Record<string, KrakenPairRaw>;
      }>(url, { signal: fetchSignal });
      if (data.error?.length) throw new Error(`Kraken AssetPairs failed: ${data.error[0]}`);

      return mapKrakenAssetPairs(data.result);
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
    const plan = krakenPeriodPlan(period);
    const cacheId = `${symbol.ticker}|${plan.interval}|${plan.bucket ? bucketKey(plan.bucket) : "native"}|${from}|${to}`;
    return this.historyCache.load(
      cacheId,
      async () => {
        const intervalMs = plan.interval * 60_000;
        const lookbackMs = KRAKEN_ROW_LIMIT * intervalMs;
        // OHLC exposes `since`, not an end bound, and returns at most 720 rows.
        // Ask for a window ending at `to`, then apply the exclusive end locally.
        // Widening the lower bound to the start of its bucket keeps the first
        // aggregated candle complete instead of silently dropping early parts.
        // Source: https://docs.kraken.com/api-reference/market-data/get-ohlc-data
        const expandedFrom = expandFromForBucket(plan.bucket, from);
        // Unbounded windows are row-limit anchored; align their start to the
        // bucket grid so the oldest aggregate is complete, never partial.
        const alignedStart = plan.bucket
          ? alignedLookbackStartMs(plan.bucket, intervalMs, KRAKEN_ROW_LIMIT, to)
          : Math.max(0, to - lookbackMs);
        const sinceMs = expandedFrom > 0 ? expandedFrom : alignedStart;
        const url = new URL(`${REST}/OHLC`);
        url.searchParams.set("pair", symbol.ticker);
        url.searchParams.set("interval", String(plan.interval));
        url.searchParams.set("since", String(Math.floor(sinceMs / 1000)));
        url.searchParams.set("assetVersion", "1");

        const data = await fetchJson<{
          error?: string[];
          result?: Record<string, unknown>;
        }>(url);
        if (data.error?.length) throw new Error(`Kraken OHLC failed: ${data.error[0]}`);
        const rows = Object.values(data.result ?? {}).find(Array.isArray) as
          | unknown[][]
          | undefined;
        // Kraken has no end bound, so rows already extend past `to`; keep the
        // base candles through the end of the straddling bucket so the final
        // aggregate is complete rather than silently partial.
        const expandedTo = expandToForBucket(plan.bucket, to);
        const candles = sortAndDedupeCandles(
          (rows ?? [])
            .map(mapKrakenOhlcRow)
            .filter((bar) => bar.timestamp < expandedTo),
        );
        if (plan.bucket) {
          // Keep only the latest few base candles: enough to seed the current
          // aggregate, without letting forward-pagination responses overwrite
          // fresher seeds or grow the cache for every scrolled window.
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

  private topicKey(symbol: string, interval: number): string {
    return `${symbol}|${interval}`;
  }

  private ensureSocket(): ManagedSocket {
    if (!this.socket) {
      this.socket = new ManagedSocket(WS, {
        // Kraken documents an application-level ping and recommends sending it
        // at least every 60 seconds. Source:
        // https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/ping
        ping: () => ({ method: "ping" }),
        pingIntervalMs: 50_000,
        livenessTimeoutMs: 120_000,
        onOpen: () => {
          for (const key of this.topics.keys()) {
            const [symbol, interval] = key.split("|");
            this.socket?.send({
              method: "subscribe",
              params: {
                channel: "ohlc",
                symbol: [symbol],
                interval: Number(interval),
                snapshot: false,
              },
            });
          }
        },
        onMessage: (raw) => {
          const msg = raw as {
            channel?: string;
            data?: KrakenWsCandle[];
          };
          if (msg.channel !== "ohlc" || !Array.isArray(msg.data)) return;
          for (const candle of msg.data) {
            if (!candle.symbol) continue;
            const state = this.topics.get(this.topicKey(candle.symbol, candle.interval));
            if (!state) continue;
            state.publish(mapKrakenWsCandle(candle));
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
    const plan = krakenPeriodPlan(period);
    const key = this.topicKey(symbol.ticker, plan.interval);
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
    // History is already loaded by the chart loader, so suppress Kraken's
    // optional initial snapshot and stream only live trade-driven updates.
    if (socket.isOpen()) {
      socket.send({
        method: "subscribe",
        params: {
          channel: "ohlc",
          symbol: [symbol.ticker],
          interval: plan.interval,
          snapshot: false,
        },
      });
    }
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const plan = krakenPeriodPlan(period);
    const key = this.topicKey(symbol.ticker, plan.interval);
    const state = this.topics.get(key);
    if (!state) return;
    state.removeLatest();
    if (state.size > 0) return;
    this.topics.delete(key);
    if (this.socket?.isOpen()) {
      this.socket.send({
        method: "unsubscribe",
        params: {
          channel: "ohlc",
          symbol: [symbol.ticker],
          interval: plan.interval,
        },
      });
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
    const book = new OrderBookState();
    const socket = new ManagedSocket(WS, {
      ping: () => ({ method: "ping" }),
      pingIntervalMs: 50_000,
      livenessTimeoutMs: 120_000,
      onOpen: () => socket.send({
        method: "subscribe",
        params: { channel: "book", symbol: [symbol.ticker], depth: 10, snapshot: true },
      }),
      onMessage: (raw) => {
        const msg = raw as {
          channel?: string;
          type?: string;
          data?: Array<{
            symbol?: string;
            bids?: Array<{ price: number; qty: number }>;
            asks?: Array<{ price: number; qty: number }>;
          }>;
        };
        if (msg.channel !== "book" || !Array.isArray(msg.data)) return;
        // Snapshot/update schema and object-level fields documented at
        // https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/book
        for (const update of msg.data) {
          if (update.symbol !== symbol.ticker) continue;
          const bids = (update.bids ?? []).map((l) => [String(l.price), String(l.qty)]);
          const asks = (update.asks ?? []).map((l) => [String(l.price), String(l.qty)]);
          if (msg.type === "snapshot") book.applySnapshot(bids, asks);
          else book.applyDelta(bids, asks);
          book.truncate(10);
        }
        callback(book.top(10));
      },
    });
    socket.open();
    return () => socket.close();
  }
}
