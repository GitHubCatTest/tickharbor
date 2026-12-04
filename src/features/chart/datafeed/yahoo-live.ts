// Yahoo's public live price stream, straight from the browser (no server, no key).
// Messages are base64 protobuf "PricingData"; we decode the few fields we use.
// Adapted from Wickline (MIT License): https://github.com/keptaduona/wickline

const STREAM_URL = "wss://streamer.finance.yahoo.com/?version=2";
const text = new TextDecoder();

export interface YahooLiveTick {
  symbol: string;
  price: number;
  timeMs: number;
  marketHours: number;
  changePercent?: number;
  dayVolume?: number;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export interface DecodedYahooPricing {
  s?: string;
  p: number;
  t: number;
  m: number;
  cp?: number;
  v?: number;
}

export function decodeYahooPricing(buf: Uint8Array): DecodedYahooPricing {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const fields: Record<number, unknown> = {};
  let index = 0;
  const varint = () => {
    let result = 0n;
    let shift = 0n;
    let byte = 0;
    do {
      if (index >= buf.length) throw new Error("truncated protobuf varint");
      byte = buf[index++];
      result |= BigInt(byte & 0x7f) << shift;
      shift += 7n;
    } while ((byte & 0x80) !== 0);
    return result;
  };
  const zigzag = (value: bigint) => Number((value >> 1n) ^ -(value & 1n));

  while (index < buf.length) {
    const key = Number(varint());
    const field = key >>> 3;
    const wire = key & 7;
    if (wire === 0) fields[field] = varint();
    else if (wire === 1) {
      if (index + 8 > buf.length) break;
      fields[field] = dv.getFloat64(index, true);
      index += 8;
    } else if (wire === 2) {
      const length = Number(varint());
      if (index + length > buf.length) break;
      fields[field] = text.decode(buf.subarray(index, index + length));
      index += length;
    } else if (wire === 5) {
      if (index + 4 > buf.length) break;
      fields[field] = dv.getFloat32(index, true);
      index += 4;
    } else {
      break;
    }
  }

  return {
    s: typeof fields[1] === "string" ? fields[1] : undefined,
    p: typeof fields[2] === "number" ? Number(fields[2].toPrecision(7)) : Number.NaN,
    t: typeof fields[3] === "bigint" ? zigzag(fields[3]) : Date.now(),
    m: typeof fields[7] === "bigint" ? Number(fields[7]) : 0,
    cp: typeof fields[8] === "number" ? fields[8] : undefined,
    v: typeof fields[9] === "bigint" ? zigzag(fields[9]) : undefined,
  };
}

/** One WebSocket for the whole page; subscriptions change without reconnecting. */
export class YahooDirectStream {
  private ws: WebSocket | null = null;
  private symbols = new Set<string>();
  private retry = 0;

  constructor(private readonly onTick: (tick: YahooLiveTick) => void) {}

  setSymbols(list: readonly string[]): void {
    const next = new Set(list);
    const added = [...next].filter((symbol) => !this.symbols.has(symbol));
    const removed = [...this.symbols].filter((symbol) => !next.has(symbol));
    this.symbols = next;
    if (next.size === 0) {
      const ws = this.ws;
      this.ws = null;
      ws?.close();
      return;
    }
    if (!this.ws) {
      this.connect();
      return;
    }
    if (this.ws.readyState === WebSocket.OPEN) {
      if (added.length > 0) this.ws.send(JSON.stringify({ subscribe: added }));
      if (removed.length > 0) this.ws.send(JSON.stringify({ unsubscribe: removed }));
    }
  }

  private connect(): void {
    const ws = new WebSocket(STREAM_URL);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      if (this.symbols.size > 0) ws.send(JSON.stringify({ subscribe: [...this.symbols] }));
    };
    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as { message?: string };
        if (!message.message) return;
        const decoded = decodeYahooPricing(b64ToBytes(message.message));
        if (!decoded.s || !Number.isFinite(decoded.p)) return;
        this.onTick({
          symbol: decoded.s,
          price: decoded.p,
          timeMs: decoded.t,
          marketHours: decoded.m,
          ...(decoded.cp !== undefined ? { changePercent: decoded.cp } : {}),
          ...(decoded.v !== undefined ? { dayVolume: decoded.v } : {}),
        });
      } catch {
        // Malformed stream messages are ignored; the websocket retry logic owns recovery.
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.symbols.size > 0) {
        const delay = Math.min(1000 * 2 ** this.retry++, 30_000);
        setTimeout(() => {
          if (!this.ws && this.symbols.size > 0) this.connect();
        }, delay);
      }
    };
    ws.onerror = () => {};
  }
}

type YahooTickListener = (tick: YahooLiveTick) => void;

/** Shared fan-out hub so charts, workspaces and screeners do not open duplicate Yahoo sockets. */
export class YahooLiveHub {
  private readonly listeners = new Map<string, Set<YahooTickListener>>();
  private readonly direct = new YahooDirectStream((tick) => this.dispatch(tick));

  subscribe(symbol: string, listener: YahooTickListener): () => void {
    let listeners = this.listeners.get(symbol);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(symbol, listeners);
    }
    listeners.add(listener);
    this.direct.setSymbols([...this.listeners.keys()]);
    return () => {
      const current = this.listeners.get(symbol);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(symbol);
      this.direct.setSymbols([...this.listeners.keys()]);
    };
  }

  private dispatch(tick: YahooLiveTick): void {
    const listeners = this.listeners.get(tick.symbol);
    if (!listeners) return;
    for (const listener of [...listeners]) listener(tick);
  }
}

export const sharedYahooLiveHub = new YahooLiveHub();
