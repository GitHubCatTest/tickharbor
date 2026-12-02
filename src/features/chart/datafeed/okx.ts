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

const REST = "https://openapi.okx.com/api/v5";
// Candle channels moved to /business in 2023, and OKX retired explicit port
// 8443 in 2026. Order books remain on /public. Sources:
// https://www.okx.com/en-us/help/changes-to-v5-api-websocket-subscription-parameter-and-url
// https://www.okx.com/en-us/help/okx-websocket-port-8443-discontinuation-announcement
const WS_BUSINESS = "wss://ws.okx.com/ws/v5/business";
const WS_PUBLIC = "wss://ws.okx.com/ws/v5/public";

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTC-USDT", name: "Bitcoin / Tether", pricePrecision: 1, volumePrecision: 6 },
  { ticker: "ETH-USDT", name: "Ethereum / Tether", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "SOL-USDT", name: "Solana / Tether", pricePrecision: 3, volumePrecision: 2 },
];

/** Our period → OKX bar string (1m / 1H / 1Dutc / 1Wutc / 1Mutc). */
export function okxPeriodToBar(period: TerminalPeriod): string {
  const { span, type } = period;
  switch (type) {
    case "minute": {
      const supported = [1, 3, 5, 15, 30];
      const minutes = supported.includes(span)
        ? span
        : [...supported].reverse().find((m) => m < span) ?? 1;
      return `${minutes}m`;
    }
    case "hour": {
      // Documented hour bars are 1H/2H/4H plus UTC-aligned 6Hutc/12Hutc.
      if ([1, 2, 4].includes(span)) return `${span}H`;
      if (span === 6 || span === 12) return `${span}Hutc`;
      if (span > 6) return "12Hutc";
      if (span > 4) return "6Hutc";
      return [...[1, 2, 4]].reverse().find((h) => h < span)?.toString().concat("H") ?? "1H";
    }
    case "day":
      return "1Dutc";
    case "week":
      return "1Wutc";
    case "month":
      return span === 3 ? "3Mutc" : "1Mutc";
    case "year":
      return "1Mutc";
    default:
      return "1Dutc";
  }
}

function precisionFromStepLocal(step: string): number {
  return precisionFromStep(step);
}

interface OkxInstrument {
  instId: string;
  baseCcy: string;
  quoteCcy: string;
  state: string;
  tickSz: string;
  lotSz: string;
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

  private socket: ManagedSocket | null = null;
  // arg key `candle<bar>|<instId>` -> subscribers
  private topics = new Map<
    string,
    { callbacks: Set<(data: KLineData) => void>; refCount: number }
  >();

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
      return (data.data ?? [])
        .filter((s) => s.state === "live")
        .map<PartialSymbolInfo>((s) => ({
          ticker: s.instId,
          name: `${s.baseCcy} / ${s.quoteCcy}`,
          shortName: s.instId,
          pricePrecision: s.tickSz ? precisionFromStepLocal(s.tickSz) : 2,
          volumePrecision: s.lotSz ? precisionFromStepLocal(s.lotSz) : 2,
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
    const bar = okxPeriodToBar(period);
    return this.historyCache.load(
      `${symbol.ticker}|${bar}|${from}|${to}`,
      async () => {
        // `/market/candles` serves the recent window (documented as the latest
        // 1,440 entries); transparently fall back to `/market/history-candles`
        // for older forward-pagination ranges.
        let rows = await this.fetchCandleRows("candles", symbol, bar, from, to, 300);
        if (rows.length === 0) {
          rows = await this.fetchCandleRows("history-candles", symbol, bar, from, to, 100);
        }
        // OKX returns newest-first; the chart expects oldest-first.
        return filterCandleWindow(sortAndDedupeCandles(rows.map(mapOkxKline)), from, to);
      },
    );
  }

  private argFor(symbol: SymbolInfo, period: TerminalPeriod) {
    return { channel: `candle${okxPeriodToBar(period)}`, instId: symbol.ticker };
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
            notifyListeners(topic.callbacks, mapOkxKline(k));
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
    const existing = this.topics.get(key);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }
    this.topics.set(key, { callbacks: new Set([callback]), refCount: 1 });
    const socket = this.ensureSocket();
    if (socket.isOpen()) socket.send({ op: "subscribe", args: [arg] });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const arg = this.argFor(symbol, period);
    const key = this.keyOf(arg);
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
