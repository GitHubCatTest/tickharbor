import { describe, expect, it } from "vitest";
import {
  applyWatchlistTick,
  blankWatchlistItem,
  watchlistQuoteKey,
} from "./watchlist";

const bar = { timestamp: 1, open: 100, high: 105, low: 99, close: 104 };

describe("watchlist quote identity", () => {
  it("distinguishes the same ticker on different sources", () => {
    const items = [
      blankWatchlistItem("BTCUSDT", "binance"),
      blankWatchlistItem("BTCUSDT", "okx"),
    ];

    const next = applyWatchlistTick(items, "BTCUSDT", bar, "binance");

    expect(next[0].lastPrice).toBe(104);
    expect(next[1].lastPrice).toBeNull();
  });

  it("keeps legacy source-less rows distinct from source-aware rows", () => {
    const items = [
      blankWatchlistItem("BTCUSDT"),
      blankWatchlistItem("BTCUSDT", "binance"),
    ];

    const next = applyWatchlistTick(items, "BTCUSDT", bar);

    expect(next[0].lastPrice).toBe(104);
    expect(next[1].lastPrice).toBeNull();
  });

  it("normalizes quote keys for stable reconciliation", () => {
    expect(watchlistQuoteKey(" btcusdt ", " BINANCE ")).toBe("binance:BTCUSDT");
    expect(watchlistQuoteKey("btcusdt")).toBe("BTCUSDT");
  });
});
