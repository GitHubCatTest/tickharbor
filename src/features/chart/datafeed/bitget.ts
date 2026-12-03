import { ManagedSocket } from "./ws";
import { filterSymbolUniverse, SEARCH_MATCH_LIMIT } from "./search-utils";
import {
  parseAssetCode,
  parseNonNegativeInt,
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

const REST = "https://api.bitget.com/api/v2/spot";
const WS = "wss://ws.bitget.com/v2/ws/public";

/** Static identity metadata for the offline fallback list (numeric constraints are deliberately omitted: they must come from live venue data). */
function fallbackSpotMeta(baseAsset: string, quoteAsset: string): VenueSymbolMetadata {
  return { baseAsset, quoteAsset, marketType: "spot", status: "unknown" };
}

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / Tether", pricePrecision: 2, volumePrecision: 6, metadata: fallbackSpotMeta("BTC", "USDT") },
  { ticker: "ETHUSDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5, metadata: fallbackSpotMeta("ETH", "USDT") },
  { ticker: "SOLUSDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2, metadata: fallbackSpotMeta("SOL", "USDT") },
  { ticker: "XRPUSDT", name: "XRP / Tether", pricePrecision: 4, volumePrecision: 1, metadata: fallbackSpotMeta("XRP", "USDT") },
  { ticker: "DOGEUSDT", name: "Dogecoin / Tether", pricePrecision: 5, volumePrecision: 0, metadata: fallbackSpotMeta("DOGE", "USDT") },
];

export type BitgetPeriodPlan = NativePeriodPlan<string> & {
  /** REST granularity of the native base interval (same value as `rest`). */
  granularity: string;
  /** Websocket candle channel of the native base interval. */
  wsChannel: string;
};

/**
 * Bitget documents 1/3/5/15/30min, 1/4/6/12h, 1day, 1week and 1M.
 * Source: https://www.bitget.com/docs/catalog/classic-spot-market/classic-spot-market
 * 1440 represents the daily candle inside the solver grid so multi-day spans
 * aggregate exactly from it.
 */
const NATIVE_MINUTES = [1, 3, 5, 15, 30, 60, 240, 360, 720, 1440];

function formatGranularity(minutes: number): string {
  if (minutes <= 30) return `${minutes}min`;
  if (minutes < 1440) return `${minutes / 60}h`;
  return "1day";
}

function formatWsChannel(minutes: number): string {
  if (minutes <= 30) return `candle${minutes}m`;
  if (minutes < 1440) return `candle${minutes / 60}H`;
  return "candle1D";
}

function minutePlan(choice: { baseMinutes: number }, bucket?: BitgetPeriodPlan["bucket"]): BitgetPeriodPlan {
  const granularity = formatGranularity(choice.baseMinutes);
  return {
    rest: granularity,
    ws: formatWsChannel(choice.baseMinutes),
    baseMs: choice.baseMinutes * 60_000,
    bucket,
    granularity,
    wsChannel: formatWsChannel(choice.baseMinutes),
  };
}

function namedPlan(
  granularity: string,
  wsChannel: string,
  baseMs: number,
  bucket?: BitgetPeriodPlan["bucket"],
): BitgetPeriodPlan {
  return { rest: granularity, ws: wsChannel, baseMs, bucket, granularity, wsChannel };
}

/**
 * Exact period plan for Bitget. Native granularities are used verbatim;
 * missing ones (10m, 45m, 2h, 3h, 8h, years, ...) are aggregated
 * deterministically from the largest documented base interval that evenly
 * divides the target.
 */
export function bitgetPeriodPlan(period: TerminalPeriod): BitgetPeriodPlan {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") {
    const choice = pickFixedBase(target.minutes, NATIVE_MINUTES);
    return minutePlan(
      choice,
      choice.factor > 1 ? fixedBucket(target.minutes) : undefined,
    );
  }
  if (target.kind === "week") {
    return namedPlan("1week", "candle1W", 7 * 86_400_000, multiWeekBucket(target.step));
  }
  const calendar = planCalendarTarget(target, { month: true });
  return namedPlan("1M", "candle1M", calendar.baseMs, calendar.bucket);
}

interface BitgetSymbol {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  status: string;
  pricePrecision?: string;
  quantityPrecision?: string;
  minTradeUSDT?: string;
  openTime?: string;
}

/** 10^-digits, exact for the small non-negative digit counts venues report. */
function pow10Negative(digits: number): number {
  return 1 / 10 ** digits;
}

/**
 * Strictly map the untrusted `/public/symbols` list. Rows without valid
 * symbol/base/quote identity or a non-online status are dropped. Bitget
 * reports precision as decimal digit counts (not increments), so tick/step
 * sizes are derived as 10^-digits. `minTradeUSDT` is documented as the
 * minimum order value in USDT — it is only exported as `minNotional` for
 * USDT-quoted pairs where the units match exactly. `openTime` is the listing
 * time in epoch milliseconds. `minTradeAmount` is documented as obsolete and
 * intentionally ignored. Source:
 * https://www.bitget.com/docs/catalog/classic-spot-market/classic-spot-market
 */
export function mapBitgetSpotSymbols(list: unknown): PartialSymbolInfo[] {
  if (!Array.isArray(list)) return [];
  const out: PartialSymbolInfo[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Partial<BitgetSymbol> & Record<string, unknown>;
    const ticker = parseVenueSymbol(raw.symbol);
    const baseAsset = parseAssetCode(raw.baseCoin);
    const quoteAsset = parseAssetCode(raw.quoteCoin);
    if (!ticker || !baseAsset || !quoteAsset) continue;
    if (raw.status !== "online") continue;

    const priceDigits = parseNonNegativeInt(raw.pricePrecision);
    const quantityDigits = parseNonNegativeInt(raw.quantityPrecision);
    const tickSize = priceDigits !== undefined ? pow10Negative(priceDigits) : undefined;
    const stepSize = quantityDigits !== undefined ? pow10Negative(quantityDigits) : undefined;
    const listedAt = parseTimestampMs(raw.openTime);
    // minTradeUSDT is USDT-denominated; exporting it for non-USDT quotes
    // would state a wrong unit, so it is deliberately dropped there.
    const minNotional =
      quoteAsset === "USDT" ? parsePositiveNumber(raw.minTradeUSDT) : undefined;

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
    if (listedAt !== undefined) metadata.listedAt = listedAt;

    out.push({
      ticker,
      name: `${baseAsset} / ${quoteAsset}`,
      shortName: ticker,
      pricePrecision: priceDigits ?? 2,
      volumePrecision: quantityDigits ?? 2,
      metadata,
    });
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

interface BitgetSubscribeArg {
  instType: "SPOT";
  channel: string;
  instId: string;
}



/** `[timestamp, open, high, low, close, baseVolume, usdtVolume, quoteVolume]`. */
export function mapBitgetKline(k: readonly string[]): KLineData {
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

export class BitgetDataSource implements DataSource {
  readonly id = "bitget";
  readonly label = "Bitget";

  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  private readonly baseCandleCache = new Map<string, KLineData[]>();

  private socket: ManagedSocket | null = null;
  private topics = new Map<string, BarSubscriberSet>();

  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      // Symbol endpoint shape/rate limit documented at
      // https://www.bitget.com/docs/catalog/classic-spot-market/classic-spot-market
      const data = await fetchJson<{ code?: string; msg?: string; data?: BitgetSymbol[] }>(
        `${REST}/public/symbols`,
        { signal: fetchSignal },
      );
      if (data.code !== undefined && data.code !== "00000") {
        throw new Error(`Bitget symbols failed: ${data.msg ?? data.code}`);
      }
      return mapBitgetSpotSymbols(data.data);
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
    plan: BitgetPeriodPlan,
    from: number,
    to: number,
    limit: number,
  ): Promise<string[][]> {
    const url = new URL(`${REST}/market/${path}`);
    url.searchParams.set("symbol", symbol.ticker);
    url.searchParams.set("granularity", plan.granularity);
    if (from > 0 && path === "candles") url.searchParams.set("startTime", String(from));
    // Bitget documents endTime as "before this timestamp" (exclusive), matching
    // the Datafeed contract.
    url.searchParams.set("endTime", String(to));
    url.searchParams.set("limit", String(limit));

    const data = await fetchJson<{ code?: string; msg?: string; data?: string[][] }>(url);
    if (data.code !== undefined && data.code !== "00000") {
      throw new Error(`Bitget ${path} failed: ${data.msg ?? data.code}`);
    }
    return data.data ?? [];
  }

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const plan = bitgetPeriodPlan(period);
    const cacheId = `${symbol.ticker}|${plan.granularity}|${plan.bucket ? bucketKey(plan.bucket) : "native"}|${from}|${to}`;
    return this.historyCache.load(
      cacheId,
      async () => {
        // `/market/candles` is limited to a recent granularity-dependent window;
        // older ranges use the documented history endpoint. Try the richer
        // 1000-row endpoint first and fall back only when it has no rows.
        // Widening the lower bound to the start of its bucket keeps the first
        // aggregated candle complete instead of silently dropping early parts.
        const expandedFrom = expandFromForBucket(plan.bucket, from);
        // The end widens to the bucket boundary so a straddling final candle
        // is complete rather than silently partial.
        const expandedTo = expandToForBucket(plan.bucket, to);
        // Unbounded windows are row-limit anchored; align their start to the
        // bucket grid so the oldest aggregate is complete, never partial.
        const effectiveFrom = expandedFrom > 0
          ? expandedFrom
          : plan.bucket
            ? alignedLookbackStartMs(plan.bucket, plan.baseMs, 1000, expandedTo)
            : 0;
        let rows = await this.fetchCandleRows(
          "candles",
          symbol,
          plan,
          effectiveFrom,
          expandedTo,
          1000,
        );
        if (rows.length === 0) {
          rows = await this.fetchCandleRows(
            "history-candles",
            symbol,
            plan,
            effectiveFrom,
            expandedTo,
            200,
          );
        }
        const candles = sortAndDedupeCandles(
          rows.map(mapBitgetKline).filter((bar) => bar.timestamp < expandedTo),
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

  private topicKey(arg: BitgetSubscribeArg): string {
    return `${arg.instType}|${arg.channel}|${arg.instId}`;
  }

  private argFor(symbol: SymbolInfo, period: TerminalPeriod): BitgetSubscribeArg {
    const plan = bitgetPeriodPlan(period);
    return {
      instType: "SPOT",
      channel: plan.wsChannel,
      instId: symbol.ticker,
    };
  }

  private ensureSocket(): ManagedSocket {
    if (!this.socket) {
      this.socket = new ManagedSocket(WS, {
        ping: () => "ping",
        pingIntervalMs: 30_000,
        livenessTimeoutMs: 90_000,
        onOpen: () => {
          for (const key of this.topics.keys()) {
            const [instType, channel, instId] = key.split("|");
            this.socket?.send({
              op: "subscribe",
              args: [{ instType, channel, instId }],
            });
          }
        },
        onMessage: (raw) => {
          const msg = raw as {
            action?: string;
            arg?: BitgetSubscribeArg;
            data?: string[][];
          };
          if (!msg.arg || !msg.data?.length) return;
          const state = this.topics.get(this.topicKey(msg.arg));
          if (!state) return;
          for (const k of msg.data) {
            state.publish(mapBitgetKline(k));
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
    const plan = bitgetPeriodPlan(period);
    const arg = this.argFor(symbol, period);
    const key = this.topicKey(arg);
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
    const key = this.topicKey(arg);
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
    const arg: BitgetSubscribeArg = {
      instType: "SPOT",
      channel: "books5",
      instId: symbol.ticker,
    };
    const socket = new ManagedSocket(WS, {
      ping: () => "ping",
      pingIntervalMs: 30_000,
      livenessTimeoutMs: 90_000,
      onOpen: () => socket.send({ op: "subscribe", args: [arg] }),
      onMessage: (raw) => {
        const msg = raw as {
          action?: string;
          arg?: BitgetSubscribeArg;
          data?: Array<{ bids?: string[][]; asks?: string[][] }>;
        };
        if (msg.arg?.channel !== "books5" || msg.arg.instId !== symbol.ticker || !msg.data) {
          return;
        }
        // `books5` is documented as a complete 5-level snapshot on every push.
        // Source: https://www.bitget.com/legacy-docs/classic/spot/websocket/public/Depth-Channel
        for (const d of msg.data) {
          if (!Array.isArray(d.bids) || !Array.isArray(d.asks)) continue;
          callback({
            bids: d.bids.map(([price, size]) => [parseFloat(price), parseFloat(size)]),
            asks: d.asks.map(([price, size]) => [parseFloat(price), parseFloat(size)]),
          });
        }
      },
    });
    socket.open();
    return () => socket.close();
  }
}
