import { describe, expect, it } from "vitest";
import { createPaperTradingEngine } from "../engine";
import {
  buildExecutionOrderModifyPatch,
  buildExecutionOrderTicketRequest,
  executionOrderEditableFields,
  executionOrderTicketEntryPrice,
  executionOrderTypeSupported,
  PAPER_TRADING_ADAPTER_CAPABILITIES,
  type ExecutionCapabilities,
} from "./index";

function capabilities(overrides: Partial<ExecutionCapabilities> = {}): ExecutionCapabilities {
  return { ...PAPER_TRADING_ADAPTER_CAPABILITIES, ...overrides };
}

function makeEngine() {
  let id = 0;
  return createPaperTradingEngine({
    initialCash: 10_000,
    feeRate: 0,
    slippageRate: 0,
    idFactory: () => `ticket-${++id}`,
  });
}

describe("paper order ticket request mapping", () => {
  it("maps a limit ticket without inventing execution instructions", () => {
    expect(
      buildExecutionOrderTicketRequest({
        symbol: " btcusdt ",
        side: "buy",
        type: "limit",
        quantity: 0.5,
        limitPrice: 95,
        postOnly: true,
        reduceOnly: false,
        ocoGroupId: " group-a ",
        parentOrderId: " parent-1 ",
      }),
    ).toEqual({
      type: "limit",
      symbol: " btcusdt ",
      side: "buy",
      quantity: 0.5,
      limitPrice: 95,
      postOnly: true,
      reduceOnly: false,
      ocoGroupId: "group-a",
      parentOrderId: "parent-1",
    });
  });

  it("clears post-only for non-limit-priced order types", () => {
    const request = buildExecutionOrderTicketRequest({
      symbol: "BTCUSDT",
      side: "sell",
      type: "market",
      quantity: 1,
      postOnly: true,
    });
    expect(request.postOnly).toBe(false);
  });

  it("converts the percent trailing input into the fractional adapter representation", () => {
    const request = buildExecutionOrderTicketRequest({
      symbol: "BTCUSDT",
      side: "sell",
      type: "trailing-stop-market",
      quantity: 1,
      trailingMode: "percent",
      trailingValue: 2.5,
    });
    expect(request).toMatchObject({
      type: "trailing-stop-market",
      trailingPercent: 0.025,
    });
    expect("trailingAmount" in request).toBe(false);
  });

  it("preserves amount trailing input as an absolute quote distance", () => {
    const request = buildExecutionOrderTicketRequest({
      symbol: "BTCUSDT",
      side: "sell",
      type: "trailing-stop-market",
      quantity: 1,
      trailingMode: "amount",
      trailingValue: 12,
    });
    expect(request).toMatchObject({
      type: "trailing-stop-market",
      trailingAmount: 12,
    });
    expect("trailingPercent" in request).toBe(false);
  });

  it("selects the intended entry reference honestly for market and limit tickets", () => {
    expect(executionOrderTicketEntryPrice({ type: "market" }, 101)).toBe(101);
    expect(executionOrderTicketEntryPrice({ type: "limit", limitPrice: 95 }, 101)).toBe(95);
    expect(executionOrderTicketEntryPrice({ type: "limit", limitPrice: Number.NaN }, 101)).toBeNaN();
  });

  it("checks the adapter capability that corresponds to each order family", () => {
    const limited = capabilities({
      marketOrders: false,
      limitOrders: false,
      stopOrders: false,
      takeProfitOrders: false,
      trailingStopOrders: false,
    });
    expect(executionOrderTypeSupported(limited, "market")).toBe(false);
    expect(executionOrderTypeSupported(limited, "limit")).toBe(false);
    expect(executionOrderTypeSupported(limited, "stop-market")).toBe(false);
    expect(executionOrderTypeSupported(limited, "take-profit-limit")).toBe(false);
    expect(executionOrderTypeSupported(limited, "trailing-stop-market")).toBe(false);
    expect(executionOrderTypeSupported(capabilities(), "stop-limit")).toBe(true);
  });
});

describe("paper order modify ticket mapping", () => {
  it("allows trigger edits before activation and working-limit edits after activation", () => {
    const engine = makeEngine();
    const resting = engine.submitOrder({
      type: "stop-limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      triggerPrice: 100,
      limitPrice: 99,
    });
    expect(executionOrderEditableFields(resting)).toEqual([
      "quantity",
      "limitPrice",
      "triggerPrice",
    ]);
    expect(buildExecutionOrderModifyPatch(resting, {
      limitPrice: 98,
      triggerPrice: 99,
    })).toEqual({ limitPrice: 98, triggerPrice: 99 });

    engine.processPriceUpdate("BTCUSDT", 100, 1_000);
    const triggered = engine.getOrderHistory().find((order) => order.id === resting.id)!;
    expect(triggered.triggeredAt).toBe(1_000);
    expect(executionOrderEditableFields(triggered)).toEqual(["quantity", "limitPrice"]);
    expect(buildExecutionOrderModifyPatch(triggered, {
      limitPrice: 103,
      triggerPrice: 98,
    })).toEqual({ limitPrice: 103 });
  });

  it("never converts trailing-stop modification into a fixed trigger-price amendment", () => {
    const engine = makeEngine();
    const percentOrder = engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        trailingPercent: 0.02,
      },
      100,
    );
    expect(executionOrderEditableFields(percentOrder)).toEqual(["quantity", "trailingOffset"]);
    expect(buildExecutionOrderModifyPatch(percentOrder, {
      trailingOffset: 3,
      triggerPrice: 90,
      limitPrice: 91,
    })).toEqual({ trailingPercent: 0.03 });

    const amountOrder = engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "ETHUSDT",
        side: "sell",
        quantity: 1,
        trailingAmount: 5,
      },
      100,
    );
    expect(buildExecutionOrderModifyPatch(amountOrder, { trailingOffset: 7 })).toEqual({
      trailingAmount: 7,
    });
  });

  it("hides quantity edits when OCO or parent/child dependencies make them structurally invalid", () => {
    const engine = makeEngine();
    const parent = engine.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    expect(executionOrderEditableFields(parent, [parent])).toContain("quantity");
    const child = engine.submitOrder({
      type: "stop-market",
      symbol: "BTCUSDT",
      side: "sell",
      quantity: 1,
      triggerPrice: 90,
      parentOrderId: parent.id,
    });
    expect(executionOrderEditableFields(parent, [parent, child])).not.toContain("quantity");
    engine.cancelOrder(child.id);
    const cancelledChild = engine.getOrderHistory().find((order) => order.id === child.id)!;
    expect(executionOrderEditableFields(parent, [parent, cancelledChild])).not.toContain("quantity");

    const oco = engine.submitOrder({
      type: "limit",
      symbol: "ETHUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
      ocoGroupId: "linked",
    });
    expect(executionOrderEditableFields(oco, [oco])).not.toContain("quantity");
  });
});
