import { describe, expect, it } from "vitest";
import {
  createMemoryPaperTradingAdapter,
  createPaperTradingEngine,
  PaperTradingError,
  type PaperTradingEngineOptions,
} from "./index";

function makeEngine(options: PaperTradingEngineOptions = {}) {
  let id = 0;
  return createPaperTradingEngine({
    initialCash: 10_000,
    feeRate: 0.001,
    slippageRate: 0,
    now: () => 1_000,
    idFactory: () => `test-${++id}`,
    ...options,
  });
}

describe("PaperTradingEngine accounting", () => {
  it("fully funds market buys, weights average entry, and values equity", () => {
    const engine = makeEngine();

    const first = engine.submitOrder(
      { type: "market", symbol: "btcusdt", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    expect(first.status).toBe("filled");
    expect(first.averageFillPrice).toBe(100);
    expect(engine.getState().cashBalance).toBeCloseTo(9_899.9, 8);

    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      110,
      1_100,
    );
    const position = engine.getPosition("BTCUSDT");
    expect(position?.quantity).toBeCloseTo(2, 10);
    expect(position?.averageEntryPrice).toBeCloseTo(105, 10);
    expect(position?.openEntryFees).toBeCloseTo(0.21, 10);
    expect(engine.getState().cashBalance).toBeCloseTo(9_789.79, 8);

    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "sell", quantity: 1 },
      110,
      1_200,
    );
    const state = engine.getState();
    expect(state.cashBalance).toBeCloseTo(9_899.68, 8);
    expect(state.realizedPnl).toBeCloseTo(4.785, 8);
    expect(state.totalFees).toBeCloseTo(0.32, 8);
    expect(state.positions[0]?.quantity).toBeCloseTo(1, 10);
    expect(state.positions[0]?.openEntryFees).toBeCloseTo(0.105, 10);

    const summary = engine.getAccountSummary({ BTCUSDT: 110 });
    expect(summary.equity).toBeCloseTo(10_009.68, 8);
    expect(summary.unrealizedPnl).toBeCloseTo(5, 8);
    expect(state.trades).toHaveLength(3);
    expect(state.trades[2].positionEffect).toBe("reduce");
  });

  it("applies adverse market-order slippage to fills", () => {
    const engine = makeEngine({ feeRate: 0, slippageRate: 0.01 });

    const buy = engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    expect(buy.averageFillPrice).toBeCloseTo(101, 10);
    expect(engine.getState().cashBalance).toBeCloseTo(9_899, 8);

    const sell = engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "sell", quantity: 1 },
      100,
      1_100,
    );
    expect(sell.averageFillPrice).toBeCloseTo(99, 10);
    expect(engine.getState().cashBalance).toBeCloseTo(9_998, 8);
    expect(engine.getState().realizedPnl).toBeCloseTo(-2, 8);
  });

  it("tracks independent positions across multiple symbols", () => {
    const engine = makeEngine({ initialCash: 1_000, feeRate: 0 });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    engine.submitOrder(
      { type: "market", symbol: "ETHUSDT", side: "sell", quantity: 2 },
      50,
      1_100,
    );

    expect(engine.getState().cashBalance).toBeCloseTo(800, 8);
    expect(engine.getState().positions).toHaveLength(2);
    const summary = engine.getAccountSummary({ BTCUSDT: 110, ETHUSDT: 40 });
    expect(summary.longMarketValue).toBeCloseTo(110, 8);
    expect(summary.reservedMargin).toBeCloseTo(100, 8);
    expect(summary.unrealizedPnl).toBeCloseTo(30, 8);
    expect(summary.equity).toBeCloseTo(1_030, 8);
  });

  it("keeps average entry on reduction and weights it only on a later increase", () => {
    const engine = makeEngine({ feeRate: 0 });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 2 },
      100,
      1_000,
    );
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "sell", quantity: 1 },
      110,
      1_100,
    );
    expect(engine.getPosition("BTCUSDT")?.averageEntryPrice).toBe(100);

    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      120,
      1_200,
    );
    const position = engine.getPosition("BTCUSDT");
    expect(position?.quantity).toBeCloseTo(2, 10);
    expect(position?.averageEntryPrice).toBeCloseTo(110, 10);
    expect(engine.getState().cashBalance).toBeCloseTo(9_790, 8);
    expect(engine.getAccountSummary({ BTCUSDT: 120 }).equity).toBeCloseTo(10_030, 8);
  });

  it("reserves and releases short margin while covering", () => {
    const engine = makeEngine();

    engine.submitOrder(
      { type: "market", symbol: "ETHUSDT", side: "sell", quantity: 2 },
      100,
      1_000,
    );
    let position = engine.getPosition("ETHUSDT");
    expect(position?.side).toBe("short");
    expect(position?.marginReserved).toBeCloseTo(200, 8);
    expect(engine.getState().cashBalance).toBeCloseTo(9_799.8, 8);
    expect(engine.getAccountSummary({ ETHUSDT: 100 }).equity).toBeCloseTo(9_999.8, 8);

    engine.submitOrder(
      { type: "market", symbol: "ETHUSDT", side: "buy", quantity: 1 },
      90,
      1_100,
    );
    position = engine.getPosition("ETHUSDT");
    expect(position?.quantity).toBeCloseTo(1, 10);
    expect(position?.marginReserved).toBeCloseTo(100, 8);
    expect(position?.openEntryFees).toBeCloseTo(0.1, 8);
    expect(engine.getState().cashBalance).toBeCloseTo(9_909.71, 8);
    expect(engine.getState().realizedPnl).toBeCloseTo(9.81, 8);

    engine.closePosition("ETHUSDT", 80, 1_200);
    expect(engine.getPosition("ETHUSDT")).toBeNull();
    expect(engine.getState().cashBalance).toBeCloseTo(10_029.63, 8);
    expect(engine.getState().realizedPnl).toBeCloseTo(29.63, 8);
  });

  it("closes and opens a new opposite position on reversal", () => {
    const engine = makeEngine({ feeRate: 0 });
    engine.submitOrder(
      { type: "market", symbol: "SOLUSDT", side: "buy", quantity: 2 },
      100,
      1_000,
    );

    const reversal = engine.submitOrder(
      { type: "market", symbol: "SOLUSDT", side: "sell", quantity: 3 },
      110,
      1_100,
    );
    expect(reversal.status).toBe("filled");
    const position = engine.getPosition("SOLUSDT");
    expect(position?.side).toBe("short");
    expect(position?.quantity).toBeCloseTo(1, 10);
    expect(position?.averageEntryPrice).toBe(110);
    expect(engine.getState().cashBalance).toBeCloseTo(9_910, 8);
    expect(engine.getState().realizedPnl).toBeCloseTo(20, 8);
    expect(engine.getState().trades[1].positionEffect).toBe("reverse");
    expect(engine.getState().positionHistory.map((entry) => entry.type)).toEqual([
      "opened",
      "closed",
      "opened",
    ]);
  });
});

describe("PaperTradingEngine orders and validation", () => {
  it("rests limit orders, fills them on crossing prices, and can cancel open orders", () => {
    const engine = makeEngine();
    const order = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    expect(order.status).toBe("open");
    expect(engine.getState().cashBalance).toBe(10_000);

    expect(engine.processPriceUpdate("BTCUSDT", 96, 1_100)).toHaveLength(0);
    const filled = engine.processPriceUpdate("BTCUSDT", 94, 1_200);
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(94);
    expect(engine.getState().cashBalance).toBeCloseTo(9_905.906, 8);

    const resting = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "sell",
      quantity: 0.5,
      limitPrice: 100,
    });
    const cancelled = engine.cancelOrder(resting.id, 1_300);
    expect(cancelled.status).toBe("cancelled");
    expect(engine.getOpenOrders()).toHaveLength(0);
  });

  it("uses a gap-open price when it is better than the candle limit fill", () => {
    const engine = makeEngine({ feeRate: 0 });
    engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 100,
    });

    const filled = engine.processCandle("BTCUSDT", {
      timestamp: 1_100,
      open: 90,
      high: 99,
      low: 89,
      close: 95,
    });
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(90);
    expect(engine.getPosition("BTCUSDT")?.averageEntryPrice).toBe(90);
  });

  it("rejects invalid shape, insufficient funds, disabled shorts, and notional limits", () => {
    const engine = makeEngine({ allowShort: false, maxOrderNotional: 500 });
    expect(
      engine.validateOrder(
        { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 0 },
        100,
      ).map((issue) => issue.code),
    ).toContain("invalid-quantity");
    expect(
      engine.validateOrder(
        { type: "market", symbol: "BTCUSDT", side: "sell", quantity: 1 },
        100,
      ).map((issue) => issue.code),
    ).toContain("shorting-disabled");
    expect(
      engine.validateOrder(
        { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 10 },
        100,
      ).map((issue) => issue.code),
    ).toContain("max-order-notional-exceeded");

    const smallAccount = makeEngine({ initialCash: 50, feeRate: 0 });
    expect(
      smallAccount.validateOrder(
        { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
        100,
      ).map((issue) => issue.code),
    ).toContain("insufficient-funds");
    expect(() =>
      smallAccount.submitOrder(
        { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
        100,
      ),
    ).toThrow(PaperTradingError);
    expect(
      smallAccount.validateOrder({
        type: "market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
      }).map((issue) => issue.code),
    ).toContain("market-price-required");
  });

  it("round-trips state through a persistence adapter", () => {
    const adapter = createMemoryPaperTradingAdapter();
    const engine = makeEngine({ persistence: adapter });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );

    const restored = makeEngine({ persistence: adapter });
    expect(restored.getState().cashBalance).toBeCloseTo(engine.getState().cashBalance, 10);
    expect(restored.getPosition("BTCUSDT")?.quantity).toBe(1);
    expect(restored.getTrades()).toHaveLength(1);

    restored.clearPersistence();
    expect(adapter.load()).toBeNull();
  });
});
