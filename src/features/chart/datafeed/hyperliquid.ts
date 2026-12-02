import { ManagedSocket, notifyListeners, removeLatestListener } from "./ws";
import { filterSymbolUniverse, SEARCH_MATCH_LIMIT } from "./search-utils";
import { postJson } from "./http";
import { InFlightCache, UniverseCache } from "./cache";
import { approximatePeriodMs, filterCandleWindow, sortAndDedupeCandles } from "./candles";
import type {
  DataSource,
  DepthLevel,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";

const INFO = "https://api.hyperliquid.xyz/info";
const WS = "wss://api.hyperliquid.xyz/ws";
const CANDLE_LOOKBACK_LIMIT = 5000;

const POPULAR: PartialSymbolInfo[] = [
  { ticker: "BTC", name: "Bitcoin Perpetual", volumePrecision: 5, coin: "BTC", marketType: "perp" },
  { ticker: "ETH", name: "Ethereum Perpetual", volumePrecision: 4, coin: "ETH", marketType: "perp" },
  { ticker: "SOL", name: "Solana Perpetual", volumePrecision: 2, coin: "SOL", marketType: "perp" },
  { ticker: "HYPE", name: "Hyperliquid Perpetual", volumePrecision: 2, coin: "HYPE", marketType: "perp" },
];

/**
 * Hyperliquid-supported intervals, documented for both REST candleSnapshot
 * and the websocket candle subscription.
 * Sources:
 * https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint
 * https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions
 */
export function hyperliquidPeriodToInterval(period: TerminalPeriod): string {
  const { span, type } = period;
  if (type === "minute" || type === "hour") {
    const supported = [1, 3, 5, 15, 30, 60, 120, 240, 480, 720];
    const total = type === "hour" ? span * 60 : span;
    const minutes = supported.includes(total)
      ? total
      : [...supported].reverse().find((m) => m < total) ?? 1;
    return minutes < 60 ? `${minutes}m` : `${minutes / 60}h`;
  }
  switch (type) {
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

interface HyperliquidPerpAsset {
  name: string;
  szDecimals?: number;
  isDelisted?: boolean;
}

interface HyperliquidPerpMeta {
  universe?: HyperliquidPerpAsset[];
}

interface HyperliquidSpotToken {
  name: string;
  szDecimals?: number;
  index: number;
}

interface HyperliquidSpotPair {
  name: string;
  tokens: [number, number];
  index: number;
  isCanonical?: boolean;
}

interface HyperliquidSpotMeta {
  tokens?: HyperliquidSpotToken[];
  universe?: HyperliquidSpotPair[];
}

export interface HyperliquidCandle {
  t: number;
  T: number;
  s: string;
  i: string;
  o: string;
  c: string;
  h: string;
  l: string;
  v: string;
  n: number;
}

/** Candle schema documented in the official info endpoint and websocket pages. */
export function mapHyperliquidCandle(candle: HyperliquidCandle): KLineData {
  return {
    timestamp: Number(candle.t),
    open: parseFloat(candle.o),
    high: parseFloat(candle.h),
    low: parseFloat(candle.l),
    close: parseFloat(candle.c),
    volume: parseFloat(candle.v),
  };
}

function subscriptionKey(coin: string, interval: string): string {
  return `${coin}|${interval}`;
}

export class HyperliquidDataSource implements DataSource {
  readonly id = "hyperliquid";
  readonly label = "Hyperliquid";

  private readonly universeCache = new UniverseCache<PartialSymbolInfo>({
    fallback: POPULAR,
    ttlMs: 30 * 60_000,
  });
  private readonly historyCache = new InFlightCache();
  private socket: ManagedSocket | null = null;
  private readonly topics = new Map<
    string,
    { callbacks: Set<(data: KLineData) => void>; refCount: number }
  >();
  /** Display ticker -> exchange subscription coin, populated by the cached universe. */
  private readonly coinsByTicker = new Map<string, string>();

  private loadUniverse(signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return this.universeCache.load(async (fetchSignal) => {
      // Metadata is exposed through POST /info without credentials. Perps use
      // the meta universe directly; spot pairs use PURR/USDC or @{pair-index}
      // as their subscription coin. Sources:
      // https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals
      // https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/spot
      const [perpResult, spotResult] = await Promise.allSettled([
        postJson<HyperliquidPerpMeta>(INFO, { type: "meta" }, fetchSignal),
        postJson<HyperliquidSpotMeta>(INFO, { type: "spotMeta" }, fetchSignal),
      ]);
      if (perpResult.status === "rejected") throw perpResult.reason;

      const perps = (perpResult.value.universe ?? [])
        .filter((asset) => asset.name && !asset.isDelisted)
        .map<PartialSymbolInfo>((asset) => ({
          ticker: asset.name,
          name: `${asset.name} Perpetual`,
          shortName: asset.name,
          volumePrecision: asset.szDecimals ?? 4,
          coin: asset.name,
          marketType: "perp",
        }));

      const spots: PartialSymbolInfo[] = [];
      if (spotResult.status === "fulfilled") {
        const tokens = new Map(
          (spotResult.value.tokens ?? []).map((token) => [token.index, token]),
        );
        for (const pair of spotResult.value.universe ?? []) {
          const base = tokens.get(pair.tokens[0]);
          const quote = tokens.get(pair.tokens[1]);
          const baseName = base?.name ?? `Token ${pair.tokens[0]}`;
          const quoteName = quote?.name ?? `Token ${pair.tokens[1]}`;
          const canonical = pair.isCanonical === true || pair.name.includes("/");
          spots.push({
            ticker: canonical ? pair.name : `${baseName}/${quoteName}`,
            name: `${baseName} / ${quoteName} Spot`,
            shortName: baseName,
            volumePrecision: base?.szDecimals ?? 4,
            // Official spot rule: PURR/USDC uses its literal name; every other
            // pair uses @{index} in candle/book subscriptions.
            coin: canonical ? pair.name : `@${pair.index}`,
            marketType: "spot",
          });
        }
      }

      const universe = [...perps, ...spots].sort((a, b) => a.ticker.localeCompare(b.ticker));
      for (const item of universe) {
        if (typeof item.coin === "string") this.coinsByTicker.set(item.ticker, item.coin);
      }
      return universe;
    }, signal);
  }

  /** Synchronous coin lookup for symbols already seen in the cached universe. */
  private knownCoinForSymbol(symbol: SymbolInfo | PartialSymbolInfo): string {
    if (typeof symbol.coin === "string") return symbol.coin;
    return this.coinsByTicker.get(symbol.ticker) ?? symbol.ticker;
  }

  /**
   * Resolve display tickers such as HFUN/USDC to Hyperliquid's subscription
   * coin (`@{pair-index}`). URLs and watchlists persist only source:ticker, so
   * the custom `coin` field can be absent even though the chart contract sends
   * history before websocket subscriptions.
   */
  private async resolveCoin(symbol: SymbolInfo | PartialSymbolInfo): Promise<string> {
    if (typeof symbol.coin === "string") return symbol.coin;
    const cached = this.coinsByTicker.get(symbol.ticker);
    if (cached) return cached;
    // Perp coins are bare names and need no metadata lookup. Slash-form spot
    // tickers (except canonical PURR/USDC) must be resolved through spotMeta.
    if (!symbol.ticker.includes("/")) return symbol.ticker;
    try {
      const universe = await this.loadUniverse();
      const match = universe.find((item) => item.ticker === symbol.ticker);
      if (match && typeof match.coin === "string") return match.coin;
    } catch {
      // The candle request itself will surface any remaining network failure;
      // falling through keeps resolver errors from masking that primary error.
    }
    return symbol.ticker;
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
    const interval = hyperliquidPeriodToInterval(period);
    const coin = await this.resolveCoin(symbol);
    return this.historyCache.load(
      `${coin}|${interval}|${from}|${to}`,
      async () => {
        // endTime is inclusive in practice, while the Datafeed `to` bound is
        // exclusive. Only the newest 5000 candles are available, so size the
        // initial lookback instead of asking from epoch zero. Source:
        // https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint
        const endTime = Math.max(0, to - 1);
        const startTime = from > 0
          ? from
          : Math.max(0, endTime - CANDLE_LOOKBACK_LIMIT * approximatePeriodMs(period));
        const rows = await postJson<HyperliquidCandle[]>(INFO, {
          type: "candleSnapshot",
          req: { coin, interval, startTime, endTime },
        });
        if (!Array.isArray(rows)) {
          throw new Error("Unexpected Hyperliquid candleSnapshot response");
        }
        return filterCandleWindow(
          sortAndDedupeCandles(rows.map(mapHyperliquidCandle)),
          from,
          to,
        );
      },
    );
  }

  private ensureSocket(): ManagedSocket {
    if (!this.socket) {
      this.socket = new ManagedSocket(WS, {
        // Hyperliquid closes application-idle connections after 60 seconds;
        // the documented heartbeat is {"method":"ping"}. Source:
        // https://hyperliquid.gitbook.io/Hyperliquid-docs/for-developers/api/websocket/timeouts-and-heartbeats
        ping: () => ({ method: "ping" }),
        pingIntervalMs: 25_000,
        livenessTimeoutMs: 75_000,
        onOpen: () => {
          for (const key of this.topics.keys()) {
            const [coin, interval] = key.split("|");
            this.socket?.send({
              method: "subscribe",
              subscription: { type: "candle", coin, interval },
            });
          }
        },
        onMessage: (raw) => {
          const msg = raw as {
            channel?: string;
            data?: HyperliquidCandle | HyperliquidCandle[];
          };
          if (msg.channel !== "candle" || !msg.data) return;
          const candles = Array.isArray(msg.data) ? msg.data : [msg.data];
          for (const candle of candles) {
            const topic = this.topics.get(subscriptionKey(candle.s, candle.i));
            if (!topic) continue;
            notifyListeners(topic.callbacks, mapHyperliquidCandle(candle));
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
    const coin = this.knownCoinForSymbol(symbol);
    const interval = hyperliquidPeriodToInterval(period);
    const key = subscriptionKey(coin, interval);
    const existing = this.topics.get(key);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }
    this.topics.set(key, { callbacks: new Set([callback]), refCount: 1 });
    const socket = this.ensureSocket();
    if (socket.isOpen()) {
      socket.send({
        method: "subscribe",
        subscription: { type: "candle", coin, interval },
      });
    }
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const coin = this.knownCoinForSymbol(symbol);
    const interval = hyperliquidPeriodToInterval(period);
    const key = subscriptionKey(coin, interval);
    const state = this.topics.get(key);
    if (!state) return;
    state.refCount -= 1;
    if (state.refCount > 0) {
      removeLatestListener(state.callbacks);
      return;
    }
    this.topics.delete(key);
    if (this.socket?.isOpen()) {
      // Hyperliquid requires the unsubscribe subscription object to match the
      // original subscribe object exactly.
      this.socket.send({
        method: "unsubscribe",
        subscription: { type: "candle", coin, interval },
      });
    }
    if (this.topics.size === 0) {
      this.socket?.close();
      this.socket = null;
    }
  }

  private createDepthSocket(
    coin: string,
    callback: (depth: DepthSnapshot) => void,
  ): ManagedSocket {
    const socket = new ManagedSocket(WS, {
      ping: () => ({ method: "ping" }),
      pingIntervalMs: 25_000,
      livenessTimeoutMs: 75_000,
      onOpen: () => socket.send({
        method: "subscribe",
        subscription: { type: "l2Book", coin },
      }),
      onMessage: (raw) => {
        const msg = raw as {
          channel?: string;
          data?: {
            coin?: string;
            levels?: [Array<{ px: string; sz: string }>, Array<{ px: string; sz: string }>];
          };
        };
        if (msg.channel !== "l2Book" || msg.data?.coin !== coin || !msg.data.levels) {
          return;
        }
        // WsBook is a snapshot feed: levels = [bids, asks], with px/sz strings.
        // Source: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions
        const map = (levels: Array<{ px: string; sz: string }>): DepthLevel[] =>
          levels.map((level) => [parseFloat(level.px), parseFloat(level.sz)]);
        const bids = map(msg.data.levels[0] ?? []).sort((a, b) => b[0] - a[0]).slice(0, 20);
        const asks = map(msg.data.levels[1] ?? []).sort((a, b) => a[0] - b[0]).slice(0, 20);
        callback({ bids, asks });
      },
    });
    return socket;
  }

  subscribeDepth(
    symbol: SymbolInfo,
    callback: (depth: DepthSnapshot) => void,
  ): () => void {
    let closed = false;
    let socket: ManagedSocket | null = null;
    void this.resolveCoin(symbol).then((coin) => {
      if (closed) return;
      socket = this.createDepthSocket(coin, callback);
      socket.open();
    });
    return () => {
      closed = true;
      socket?.close();
    };
  }

}
