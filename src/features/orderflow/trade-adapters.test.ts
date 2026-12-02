import { afterEach, describe, expect, it, vi } from "vitest";
import { hasLiveTradeAdapter, subscribeOrderflowTrades } from "./trade-adapters";
import type { TradeTapeStatus } from "./types";


class VenueErrorWebSocket {
  readonly url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    queueMicrotask(() => {
      this.onopen?.();
      this.onmessage?.({
        data: JSON.stringify({ event: "error", code: "10001", msg: "unknown symbol" }),
      } as MessageEvent);
    });
  }

  send(): void {}
  close(): void {
    this.readyState = 3;
  }
}

class FailingWebSocket {
  static instances: FailingWebSocket[] = [];
  readonly url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FailingWebSocket.instances.push(this);
    queueMicrotask(() => this.onerror?.());
  }

  send(): void {}
  close(): void {
    this.readyState = 3;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FailingWebSocket.instances = [];
});

async function advancePastLiveRetries(): Promise<void> {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(600);
  await vi.advanceTimersByTimeAsync(1_200);
}

describe("trade adapter routing", () => {
  it("uses Binance as the backwards-compatible default for untagged symbols", () => {
    expect(hasLiveTradeAdapter({ ticker: "BTCUSDT" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTCUSDT", source: "bybit" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTC-USDT", source: "okx" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTCUSDT", source: "bitget" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTC/USD", source: "kraken" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTC", source: "hyperliquid" })).toBe(true);
    expect(hasLiveTradeAdapter({ ticker: "BTCUSDT", source: "unknown" })).toBe(false);
  });

  it("falls back to clearly-labelled synthetic tape when live connection fails", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FailingWebSocket);
    const statuses: TradeTapeStatus[] = [];
    const unsubscribe = subscribeOrderflowTrades(
      { ticker: "BTCUSDT", source: "binance" },
      {
        onTrades: () => {},
        onStatus: (status) => statuses.push(status),
      },
    );

    await advancePastLiveRetries();
    unsubscribe();

    expect(statuses[0]).toEqual({ mode: "live", phase: "connecting" });
    expect(statuses.at(-1)).toEqual({
      mode: "synthetic",
      phase: "streaming",
      reason: "live-unavailable",
    });
    expect(FailingWebSocket.instances[0]?.url).toContain("btcusdt@aggTrade");
  });

  it("treats explicit venue subscription errors as live-feed failure", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", VenueErrorWebSocket);
    const statuses: TradeTapeStatus[] = [];
    const unsubscribe = subscribeOrderflowTrades(
      { ticker: "BTC-USDT", source: "okx" },
      {
        onTrades: () => {},
        onStatus: (status) => statuses.push(status),
      },
    );

    await advancePastLiveRetries();
    unsubscribe();

    expect(statuses.at(-1)).toEqual({
      mode: "synthetic",
      phase: "streaming",
      reason: "live-unavailable",
    });
  });

  it("uses synthetic tape directly for simulated symbols", () => {
    const statuses: TradeTapeStatus[] = [];
    const unsubscribe = subscribeOrderflowTrades(
      { ticker: "SIM:TREND", source: "synthetic" },
      {
        onTrades: () => {},
        onStatus: (status) => statuses.push(status),
      },
    );
    unsubscribe();

    expect(statuses[0]).toEqual({
      mode: "synthetic",
      phase: "streaming",
      reason: "simulated-source",
    });
  });
});
