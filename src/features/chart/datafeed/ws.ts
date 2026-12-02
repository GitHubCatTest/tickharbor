/**
 * A single multiplexed WebSocket with auto-reconnect, an outbound send queue
 * (buffered until the socket opens) and an optional keep-alive ping.
 *
 * Bybit and OKX expose one socket that carries many topics via subscribe
 * messages (unlike Binance's one-URL-per-stream model), so they share this.
 */
export interface ManagedSocketOptions {
  /** Called for every parsed JSON message. */
  onMessage: (data: unknown) => void;
  /** Resubscribe hook fired after every (re)connect, to restore topics. */
  onOpen?: () => void;
  /** Keep-alive payload sent every `pingIntervalMs`. */
  ping?: () => string | object;
  pingIntervalMs?: number;
  /** Initial reconnect delay; retries use exponential backoff with jitter. */
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  /** Close the socket when no message has arrived for this long. */
  livenessTimeoutMs?: number;
  /** Maximum buffered outbound messages while disconnected. */
  maxQueueSize?: number;
}

/** Invoke subscriber callbacks independently so one bad consumer cannot break the feed. */
export function notifyListeners<T>(
  listeners: Iterable<(data: T) => void>,
  data: T,
): void {
  for (const callback of listeners) {
    try {
      callback(data);
    } catch (error) {
      console.error("Datafeed subscriber callback failed", error);
    }
  }
}


/**
 * Remove the most recently added listener. The Datafeed unsubscribe contract
 * does not identify which callback is being withdrawn, so LIFO is the least
 * surprising approximation while still releasing a consumer reference.
 */
export function removeLatestListener<T>(
  listeners: Set<(data: T) => void>,
): boolean {
  let latest: ((data: T) => void) | undefined;
  for (const listener of listeners) latest = listener;
  return latest !== undefined && listeners.delete(latest);
}

export class ManagedSocket {
  private ws: WebSocket | null = null;
  private queue: string[] = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private livenessTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private lastMessageAt = 0;
  private closedByUser = false;
  private readonly url: string;
  private readonly opts: ManagedSocketOptions;

  constructor(url: string, opts: ManagedSocketOptions) {
    this.url = url;
    this.opts = opts;
  }

  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  open() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.closedByUser = false;
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      this.lastMessageAt = Date.now();
      for (const msg of this.queue.splice(0)) this.transmit(msg);
      this.startPing();
      this.startLiveness();
      this.opts.onOpen?.();
    };
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = Date.now();
      if (typeof event.data === "string" && event.data === "pong") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        // Non-JSON keep-alive frames are expected on several exchange sockets.
        return;
      }
      try {
        this.opts.onMessage(parsed);
      } catch (error) {
        console.error("Datafeed websocket message handler failed", error);
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.stopPing();
      this.stopLiveness();
      if (!this.closedByUser) this.scheduleReconnect();
    };
    // Browsers follow most websocket errors with a close event; reconnecting
    // there avoids double-opening competing sockets.
    ws.onerror = () => {};
  }

  send(payload: string | object) {
    const msg = typeof payload === "string" ? payload : JSON.stringify(payload);
    if (this.isOpen()) {
      this.transmit(msg);
      return;
    }

    if (!this.queue.includes(msg)) {
      this.queue.push(msg);
      const max = this.opts.maxQueueSize ?? 100;
      if (this.queue.length > max) this.queue.splice(0, this.queue.length - max);
    }
    if (!this.closedByUser) this.open();
  }

  close() {
    this.closedByUser = true;
    this.stopPing();
    this.stopLiveness();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.queue = [];
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private transmit(msg: string) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(msg);
    } catch {
      // A send can throw when the browser notices a half-open connection before
      // the close event arrives. Requeue once and let close/reconnect replay it.
      if (!this.queue.includes(msg)) this.queue.unshift(msg);
      ws.close();
    }
  }

  private startPing() {
    const { ping, pingIntervalMs = 20_000 } = this.opts;
    if (!ping) return;
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.isOpen()) this.transmit(this.serialize(ping()));
    }, pingIntervalMs);
  }

  private serialize(p: string | object) {
    return typeof p === "string" ? p : JSON.stringify(p);
  }

  private stopPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startLiveness() {
    const timeout = this.opts.livenessTimeoutMs;
    if (!timeout || timeout <= 0) return;
    this.stopLiveness();
    this.livenessTimer = setInterval(
      () => {
        if (!this.isOpen()) return;
        if (Date.now() - this.lastMessageAt > timeout) this.ws?.close();
      },
      Math.max(1_000, Math.floor(timeout / 2)),
    );
  }

  private stopLiveness() {
    if (this.livenessTimer) {
      clearInterval(this.livenessTimer);
      this.livenessTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    const base = this.opts.reconnectDelayMs ?? 2_000;
    const max = this.opts.maxReconnectDelayMs ?? 30_000;
    const exponential = Math.min(max, base * 2 ** this.reconnectAttempts);
    this.reconnectAttempts += 1;
    // Full-ish jitter prevents a fleet of clients from reconnecting in lockstep
    // after an exchange-side disconnect.
    const delay = Math.round(exponential * (0.5 + Math.random() * 0.5));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }
}
