import { describe, expect, it } from "vitest";
import { createPaperTradingEngine } from "../engine";
import {
  executionOrderLineKind,
  executionOrderLinePrice,
  executionOrderModifyPatchAtPrice,
} from "./index";

function makeEngine() {
  let id = 0;
  return createPaperTradingEngine({
    initialCash: 10_000,
    feeRate: 0,
    slippageRate: 0,
    idFactory: () => `presentation-${++id}`,
  });
}

describe("execution order-line presentation", () => {
  it("maps resting limits to draggable limit-price lines", () => {
    const engine = makeEngine();
    const order = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    expect(executionOrderLinePrice(order)).toBe(95);
    expect(executionOrderLineKind(order)).toBe("order");
    expect(executionOrderModifyPatchAtPrice(order, 96)).toEqual({ limitPrice: 96 });
  });

  it("maps an untriggered stop-limit to its trigger and a triggered one to its working limit", () => {
    const engine = makeEngine();
    const resting = engine.submitOrder({
      type: "stop-limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      triggerPrice: 100,
      limitPrice: 101,
    });
    expect(executionOrderLinePrice(resting)).toBe(100);
    expect(executionOrderLineKind(resting)).toBe("sl");
    expect(executionOrderModifyPatchAtPrice(resting, 99)).toEqual({ triggerPrice: 99 });

    engine.processPriceUpdate("BTCUSDT", 100, 1_000);
    const triggered = engine.getOrderHistory().find((order) => order.id === resting.id);
    expect(triggered?.triggeredAt).toBe(1_000);
    expect(executionOrderLinePrice(triggered!)).toBe(101);
    expect(executionOrderModifyPatchAtPrice(triggered!, 102)).toEqual({ limitPrice: 102 });
  });

  it("does not represent market orders as draggable price lines", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
      },
      100,
    );
    expect(order.status).toBe("filled");
    expect(executionOrderLinePrice(order)).toBeNull();
    expect(executionOrderModifyPatchAtPrice(order, 101)).toBeNull();
  });

  it("renders trailing stops at their current stop but does not invent a price-only amendment", () => {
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
    expect(executionOrderLinePrice(order)).toBe(95);
    expect(executionOrderLineKind(order)).toBe("sl");
    expect(executionOrderModifyPatchAtPrice(order, 94)).toBeNull();
  });

});
