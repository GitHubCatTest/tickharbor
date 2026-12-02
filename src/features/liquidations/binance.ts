import { liquidationNotional } from "./aggregation";
import type {
  LiquidationEvent,
  LiquidationFeedStatus,
  LiquidationOrderSide,
} from "./types";

/**
 * Binance USDⓈ-M Futures all-market liquidation orders. The routed `/market`
 * endpoint is intentional: Binance's current WebSocket docs route forceOrder
 * streams there rather than on the legacy un-routed `/stream` endpoint.
 * Docs: https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/ws-streams/market
 * Routing: https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-market-streams/Connect
 */
export const BINANCE_USDM_ALL_LIQUIDATIONS_URL =
  "wss://fstream.binance.com/market/stream?streams=!forceOrder@arr";

export interface BinanceForceOrderPayload {
  e: "forceOrder";
  E: number;
  o: {
    s: string;
    ps?: string;
    S: LiquidationOrderSide;
    o: string;
    f: string;
    q: string;
    p: string;
    ap: string;
    X: string;
    l: string;
    z: string;
    T: number;
    st?: number;
  };
  st?: number;
  ps?: string;
}

export type BinanceNormalizationResult =
  | { type: "event"; event: LiquidationEvent }
  | { type: "unsupported"; reason: "coin-margined"; symbol?: string }
  | { type: "ignored"; reason: string }
  | { type: "invalid"; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function inferPositionSide(orderSide: LiquidationOrderSide): "LONG" | "SHORT" {
  return orderSide === "SELL" ? "LONG" : "SHORT";
}

export function normalizeBinanceForceOrder(payload: unknown): BinanceNormalizationResult {
  if (!isRecord(payload)) return { type: "invalid", reason: "payload is not an object" };
  if (payload.e !== "forceOrder") return { type: "ignored", reason: "not a forceOrder payload" };
  if (!isRecord(payload.o)) return { type: "invalid", reason: "forceOrder order is missing" };

  const order = payload.o;
  const symbol = typeof order.s === "string" ? order.s : "";
  const symbolType = finiteNumber(order.st ?? payload.st);
  if (symbolType === 2) {
    return { type: "unsupported", reason: "coin-margined", symbol };
  }

  const orderSide = order.S === "BUY" || order.S === "SELL" ? order.S : null;
  const price = finiteNumber(order.p);
  const averagePrice = finiteNumber(order.ap);
  const quantity = finiteNumber(order.q);
  const filledQuantity = finiteNumber(order.z);
  const tradeTime = finiteNumber(order.T) ?? finiteNumber(payload.E);
  const eventTime = finiteNumber(payload.E) ?? tradeTime;

  if (!symbol) return { type: "invalid", reason: "symbol is missing" };
  if (!orderSide) return { type: "invalid", reason: `unsupported order side for ${symbol}` };
  if (price == null || averagePrice == null || quantity == null || filledQuantity == null) {
    return { type: "invalid", reason: `incomplete price or quantity for ${symbol}` };
  }
  if (tradeTime == null || eventTime == null) {
    return { type: "invalid", reason: `missing timestamps for ${symbol}` };
  }

  // Binance documents z/ap as execution fields. A zero fill therefore means
  // zero executed notional rather than permission to substitute order size.
  const notional = liquidationNotional(averagePrice, filledQuantity);
  if (notional <= 0) return { type: "invalid", reason: `non-positive notional for ${symbol}` };

  const event: LiquidationEvent = {
    id: `binance:${symbol}:${tradeTime}:${orderSide}:${filledQuantity}:${averagePrice}`,
    source: "binance",
    symbol,
    pair: typeof order.ps === "string" ? order.ps : typeof payload.ps === "string" ? payload.ps : undefined,
    orderSide,
    positionSide: inferPositionSide(orderSide),
    status: typeof order.X === "string" ? order.X : "UNKNOWN",
    price,
    averagePrice,
    quantity,
    filledQuantity,
    notional,
    eventTime,
    tradeTime,
    synthetic: false,
  };
  return { type: "event", event };
}

/** Handles both direct forceOrder payloads and combined-stream `{stream,data}` wrappers. */
export function parseBinanceForceOrderMessage(message: unknown): BinanceNormalizationResult[] {
  const unwrapped = isRecord(message) && "data" in message ? message.data : message;
  const items = Array.isArray(unwrapped) ? unwrapped : [unwrapped];
  return items.map((item) => normalizeBinanceForceOrder(item));
}

export interface BinanceLiquidationsClientOptions {
  url?: string;
  webSocketFactory?: (url: string) => WebSocket;
  onEvent?: (event: LiquidationEvent) => void;
  onStatus?: (status: LiquidationFeedStatus) => void;
  onError?: (message: string) => void;
  onUnsupportedEvent?: (reason: string) => void;
  onMalformedMessage?: (reason: string) => void;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
}

/** Browser-safe typed adapter for Binance's public forceOrder stream. */
export class BinanceLiquidationsClient {
  private readonly url: string;
  private readonly options: BinanceLiquidationsClientOptions;
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manuallyClosed = true;
  private reconnectAttempt = 0;
  private lastError: string | null = null;
  private statusValue: LiquidationFeedStatus = "idle";

  constructor(options: BinanceLiquidationsClientOptions = {}) {
    this.options = options;
    this.url = options.url ?? BINANCE_USDM_ALL_LIQUIDATIONS_URL;
  }

  get status(): LiquidationFeedStatus {
    return this.statusValue;
  }

  connect(): void {
    if (this.socket && this.socket.readyState <= 1) return;

    const factory =
      this.options.webSocketFactory ??
      (typeof WebSocket === "undefined" ? undefined : (url: string) => new WebSocket(url));

    if (!factory) {
      this.setStatus("unsupported");
      this.options.onError?.("This browser does not expose the WebSocket API");
      return;
    }

    this.manuallyClosed = false;
    this.clearReconnectTimer();
    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let socket: WebSocket;
    try {
      socket = factory(this.url);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : "Unable to open WebSocket";
      this.options.onError?.(this.lastError);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      if (this.manuallyClosed || this.socket !== socket) {
        socket.close();
        return;
      }
      this.reconnectAttempt = 0;
      this.lastError = null;
      this.setStatus("live");
    };

    socket.onmessage = (message) => {
      if (this.manuallyClosed || this.socket !== socket) return;
      if (typeof message.data !== "string") {
        this.options.onMalformedMessage?.("received a non-text WebSocket frame");
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(message.data);
      } catch {
        this.options.onMalformedMessage?.("received malformed JSON");
        return;
      }

      for (const result of parseBinanceForceOrderMessage(parsed)) {
        if (result.type === "event") this.options.onEvent?.(result.event);
        else if (result.type === "unsupported") this.options.onUnsupportedEvent?.(result.reason);
        else if (result.type === "invalid") this.options.onMalformedMessage?.(result.reason);
      }
    };

    socket.onerror = () => {
      if (this.manuallyClosed || this.socket !== socket) return;
      this.lastError = "Binance WebSocket transport error";
      this.options.onError?.(this.lastError);
      this.setStatus("error");
    };

    socket.onclose = (event) => {
      const isCurrentSocket = this.socket === socket;
      if (isCurrentSocket) this.socket = null;
      if (this.manuallyClosed || !isCurrentSocket) return;
      const reason = event.reason || this.lastError || `connection closed (${event.code})`;
      this.scheduleReconnect(reason);
    };
  }

  close(): void {
    this.manuallyClosed = true;
    this.clearReconnectTimer();
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState <= 1) socket.close();
    this.setStatus("closed");
  }

  private scheduleReconnect(reason?: string): void {
    this.clearReconnectTimer();
    this.reconnectAttempt += 1;
    const base = this.options.reconnectBaseDelayMs ?? 1_000;
    const max = this.options.reconnectMaxDelayMs ?? 15_000;
    const backoff = Math.min(max, base * 2 ** Math.max(0, this.reconnectAttempt - 1));
    const delay = Math.round(backoff + backoff * Math.random() * 0.2);
    this.setStatus("reconnecting");
    if (reason) this.options.onError?.(reason);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private setStatus(status: LiquidationFeedStatus): void {
    this.statusValue = status;
    this.options.onStatus?.(status);
  }
}
