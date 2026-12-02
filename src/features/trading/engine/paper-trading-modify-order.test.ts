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
    feeRate: 0,
    slippageRate: 0,
    idFactory: () => `modify-${++id}`,
    ...options,
  });
}

describe("PaperTradingEngine order modification", () => {
  it("amends a resting limit price in place and can fill immediately at the supplied mark", () => {
    const engine = makeEngine();
    const order = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });

    const amended = engine.modifyOrder(order.id, { limitPrice: 96 }, 96, 1_000);
    expect(amended.id).toBe(order.id);
    expect(amended.status).toBe("filled");
    expect(amended.limitPrice).toBe(96);
    expect(amended.averageFillPrice).toBe(96);
    expect(engine.getPosition("BTCUSDT")?.quantity).toBe(1);
  });

  it("preserves conservative post-only validation when an amendment is marketable", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "limit",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        limitPrice: 95,
        postOnly: true,
      },
      100,
      1_000,
    );
    expect(order.status).toBe("open");
    expect(() => engine.modifyOrder(order.id, { limitPrice: 100 }, 100, 1_100)).toThrow(PaperTradingError);
    const unchanged = engine.getOrderHistory().find((candidate) => candidate.id === order.id);
    expect(unchanged).toMatchObject({ status: "open", limitPrice: 95 });
  });

  it("amends trigger prices while retaining bracket links and rejects dependent quantity changes", () => {
    const engine = makeEngine();
    const entry = engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    const stop = engine.submitOrder({
      type: "stop-market",
      symbol: "BTCUSDT",
      side: "sell",
      quantity: 1,
      triggerPrice: 95,
      reduceOnly: true,
      parentOrderId: entry.id,
      ocoGroupId: "bracket",
    });

    const amended = engine.modifyOrder(stop.id, { triggerPrice: 94 }, undefined, 1_100);
    expect(amended).toMatchObject({
      triggerPrice: 94,
      parentOrderId: entry.id,
      ocoGroupId: "bracket",
      status: "open",
    });
    expect(() => engine.modifyOrder(stop.id, { quantity: 0.5 }, undefined, 1_200)).toThrow(PaperTradingError);
    expect(engine.getOrderHistory().find((order) => order.id === stop.id)?.quantity).toBe(1);
  });

  it("recalculates trailing stop state when the trailing offset changes", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        trailingAmount: 5,
      },
      100,
      1_000,
    );
    expect(order.trailingStopPrice).toBe(95);

    const amended = engine.modifyOrder(
      order.id,
      { trailingAmount: 4, trailingPercent: null },
      110,
      1_100,
    );
    expect(amended.trailingAmount).toBe(4);
    expect(amended.trailingPercent).toBeUndefined();
    expect(amended.trailingReferencePrice).toBe(110);
    expect(amended.trailingStopPrice).toBe(106);
  });

  it("rejects type-inappropriate and terminal-order amendments", () => {
    const engine = makeEngine();
    const stop = engine.submitOrder({
      type: "stop-market",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      triggerPrice: 105,
    });
    expect(() => engine.modifyOrder(stop.id, { limitPrice: 104 }, undefined, 1_000)).toThrow(PaperTradingError);
    const cancelled = engine.cancelOrder(stop.id, 1_100);
    expect(cancelled.status).toBe("cancelled");
    expect(() => engine.modifyOrder(stop.id, { triggerPrice: 104 }, undefined, 1_200)).toThrow(/not open/);
  });

  it("persists amended orders without changing the existing persisted schema version", () => {
    const persistence = createMemoryPaperTradingAdapter();
    const engine = makeEngine({ persistence });
    const order = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    engine.modifyOrder(order.id, { limitPrice: 96 }, undefined, 1_000);

    let id = 100;
    const reloaded = createPaperTradingEngine({
      initialCash: 10_000,
      feeRate: 0,
      slippageRate: 0,
      persistence,
      idFactory: () => `reload-${++id}`,
    });
    expect(reloaded.getState().version).toBe(2);
    expect(reloaded.getOrderHistory().find((candidate) => candidate.id === order.id)).toMatchObject({
      status: "open",
      limitPrice: 96,
    });
  });
});
