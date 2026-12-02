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
import { fetchJson } from "./http";
import { InFlightCache, UniverseCache } from "./cache";
import { filterCandleWindow, sortAndDedupeCandles } from "./candles";
import { ManagedSocket, notifyListeners, removeLatestListener } from "./ws";

// Binance documents these hosts for unauthenticated public market data. They
// also have browser CORS enabled, unlike the geo-restricted trading host.
// Source: https://developers.binance.com/en/docs/products/spot/faqs/market_data_only
const REST = "https://data-api.binance.vision/api/v3";
const WS = "wss://data-stream.binance.vision:443/ws";

/** Popular pairs shown instantly before the full symbol list loads. */
const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / TetherUS", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "ETHUSDT", name: "Ethereum / TetherUS", pricePrecision: 2, volumePrecision: 4 },
  { ticker: "SOLUSDT", name: "Solana / TetherUS", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "BNBUSDT", name: "BNB / TetherUS", pricePrecision: 2, volumePrecision: 3 },
  { ticker: "XRPUSDT", name: "XRP / TetherUS", pricePrecision: 4, volumePrecision: 1 },
  { ticker: "DOGEUSDT", name: "Dogecoin / TetherUS", pricePrecision: 5, volumePrecision: 0 },
  { ticker: "ADAUSDT", name: "Cardano / TetherUS", pricePrecision: 4, volumePrecision: 1 },
  { ticker: "AVAXUSDT", name: "Avalanche / TetherUS", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "LINKUSDT", name: "Chainlink / TetherUS", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "DOTUSDT", name: "Polkadot / TetherUS", pricePrecision: 3, volumePrecision: 2 },
];

function chooseMinuteInterval(totalMinutes: number): string {
  // Spot kline intervals documented at
  // https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market
  const minutes = [1, 3, 5, 15, 30, 60, 120, 240, 360, 480, 720];
  const exact = minutes.includes(totalMinutes)
    ? totalMinutes
    : [...minutes].reverse().find((m) => m < totalMinutes) ?? 1;
  return exact <= 30 ? `${exact}m` : `${exact / 60}h`;
}

export function binancePeriodToInterval(period: TerminalPeriod): string {
  const { span, type } = period;
  switch (type) {
    case "minute":
      return chooseMinuteInterval(span);
    case "hour":
      return chooseMinuteInterval(span * 60);
    case "day":
      return span === 3 ? "3d" : "1d";
    case "week":
      return "1w";
    case "month":
    case "year":
      return "1M";
    default:
      return "1d";
  }
}

function precisionFromTickSize(tickSize: string): number {
  return precisionFromStep(tickSize);
}

interface BinanceSymbolFilter {
  filterType: string;
  tickSize?: string;
  stepSize?: string;
}
interface BinanceSymbolRaw {
  symbol: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  isSpotTradingAllowed: boolean;
  filters: BinanceSymbolFilter[];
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

  /**
   * One WebSocket per active kline stream, keyed by `<symbol>@kline_<interval>`,
   * fanning out to every subscriber of that stream. This lets the chart and the
   * watchlist (and multiple watchlist rows) share a stream without one
   * overwriting another's callback or fighting over a single connection.
   */
  private streams = new Map<
    string,
    { socket: ManagedSocket; callbacks: Set<(data: KLineData) => void>; refCount: number }
  >();

  /** Lazily fetch & cache the full tradable symbol universe. */
  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      const url = new URL(`${REST}/exchangeInfo`);
      url.searchParams.set("symbolStatus", "TRADING");
      const data = await fetchJson<{ symbols?: BinanceSymbolRaw[] }>(
        url,
        { signal: fetchSignal },
      );
      return (data.symbols ?? [])
        .filter((s) => s.status === "TRADING" && s.isSpotTradingAllowed)
        .map<PartialSymbolInfo>((s) => {
          const priceFilter = s.filters.find((f) => f.filterType === "PRICE_FILTER");
          const lotFilter = s.filters.find((f) => f.filterType === "LOT_SIZE");
          return {
            ticker: s.symbol,
            name: `${s.baseAsset} / ${s.quoteAsset}`,
            shortName: s.symbol,
            pricePrecision: priceFilter?.tickSize
              ? precisionFromTickSize(priceFilter.tickSize)
              : 2,
            volumePrecision: lotFilter?.stepSize
              ? precisionFromTickSize(lotFilter.stepSize)
              : 2,
          };
        })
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
    const interval = binancePeriodToInterval(period);
    return this.historyCache.load(
      `${symbol.ticker}|${interval}|${from}|${to}`,
      async () => {
        const url = new URL(`${REST}/klines`);
        url.searchParams.set("symbol", symbol.ticker);
        url.searchParams.set("interval", interval);
        if (from > 0) url.searchParams.set("startTime", String(from));
        // Binance endTime is inclusive; the Datafeed contract is exclusive.
        url.searchParams.set("endTime", String(Math.max(0, to - 1)));
        url.searchParams.set("limit", "1000");

        const data = await fetchJson<unknown[][]>(url);
        if (!Array.isArray(data)) throw new Error("Unexpected Binance kline response");
        return filterCandleWindow(sortAndDedupeCandles(data.map(mapBinanceKline)), from, to);
      },
    );
  }

  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void {
    const interval = binancePeriodToInterval(period);
    const stream = `${symbol.ticker.toLowerCase()}@kline_${interval}`;

    const existing = this.streams.get(stream);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }

    const callbacks = new Set<(data: KLineData) => void>([callback]);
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
        notifyListeners(callbacks, {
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
    this.streams.set(stream, { socket, callbacks, refCount: 1 });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const interval = binancePeriodToInterval(period);
    const stream = `${symbol.ticker.toLowerCase()}@kline_${interval}`;
    const entry = this.streams.get(stream);
    if (!entry) return;
    // `unsubscribe` carries no callback identity, but klinecharts pairs one
    // unsubscribe with every successful subscribe. Refcounting therefore keeps
    // a shared stream alive for other chart cells/watchlist consumers.
    entry.refCount -= 1;
    if (entry.refCount > 0) {
      removeLatestListener(entry.callbacks);
      return;
    }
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
