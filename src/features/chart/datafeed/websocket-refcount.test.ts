import { afterEach, describe, expect, it, vi } from "vitest";
import { BinanceDataSource } from "./binance";
import { BitgetDataSource } from "./bitget";
import { BybitDataSource } from "./bybit";
import { HyperliquidDataSource } from "./hyperliquid";
import { KrakenDataSource } from "./kraken";
import { OkxDataSource } from "./okx";
import type { DataSource, SymbolInfo, TerminalPeriod } from "./types";

class FakeWebSocket {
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

  constructor(readonly url: string) {}

  send(): void {}
  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

const symbol: SymbolInfo = {
  ticker: "BTC",
  pricePrecision: 1,
  volumePrecision: 5,
} as SymbolInfo;
const period: TerminalPeriod = { span: 1, type: "hour", label: "1H" };

function topicSizes(source: DataSource): number[] {
  const internal = source as unknown as {
    topics?: Map<string, { size: number }>;
    streams?: Map<string, { subscribers: { size: number } }>;
  };
  return [
    ...(internal.topics?.values() ?? []).map((state) => state.size),
    ...(internal.streams?.values() ?? []).map((state) => state.subscribers.size),
  ];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared kline websocket subscriptions", () => {
  it("refcounts duplicate subscribers before tearing down a stream", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const sources = [
      new BinanceDataSource(),
      new BybitDataSource(),
      new OkxDataSource(),
      new BitgetDataSource(),
      new KrakenDataSource(),
      new HyperliquidDataSource(),
    ];

    for (const source of sources) {
      source.subscribe(symbol, period, () => {});
      source.subscribe(symbol, period, () => {});
      expect(topicSizes(source)).toEqual([2]);

      source.unsubscribe(symbol, period);
      expect(topicSizes(source)).toEqual([1]);

      source.unsubscribe(symbol, period);
      expect(topicSizes(source)).toEqual([]);
    }
  });

  it("shares one base stream between a native and an aggregated period", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    // 5m is native on Binance; 10m aggregates the same 5m base stream, so both
    // subscriptions must share a single socket while keeping independent
    // per-subscriber aggregation state.
    const source = new BinanceDataSource();
    const fiveMinute: TerminalPeriod = { span: 5, type: "minute", label: "5m" };
    const tenMinute: TerminalPeriod = { span: 10, type: "minute", label: "10m" };

    source.subscribe(symbol, fiveMinute, () => {});
    source.subscribe(symbol, tenMinute, () => {});
    expect(topicSizes(source)).toEqual([2]);

    source.unsubscribe(symbol, fiveMinute);
    expect(topicSizes(source)).toEqual([1]);
    source.unsubscribe(symbol, tenMinute);
    expect(topicSizes(source)).toEqual([]);
  });
});
