import { describe, expect, it } from "vitest";
import {
  parseBinanceAggTrade,
  parseBitgetTrade,
  parseBybitPublicTrade,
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

  it("rejects malformed and unrelated frames", () => {
    expect(parseBinanceAggTrade({ e: "aggTrade", s: "ETHUSDT" }, "BTCUSDT")).toEqual([]);
    expect(parseBybitPublicTrade({ topic: "publicTrade.ETHUSDT", data: [] }, "BTCUSDT")).toEqual([]);
    expect(parseOkxTrade({ arg: { channel: "tickers" }, data: [] }, "BTC-USDT")).toEqual([]);
    expect(parseBitgetTrade({ arg: { channel: "books5" }, data: [] }, "BTCUSDT")).toEqual([]);
  });
});
