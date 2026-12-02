import { describe, expect, it } from "vitest";
import {
  parseBinanceAggTrade,
  parseBitgetTrade,
  parseBybitPublicTrade,
  parseHyperliquidTrade,
  parseKrakenTrade,
  parseOkxTrade,
} from "./trade-parsers";

describe("public trade parsers", () => {
  it("parses Binance aggregate trades and derives taker side from maker flag", () => {
    expect(
      parseBinanceAggTrade(
        { e: "aggTrade", s: "BTCUSDT", a: 12, p: "100.5", q: "0.25", T: 123, m: true },
        "BTCUSDT",
      ),
    ).toEqual([
      { id: "12", price: 100.5, size: 0.25, side: "sell", timestamp: 123 },
    ]);

    expect(
      parseBinanceAggTrade(
        { e: "aggTrade", s: "BTCUSDT", a: 13, p: "101", q: "0.5", T: 124, m: false },
        "BTCUSDT",
      )[0]?.side,
    ).toBe("buy");
  });

  it("parses a Bybit publicTrade batch", () => {
    expect(
      parseBybitPublicTrade(
        {
          topic: "publicTrade.BTCUSDT",
          data: [
            { T: 123, s: "BTCUSDT", S: "Buy", v: "0.1", p: "100", i: "x" },
            { T: 124, s: "BTCUSDT", S: "Sell", v: "0.2", p: "99", i: "y" },
          ],
        },
        "BTCUSDT",
      ),
    ).toEqual([
      { id: "x", price: 100, size: 0.1, side: "buy", timestamp: 123 },
      { id: "y", price: 99, size: 0.2, side: "sell", timestamp: 124 },
    ]);
  });

  it("parses OKX trades", () => {
    expect(
      parseOkxTrade(
        {
          arg: { channel: "trades", instId: "BTC-USDT" },
          data: [{ tradeId: "1", px: "100", sz: "0.2", side: "buy", ts: "123" }],
        },
        "BTC-USDT",
      ),
    ).toEqual([
      { id: "1", price: 100, size: 0.2, side: "buy", timestamp: 123 },
    ]);
  });

  it("parses Bitget trades", () => {
    expect(
      parseBitgetTrade(
        {
          arg: { instType: "SPOT", channel: "trade", instId: "BTCUSDT" },
          data: [{ tradeId: "1", price: "100", size: "0.2", side: "sell", ts: "123" }],
        },
        "BTCUSDT",
      ),
    ).toEqual([
      { id: "1", price: 100, size: 0.2, side: "sell", timestamp: 123 },
    ]);
  });

  it("parses Kraken taker-side trades with RFC3339 timestamps", () => {
    expect(
      parseKrakenTrade(
        {
          channel: "trade",
          type: "update",
          data: [
            {
              symbol: "BTC/USD",
              side: "sell",
              price: 100.5,
              qty: 0.25,
              ord_type: "market",
              trade_id: 42,
              timestamp: "2024-01-01T00:00:00.123Z",
            },
          ],
        },
        "BTC/USD",
      ),
    ).toEqual([
      {
        id: "42",
        price: 100.5,
        size: 0.25,
        side: "sell",
        timestamp: Date.parse("2024-01-01T00:00:00.123Z"),
      },
    ]);
  });

  it("parses Hyperliquid aggressor-side trades with a composite unique id", () => {
    expect(
      parseHyperliquidTrade(
        {
          channel: "trades",
          data: [
            { coin: "BTC", side: "B", px: "100", sz: "0.2", time: 123, tid: 987 },
            { coin: "ETH", side: "A", px: "99", sz: "0.1", time: 124, tid: 988 },
          ],
        },
        "BTC",
      ),
    ).toEqual([
      {
        id: "hyperliquid-123-BTC-987",
        price: 100,
        size: 0.2,
        side: "buy",
        timestamp: 123,
      },
    ]);
  });

  it("rejects malformed and unrelated frames", () => {
    expect(parseBinanceAggTrade({ e: "aggTrade", s: "ETHUSDT" }, "BTCUSDT")).toEqual([]);
    expect(parseBybitPublicTrade({ topic: "publicTrade.ETHUSDT", data: [] }, "BTCUSDT")).toEqual([]);
    expect(parseOkxTrade({ arg: { channel: "tickers" }, data: [] }, "BTC-USDT")).toEqual([]);
    expect(parseBitgetTrade({ arg: { channel: "books5" }, data: [] }, "BTCUSDT")).toEqual([]);
    expect(parseKrakenTrade({ channel: "book", data: [] }, "BTC/USD")).toEqual([]);
    expect(parseHyperliquidTrade({ channel: "l2Book", data: [] }, "BTC")).toEqual([]);
  });
});
