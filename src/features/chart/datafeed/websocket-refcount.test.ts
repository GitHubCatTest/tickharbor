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

function topicStates(
  source: DataSource,
): Array<{ refCount: number; callbacks: Set<unknown> }> {
  const internal = source as unknown as {
    topics?: Map<string, { refCount: number; callbacks: Set<unknown> }>;
    streams?: Map<string, { refCount: number; callbacks: Set<unknown> }>;
  };
  return [...(internal.topics?.values() ?? []), ...(internal.streams?.values() ?? [])];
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
      expect(topicStates(source).map((state) => state.refCount)).toEqual([2]);

      expect(topicStates(source)[0].callbacks.size).toBe(2);
      source.unsubscribe(symbol, period);
      expect(topicStates(source).map((state) => state.refCount)).toEqual([1]);
      expect(topicStates(source)[0].callbacks.size).toBe(1);

      source.unsubscribe(symbol, period);
      expect(topicStates(source)).toEqual([]);
    }
  });
});
