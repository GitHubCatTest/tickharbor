import { afterEach, describe, expect, it, vi } from "vitest";
import { BinanceDataSource } from "./binance";
import { KrakenDataSource } from "./kraken";
import { BarSubscriberSet } from "./subscribers";
import { CandleAggregator } from "./candles";
import type { KLineData, SymbolInfo, TerminalPeriod } from "./types";

const symbol = {
  ticker: "BTCUSDT",
  pricePrecision: 1,
  volumePrecision: 5,
} as SymbolInfo;

const krakenSymbol = {
  ticker: "BTC/USD",
  pricePrecision: 1,
  volumePrecision: 5,
} as SymbolInfo;

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** Binance kline row: `[openTime, open, high, low, close, volume, closeTime, quoteVolume]`. */
function binanceRow(t: number, o: number, h: number, l: number, c: number, v: number): unknown[] {
  return [t, String(o), String(h), String(l), String(c), String(v), t + 1, String(v * c), 1];
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.();
    });
  }

  send(): void {}
  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

afterEach(() => {
  FakeWebSocket.instances = [];
  vi.unstubAllGlobals();
});

describe("REST window expansion and deterministic aggregation", () => {
  it("Binance 10m widens the fetch window to the bucket start and aggregates exact bars", async () => {
    const minute = 60_000;
    const base = Date.UTC(2024, 0, 1, 10, 0); // aligned clock time for readability
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => {
      requests.push(String(url));
      // Six 5-minute base candles starting at 10:00 UTC.
      const rows = [0, 1, 2, 3, 4, 5].map((i) =>
        binanceRow(base + i * 5 * minute, 100 + i, 110 + i, 90 + i, 105 + i, 2 + i),
      );
      return jsonResponse(rows);
    }));

    const source = new BinanceDataSource();
    const tenMinutes: TerminalPeriod = { span: 10, type: "minute", label: "10m" };
    // `from` falls inside the 10:00-10:10 bucket; the fetch must widen to 10:00
    // or the first aggregate would silently lose its first five minutes.
    const from = base + 7 * minute;
    const to = base + 25 * minute;
    const candles = await source.getHistoryKLineData(symbol, tenMinutes, from, to);

    expect(requests[0]).toContain(`startTime=${base}`);
    // The end widens to the close of the straddling 10:20-10:30 bucket.
    expect(requests[0]).toContain(`endTime=${base + 30 * minute - 1}`);
    // The bucket containing `from` (10:00) starts before the inclusive lower
    // bound and is excluded by the window contract; the straddling final
    // bucket (10:20) is included and must be complete, never partial.
    expect(candles.map((candle) => candle.timestamp)).toEqual([
      base + 10 * minute,
      base + 20 * minute,
    ]);
    expect(candles[0]).toMatchObject({
      open: 102,
      high: 113,
      low: 92,
      close: 108,
      volume: 9,
    });
    expect(candles[1]).toMatchObject({
      open: 104,
      high: 115,
      low: 94,
      close: 110,
      volume: 13,
    });
  });

  it("aligns unbounded initial windows to the bucket grid", async () => {
    const minute = 60_000;
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => {
      requests.push(String(url));
      return jsonResponse([]);
    }));

    const source = new BinanceDataSource();
    const tenMinutes: TerminalPeriod = { span: 10, type: "minute", label: "10m" };
    const to = Date.UTC(2024, 5, 15, 13, 47, 33); // deliberately unaligned "now"
    await source.getHistoryKLineData(symbol, tenMinutes, 0, to);

    const params = new URL(requests[0]).searchParams;
    const startTime = Number(params.get("startTime"));
    // The start must be a multiple of the 10m bucket width so the oldest
    // aggregate is complete rather than silently partial.
    expect(startTime % (10 * minute)).toBe(0);
    expect(startTime).toBeLessThanOrEqual(to - (1000 - 2) * 5 * minute + 10 * minute);
  });

  it("Kraken month builds exact calendar months from daily candles", async () => {
    const day = 86_400_000;
    const jan1 = Date.UTC(2024, 0, 1);
    vi.stubGlobal("fetch", vi.fn(async () => {
      // Kraken rows: `[time(seconds), open, high, low, close, vwap, volume, count]`.
      const rows = [0, 1, 31, 32].map((i) => {
        const ts = (jan1 + i * day) / 1000;
        return [String(ts), "100", "110", "90", String(100 + i), "100", "2", "5"];
      });
      return jsonResponse({ error: [], result: { "XBT/USD": rows } });
    }));

    const source = new KrakenDataSource();
    const month: TerminalPeriod = { span: 1, type: "month", label: "M" };
    const candles = await source.getHistoryKLineData(
      krakenSymbol,
      month,
      0,
      Date.UTC(2024, 2, 1),
    );

    expect(candles.map((candle) => candle.timestamp)).toEqual([
      Date.UTC(2024, 0, 1),
      Date.UTC(2024, 1, 1),
    ]);
    // January aggregates days 0/1; February aggregates days 31/32 (Feb 1/2).
    expect(candles[0]).toMatchObject({ open: 100, close: 101 });
    expect(candles[1]).toMatchObject({ open: 100, close: 132 });
  });
});

describe("live websocket aggregation", () => {
  function binanceKline(t: number, close: number, volume = 1) {
    return {
      e: "kline",
      k: { t, o: String(close - 1), h: String(close + 1), l: String(close - 2), c: String(close), v: String(volume), q: String(volume * close) },
    };
  }

  async function flushMicrotasks(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("emits correct seeded 10m aggregates from the shared 5m base stream", async () => {
    const minute = 60_000;
    const base = Date.UTC(2024, 0, 1, 10, 0);
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("fetch", vi.fn(async () =>
      jsonResponse([
        binanceRow(base, 100, 110, 90, 105, 2),
        binanceRow(base + 5 * minute, 105, 108, 101, 106, 3),
      ]),
    ));

    const source = new BinanceDataSource();
    const tenMinutes: TerminalPeriod = { span: 10, type: "minute", label: "10m" };
    // History first (the chart contract), which seeds the base candle cache.
    await source.getHistoryKLineData(symbol, tenMinutes, 0, base + 10 * minute);

    const received: KLineData[] = [];
    source.subscribe(symbol, tenMinutes, (bar) => received.push(bar));
    await flushMicrotasks();

    const socket = FakeWebSocket.instances.find((instance) => instance.url.includes("kline_5m"));
    expect(socket).toBeDefined();
    // A live partial update of the second 5m candle replaces the seeded part
    // instead of double counting its volume.
    socket?.emit(binanceKline(base + 5 * minute, 107, 4));

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      timestamp: base,
      open: 100, // seeded first REST base candle open
      close: 107,
      volume: 6, // 2 seeded + 4 live replacement (not 2 + 3 + 4)
    });
    source.unsubscribe(symbol, tenMinutes);
  });

  it("suppresses unseeded mid-bucket live bars instead of fabricating them", async () => {
    const minute = 60_000;
    const base = Date.UTC(2024, 0, 1, 10, 0);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const source = new BinanceDataSource();
    const tenMinutes: TerminalPeriod = { span: 10, type: "minute", label: "10m" };
    const received: KLineData[] = [];
    // No history fetch: there is no seed, so a stream starting mid-bucket must
    // stay silent rather than overwrite correct REST candles with partial data.
    source.subscribe(symbol, tenMinutes, (bar) => received.push(bar));
    await flushMicrotasks();

    const socket = FakeWebSocket.instances.find((instance) => instance.url.includes("kline_5m"));
    socket?.emit(binanceKline(base + 5 * minute, 107));
    expect(received).toHaveLength(0);

    // At the next bucket boundary the aggregate is complete and may emit.
    socket?.emit(binanceKline(base + 10 * minute, 109));
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ timestamp: base + 10 * minute, close: 109 });
    source.unsubscribe(symbol, tenMinutes);
  });
});

describe("BarSubscriberSet", () => {
  const baseBar: KLineData = {
    timestamp: 0,
    open: 1,
    high: 2,
    low: 0.5,
    close: 1.5,
    volume: 1,
  };

  it("passes base bars through to native subscribers and aggregates per entry", () => {
    const set = new BarSubscriberSet();
    const native: KLineData[] = [];
    const aggregated: KLineData[] = [];
    set.add((bar) => native.push(bar));
    set.add((bar) => aggregated.push(bar), new CandleAggregator({ kind: "fixed", intervalMs: 120_000 }));

    set.publish({ ...baseBar, timestamp: 0 });
    expect(native).toHaveLength(1);
    expect(aggregated).toHaveLength(1);
    expect(aggregated[0].timestamp).toBe(0);
  });

  it("isolates callback failures so one bad consumer cannot break the feed", () => {
    const set = new BarSubscriberSet();
    const received: KLineData[] = [];
    set.add(() => {
      throw new Error("consumer bug");
    });
    set.add((bar) => received.push(bar));
    expect(() => set.publish(baseBar)).not.toThrow();
    expect(received).toHaveLength(1);
  });

  it("removes entries in LIFO order", () => {
    const set = new BarSubscriberSet();
    set.add(() => {});
    set.add(() => {});
    expect(set.size).toBe(2);
    expect(set.removeLatest()).toBe(true);
    expect(set.size).toBe(1);
    expect(set.removeLatest()).toBe(true);
    expect(set.removeLatest()).toBe(false);
  });
});
