import { ManagedSocket, notifyListeners, removeLatestListener } from "./ws";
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

const REST = "https://api.bitget.com/api/v2/spot";
const WS = "wss://ws.bitget.com/v2/ws/public";

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / Tether", pricePrecision: 2, volumePrecision: 6 },
  { ticker: "ETHUSDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "SOLUSDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2 },
  { ticker: "XRPUSDT", name: "XRP / Tether", pricePrecision: 4, volumePrecision: 1 },
  { ticker: "DOGEUSDT", name: "Dogecoin / Tether", pricePrecision: 5, volumePrecision: 0 },
];

export interface BitgetPeriodPlan {
  granularity: string;
  wsChannel: string;
  /** When set, subscribe/fetch this base interval and aggregate client-side. */
  aggregateMs?: number;
  baseMs?: number;
}

/**
 * Bitget documents 1/3/5/15/30min, 1/4/6/12h, 1day, 1week and 1M.
 * Source: https://www.bitget.com/docs/catalog/classic-spot-market/classic-spot-market
 */
export function bitgetPeriodPlan(period: TerminalPeriod): BitgetPeriodPlan {
  const { span, type } = period;
  switch (type) {
    case "minute": {
      const supported = [1, 3, 5, 15, 30];
      const minutes = supported.includes(span)
        ? span
        : [...supported].reverse().find((m) => m < span) ?? 1;
      return { granularity: `${minutes}min`, wsChannel: `candle${minutes}m` };
    }
    case "hour":
      if (span === 2) {
        // There is no 2h Bitget granularity despite the terminal offering 2H;
        // build it exactly from two documented 1h candles.
        return {
          granularity: "1h",
          wsChannel: "candle1H",
          aggregateMs: 2 * 3_600_000,
          baseMs: 3_600_000,
        };
      }
      if ([1, 4, 6, 12].includes(span)) {
        return { granularity: `${span}h`, wsChannel: `candle${span}H` };
      }
      return { granularity: "1h", wsChannel: "candle1H" };
    case "day":
      return { granularity: "1day", wsChannel: "candle1D" };
    case "week":
      return { granularity: "1week", wsChannel: "candle1W" };
    case "month":
    case "year":
      return { granularity: "1M", wsChannel: "candle1M" };
    default:
      return { granularity: "1day", wsChannel: "candle1D" };
  }
}

interface BitgetSymbol {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  status: string;
  pricePrecision?: string;
  quantityPrecision?: string;
}

interface BitgetSubscribeArg {
  instType: "SPOT";
  channel: string;
  instId: string;
}

interface BitgetTopicState {
  callbacks: Set<(data: KLineData) => void>;
  refCount: number;
  aggregator?: FixedIntervalCandleAggregator;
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
  private topics = new Map<string, BitgetTopicState>();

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
      return (data.data ?? [])
        .filter((s) => s.status === "online")
        .map<PartialSymbolInfo>((s) => ({
          ticker: s.symbol,
          name: `${s.baseCoin} / ${s.quoteCoin}`,
          shortName: s.symbol,
          pricePrecision: s.pricePrecision
            ? Number.parseInt(s.pricePrecision, 10)
            : 2,
          volumePrecision: s.quantityPrecision
            ? Number.parseInt(s.quantityPrecision, 10)
            : 2,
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
    return this.historyCache.load(
      `${symbol.ticker}|${plan.granularity}|${from}|${to}`,
      async () => {
        // `/market/candles` is limited to a recent granularity-dependent window;
        // older ranges use the documented history endpoint. Try the richer
        // 1000-row endpoint first and fall back only when it has no rows.
        let rows = await this.fetchCandleRows(
          "candles",
          symbol,
          plan,
          from,
          to,
          1000,
        );
        if (rows.length === 0) {
          rows = await this.fetchCandleRows(
            "history-candles",
            symbol,
            plan,
            from,
            to,
            200,
          );
        }
        const candles = sortAndDedupeCandles(
          rows.map(mapBitgetKline).filter((bar) => bar.timestamp < to),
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
            const baseBar = mapBitgetKline(k);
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
    const plan = bitgetPeriodPlan(period);
    const arg = this.argFor(symbol, period);
    const key = this.topicKey(arg);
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
    if (socket.isOpen()) socket.send({ op: "subscribe", args: [arg] });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const arg = this.argFor(symbol, period);
    const key = this.topicKey(arg);
    const state = this.topics.get(key);
    if (!state) return;
    state.refCount -= 1;
    if (state.refCount > 0) {
      removeLatestListener(state.callbacks);
      return;
    }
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
