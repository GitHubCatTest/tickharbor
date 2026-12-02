import type { OrderflowSymbol, TradePrint, TradeTapeStatus } from "./types";
import {
  parseBinanceAggTrade,
  parseBitgetTrade,
  parseBybitPublicTrade,
  parseHyperliquidTrade,
  parseKrakenTrade,
  parseOkxTrade,
} from "./trade-parsers";

type Cleanup = () => void;
const noop: Cleanup = () => {};

export interface TradeSocketHandlers {
  onTrades(trades: TradePrint[]): void;
  onOpen?(): void;
  onFailure?(): void;
}

type TradeParser = (raw: unknown, ticker: string) => TradePrint[];

interface SocketConfig {
  url: string | ((symbol: OrderflowSymbol) => string);
  parse: TradeParser;
  parseSymbol?: (symbol: OrderflowSymbol) => string;
  subscribe?: (symbol: OrderflowSymbol) => unknown;
  unsubscribe?: (symbol: OrderflowSymbol) => unknown;
  ping?: unknown;
  pingIntervalMs?: number;
}

function payloadText(payload: unknown): string {
  return typeof payload === "string" ? payload : JSON.stringify(payload);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isVenueError(raw: unknown): boolean {
  const message = asRecord(raw);
  if (!message) return false;
  if (
    message.event === "error" ||
    message.op === "error" ||
    message.channel === "error" ||
    message.success === false
  ) {
    return true;
  }
  const code = message.code;
  if (typeof code === "number") return code !== 0;
  return typeof code === "string" && code !== "" && code !== "0";
}

function openJsonSocket(
  config: SocketConfig,
  symbol: OrderflowSymbol,
  handlers: TradeSocketHandlers,
): Cleanup {
  if (typeof WebSocket === "undefined") {
    queueMicrotask(() => handlers.onFailure?.());
    return noop;
  }

  let ws: WebSocket;
  try {
    const url = typeof config.url === "function" ? config.url(symbol) : config.url;
    ws = new WebSocket(url);
  } catch {
    queueMicrotask(() => handlers.onFailure?.());
    return noop;
  }

  let closed = false;
  let failureNotified = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const clearPing = () => {
    if (pingTimer != null) clearInterval(pingTimer);
    pingTimer = null;
  };
  const notifyFailure = () => {
    if (closed || failureNotified) return;
    failureNotified = true;
    handlers.onFailure?.();
  };

  ws.onopen = () => {
    if (config.subscribe) {
      ws.send(payloadText(config.subscribe(symbol)));
    }
    if (config.ping != null && config.pingIntervalMs) {
      pingTimer = setInterval(() => {
        if (ws.readyState === 1) ws.send(payloadText(config.ping));
      }, config.pingIntervalMs);
    }
    handlers.onOpen?.();
  };
  ws.onmessage = (event) => {
    if (closed || typeof event.data !== "string") return;
    try {
      const raw = JSON.parse(event.data) as unknown;
      if (isVenueError(raw)) {
        notifyFailure();
        return;
      }
      const trades = config.parse(raw, config.parseSymbol?.(symbol) ?? symbol.ticker);
      if (trades.length > 0) handlers.onTrades(trades);
    } catch {
    }
  };
  ws.onerror = notifyFailure;
  ws.onclose = () => {
    clearPing();
    notifyFailure();
  };

  return () => {
    closed = true;
    clearPing();
    try {
      if (ws.readyState === 1 && config.unsubscribe) {
        ws.send(payloadText(config.unsubscribe(symbol)));
      }
    } catch {
    }
    try {
      ws.close();
    } catch {
    }
  };
}

type LiveTradeAdapter = (
  symbol: OrderflowSymbol,
  handlers: TradeSocketHandlers,
) => Cleanup;

const LIVE_TRADE_ADAPTERS: Record<string, LiveTradeAdapter> = {
  binance: (symbol, handlers) =>
    openJsonSocket(
      {
        url: `wss://stream.binance.com:9443/ws/${symbol.ticker.toLowerCase()}@aggTrade`,
        parse: parseBinanceAggTrade,
      },
      symbol,
      handlers,
    ),
  bybit: (symbol, handlers) => {
    const topic = `publicTrade.${symbol.ticker}`;
    return openJsonSocket(
      {
        url: "wss://stream.bybit.com/v5/public/spot",
        subscribe: () => ({ op: "subscribe", args: [topic] }),
        unsubscribe: () => ({ op: "unsubscribe", args: [topic] }),
        ping: { op: "ping" },
        pingIntervalMs: 20_000,
        parse: parseBybitPublicTrade,
      },
      symbol,
      handlers,
    );
  },
  okx: (symbol, handlers) => {
    const arg = { channel: "trades", instId: symbol.ticker };
    return openJsonSocket(
      {
        url: "wss://ws.okx.com:8443/ws/v5/public",
        subscribe: () => ({ op: "subscribe", args: [arg] }),
        unsubscribe: () => ({ op: "unsubscribe", args: [arg] }),
        ping: "ping",
        pingIntervalMs: 25_000,
        parse: parseOkxTrade,
      },
      symbol,
      handlers,
    );
  },
  bitget: (symbol, handlers) => {
    const arg = { instType: "SPOT", channel: "trade", instId: symbol.ticker };
    return openJsonSocket(
      {
        url: "wss://ws.bitget.com/v2/ws/public",
        subscribe: () => ({ op: "subscribe", args: [arg] }),
        unsubscribe: () => ({ op: "unsubscribe", args: [arg] }),
        ping: "ping",
        pingIntervalMs: 30_000,
        parse: parseBitgetTrade,
      },
      symbol,
      handlers,
    );
  },
  kraken: (symbol, handlers) => {
    const params = { channel: "trade", symbol: [symbol.ticker], snapshot: false };
    return openJsonSocket(
      {
        url: "wss://ws.kraken.com/v2",
        subscribe: () => ({ method: "subscribe", params }),
        unsubscribe: () => ({ method: "unsubscribe", params }),
        ping: { method: "ping" },
        pingIntervalMs: 50_000,
        parse: parseKrakenTrade,
      },
      symbol,
      handlers,
    );
  },
  hyperliquid: (symbol, handlers) => {
    const coin = typeof symbol.coin === "string" ? symbol.coin : symbol.ticker;
    const subscription = { type: "trades", coin };
    return openJsonSocket(
      {
        url: "wss://api.hyperliquid.xyz/ws",
        subscribe: () => ({ method: "subscribe", subscription }),
        unsubscribe: () => ({ method: "unsubscribe", subscription }),
        ping: { method: "ping" },
        pingIntervalMs: 25_000,
        parse: parseHyperliquidTrade,
        parseSymbol: () => coin,
      },
      symbol,
      handlers,
    );
  },
};

export function hasLiveTradeAdapter(symbol: OrderflowSymbol): boolean {
  const source = typeof symbol.source === "string" ? symbol.source.toLowerCase() : "";
  return Boolean(LIVE_TRADE_ADAPTERS[source || "binance"]);
}

function syntheticSeedPrice(ticker: string): number {
  if (ticker.includes("VOLATILE")) return 500;
  if (ticker.includes("RANGE")) return 250;
  return 100;
}

export function subscribeSyntheticTrades(
  symbol: OrderflowSymbol,
  onTrades: (trades: TradePrint[]) => void,
  referencePrice?: () => number | null,
): Cleanup {
  let counter = 0;
  let price = referencePrice?.() ?? syntheticSeedPrice(symbol.ticker);

  const emit = () => {
    const reference = referencePrice?.();
    if (reference != null && Number.isFinite(reference) && reference > 0) {
      price += (reference - price) * 0.12;
    }
    const step = Math.max(price * 0.00035, 10 ** -6);
    price = Math.max(step, price + (Math.random() - 0.5) * 2 * step);

    const count = Math.random() < 0.22 ? 2 : 1;
    const batch: TradePrint[] = [];
    for (let i = 0; i < count; i++) {
      batch.push({
        id: `synthetic-${symbol.ticker}-${counter++}`,
        price,
        size: 0.01 + Math.random() ** 2 * 2.5,
        side: Math.random() < 0.5 ? "buy" : "sell",
        timestamp: Date.now() + i,
      });
    }
    onTrades(batch);
  };

  const first = setTimeout(emit, 80);
  const timer = setInterval(emit, 420);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

export interface OrderflowTradeHandlers {
  onTrades(trades: TradePrint[]): void;
  onStatus(status: TradeTapeStatus): void;
  referencePrice?: () => number | null;
}

export function subscribeOrderflowTrades(
  symbol: OrderflowSymbol,
  handlers: OrderflowTradeHandlers,
): Cleanup {
  const taggedSource =
    typeof symbol.source === "string" ? symbol.source.toLowerCase() : "";
  const source = taggedSource || "binance";

  const startSynthetic = (reason: "simulated-source" | "no-live-adapter" | "live-unavailable") => {
    handlers.onStatus({ mode: "synthetic", phase: "streaming", reason });
    return subscribeSyntheticTrades(symbol, handlers.onTrades, handlers.referencePrice);
  };

  if (source === "synthetic") return startSynthetic("simulated-source");
  const adapter = LIVE_TRADE_ADAPTERS[source];
  if (!adapter) return startSynthetic("no-live-adapter");

  const retryDelaysMs = [600, 1_200];
  let disposed = false;
  let fallbackStarted = false;
  let liveStreaming = false;
  let failures = 0;
  let stopLive: Cleanup | null = null;
  let stopSynthetic: Cleanup | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const clearReconnectTimer = () => {
    if (reconnectTimer != null) clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const startFallback = () => {
    if (disposed || fallbackStarted) return;
    fallbackStarted = true;
    clearReconnectTimer();
    stopLive?.();
    stopLive = null;
    handlers.onStatus({
      mode: "synthetic",
      phase: "streaming",
      reason: "live-unavailable",
    });
    stopSynthetic = subscribeSyntheticTrades(
      symbol,
      handlers.onTrades,
      handlers.referencePrice,
    );
  };

  const connectLive = () => {
    if (disposed || fallbackStarted) return;
    liveStreaming = false;
    handlers.onStatus({ mode: "live", phase: "connecting" });
    stopLive = adapter(symbol, {
      onTrades: (trades) => {
        if (disposed || fallbackStarted) return;
        failures = 0;
        if (!liveStreaming) {
          liveStreaming = true;
          handlers.onStatus({ mode: "live", phase: "streaming" });
        }
        handlers.onTrades(trades);
      },
      onFailure: () => {
        if (disposed || fallbackStarted) return;
        stopLive?.();
        stopLive = null;
        failures += 1;
        const delay = retryDelaysMs[failures - 1];
        if (delay == null) {
          startFallback();
          return;
        }
        reconnectTimer = setTimeout(connectLive, delay);
      },
    });
  };

  connectLive();

  return () => {
    disposed = true;
    clearReconnectTimer();
    stopLive?.();
    stopSynthetic?.();
  };
}
