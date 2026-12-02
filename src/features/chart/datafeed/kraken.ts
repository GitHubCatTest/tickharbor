import { ManagedSocket, notifyListeners, removeLatestListener } from "./ws";
import { OrderBookState } from "./orderbook";
import { filterSymbolUniverse, SEARCH_MATCH_LIMIT } from "./search-utils";
import { fetchJson } from "./http";
import { InFlightCache, UniverseCache } from "./cache";
import {
  aggregateCandles,
  filterCandleWindow,
  FixedIntervalCandleAggregator,
  sortAndDedupeCandles,
} from "./candles";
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

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTC/USD", name: "Bitcoin / US Dollar", pricePrecision: 1, volumePrecision: 8 },
  { ticker: "ETH/USD", name: "Ethereum / US Dollar", pricePrecision: 2, volumePrecision: 8 },
  { ticker: "SOL/USD", name: "Solana / US Dollar", pricePrecision: 3, volumePrecision: 4 },
];

export interface KrakenPeriodPlan {
  /** REST interval in minutes / websocket `interval` parameter. */
  interval: number;
  aggregateMs?: number;
  baseMs?: number;
}

/**
 * Kraken supports 1, 5, 15, 30, 60, 240, 1440, 10080 and 21600 minutes.
 * Sources:
 * https://docs.kraken.com/api-reference/market-data/get-ohlc-data
 * https://docs.kraken.com/exchange/api-reference/spot-websocket-v2/ohlc
 */
export function krakenPeriodPlan(period: TerminalPeriod): KrakenPeriodPlan {
  const { span, type } = period;
  switch (type) {
    case "minute": {
      const supported = [1, 5, 15, 30];
      return {
        interval: supported.includes(span)
          ? span
          : [...supported].reverse().find((m) => m < span) ?? 1,
      };
    }
    case "hour":
      if (span === 1) return { interval: 60 };
      if (span === 2) {
        // Kraken has no 120-minute interval, so construct the terminal's 2H
        // period exactly from two documented 60-minute candles.
        return {
          interval: 60,
          aggregateMs: 2 * 3_600_000,
          baseMs: 3_600_000,
        };
      }
      return { interval: span >= 4 ? 240 : 60 };
    case "day":
      return { interval: 1440 };
    case "week":
      return { interval: 10080 };
    case "month":
    case "year":
      // Kraken's largest documented interval is 21600 minutes (15 days), not a
      // calendar month; use the closest documented coarse interval.
      return { interval: 21600 };
    default:
      return { interval: 1440 };
  }
}

interface KrakenPairRaw {
  altname?: string;
  wsname?: string;
  aclass_base?: string;
  base?: string;
  quote?: string;
  pair_decimals?: number;
  lot_decimals?: number;
  status?: string;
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

interface KrakenTopicState {
  callbacks: Set<(data: KLineData) => void>;
  refCount: number;
  aggregator?: FixedIntervalCandleAggregator;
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
  private readonly topics = new Map<string, KrakenTopicState>();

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

      return Object.entries(data.result ?? {})
        .filter(([, pair]) => pair.status === "online" && pair.aclass_base === "currency")
        .map<PartialSymbolInfo>(([ticker, pair]) => ({
          ticker,
          name: `${pair.base ?? ticker.split("/")[0]} / ${pair.quote ?? ticker.split("/")[1]}`,
          shortName: pair.altname ?? ticker,
          pricePrecision: pair.pair_decimals ?? 2,
          volumePrecision: pair.lot_decimals ?? 4,
        }))
        .sort((a, b) => a.ticker.localeCompare(b.ticker));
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
    return this.historyCache.load(
      `${symbol.ticker}|${plan.interval}|${from}|${to}`,
      async () => {
        const intervalMs = plan.interval * 60_000;
        const lookbackMs = KRAKEN_ROW_LIMIT * intervalMs;
        // OHLC exposes `since`, not an end bound, and returns at most 720 rows.
        // Ask for a window ending at `to`, then apply the exclusive end locally.
        // Source: https://docs.kraken.com/api-reference/market-data/get-ohlc-data
        const sinceMs = from > 0 ? from : Math.max(0, to - lookbackMs);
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
        const candles = sortAndDedupeCandles(
          (rows ?? [])
            .map(mapKrakenOhlcRow)
            .filter((bar) => bar.timestamp < to && (from <= 0 || bar.timestamp >= from)),
        );
        if (plan.aggregateMs && plan.baseMs) {
          const key = `${symbol.ticker}|${plan.baseMs}`;
          const factor = Math.ceil(plan.aggregateMs / plan.baseMs);
          // Keep only the latest few base candles: enough to seed the current
          // aggregate, without letting forward-pagination responses overwrite
          // fresher seeds or grow the cache for every scrolled window.
          const merged = sortAndDedupeCandles([
            ...(this.baseCandleCache.get(key) ?? []),
            ...candles,
          ]);
          this.baseCandleCache.set(key, merged.slice(-(factor + 1)));
        }
        const output = plan.aggregateMs
          ? aggregateCandles(candles, plan.aggregateMs)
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
            const baseBar = mapKrakenWsCandle(candle);
            const bar = state.aggregator ? state.aggregator.push(baseBar) : baseBar;
            if (bar) notifyListeners(state.callbacks, bar);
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
    const existing = this.topics.get(key);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }

    let aggregator: FixedIntervalCandleAggregator | undefined;
    if (plan.aggregateMs) {
      aggregator = new FixedIntervalCandleAggregator(plan.aggregateMs);
      const seed = plan.baseMs
        ? this.baseCandleCache.get(`${symbol.ticker}|${plan.baseMs}`)
        : undefined;
      if (seed) aggregator.seed(seed);
    }
    this.topics.set(key, {
      callbacks: new Set([callback]),
      refCount: 1,
      aggregator,
    });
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
    state.refCount -= 1;
    if (state.refCount > 0) {
      removeLatestListener(state.callbacks);
      return;
    }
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
