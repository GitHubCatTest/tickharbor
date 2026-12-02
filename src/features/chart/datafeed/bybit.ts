import { ManagedSocket, notifyListeners, removeLatestListener } from "./ws";
import { OrderBookState } from "./orderbook";
import { filterSymbolUniverse, precisionFromStep, SEARCH_MATCH_LIMIT } from "./search-utils";
import { fetchJson } from "./http";
import { InFlightCache, UniverseCache } from "./cache";
import { filterCandleWindow, sortAndDedupeCandles } from "./candles";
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

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / Tether", pricePrecision: 2, volumePrecision: 6 },
  { ticker: "ETHUSDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "SOLUSDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2 },
];

/** Our period → Bybit kline interval (minutes, or D/W/M). */
export function bybitPeriodToInterval(period: TerminalPeriod): string {
  const { span, type } = period;
  if (type === "minute" || type === "hour") {
    // Intervals documented at https://bybit-exchange.github.io/docs/v5/market/kline
    const supported = [1, 3, 5, 15, 30, 60, 120, 240, 360, 720];
    const total = type === "hour" ? span * 60 : span;
    const minutes = supported.includes(total)
      ? total
      : [...supported].reverse().find((m) => m < total) ?? 1;
    return String(minutes);
  }
  switch (type) {
    case "day":
      return "D";
    case "week":
      return "W";
    case "month":
    case "year":
      return "M";
    default:
      return "D";
  }
}

function precisionFromStepLocal(step: string): number {
  return precisionFromStep(step);
}

interface BybitInstrument {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  status: string;
  priceFilter: { tickSize: string };
  lotSizeFilter: { basePrecision: string };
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

  private socket: ManagedSocket | null = null;
  private topics = new Map<
    string,
    { callbacks: Set<(data: KLineData) => void>; refCount: number }
  >();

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
      return (data.result?.list ?? [])
        .filter((s) => s.status === "Trading")
        .map<PartialSymbolInfo>((s) => ({
          ticker: s.symbol,
          name: `${s.baseCoin} / ${s.quoteCoin}`,
          shortName: s.symbol,
          pricePrecision: s.priceFilter?.tickSize
            ? precisionFromStepLocal(s.priceFilter.tickSize)
            : 2,
          volumePrecision: s.lotSizeFilter?.basePrecision
            ? precisionFromStepLocal(s.lotSizeFilter.basePrecision)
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

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const interval = bybitPeriodToInterval(period);
    return this.historyCache.load(
      `${symbol.ticker}|${interval}|${from}|${to}`,
      async () => {
        const url = new URL(`${REST}/market/kline`);
        url.searchParams.set("category", "spot");
        url.searchParams.set("symbol", symbol.ticker);
        url.searchParams.set("interval", interval);
        if (from > 0) url.searchParams.set("start", String(from));
        url.searchParams.set("end", String(Math.max(0, to - 1)));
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
        return filterCandleWindow(sortAndDedupeCandles((data.result?.list ?? []).map(mapBybitKline)), from, to);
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
            notifyListeners(topic.callbacks, {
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
    const topic = `kline.${bybitPeriodToInterval(period)}.${symbol.ticker}`;
    const existing = this.topics.get(topic);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }
    this.topics.set(topic, { callbacks: new Set([callback]), refCount: 1 });
    const socket = this.ensureSocket();
    if (socket.isOpen()) socket.send({ op: "subscribe", args: [topic] });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const topic = `kline.${bybitPeriodToInterval(period)}.${symbol.ticker}`;
    const state = this.topics.get(topic);
    if (!state) return;
    state.refCount -= 1;
    if (state.refCount > 0) {
      removeLatestListener(state.callbacks);
      return;
    }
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
