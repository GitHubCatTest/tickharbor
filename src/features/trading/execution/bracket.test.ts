import { describe, expect, it } from "vitest";
import { buildPaperBracketOrderPlan, validatePaperBracketTicket } from "./index";

describe("chart paper bracket payload mapping", () => {
  it("maps short entries to sell market entries and buy reduce-only exits", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: " ethusdt ",
      direction: "short",
      quantity: 2,
      entryPrice: 50,
      stopLoss: 55,
      takeProfit: 40,
      ocoGroupId: "short-oco",
    });
    expect(issues).toEqual([]);
    expect(plan?.entry).toMatchObject({ side: "sell", symbol: "ETHUSDT", quantity: 2 });
    expect(plan?.exits.map((order) => [order.type, order.side, order.triggerPrice])).toEqual([
      ["stop-market", "buy", 55],
      ["take-profit-market", "buy", 40],
    ]);
    expect(plan?.exits.every((order) => order.reduceOnly && order.ocoGroupId === "short-oco")).toBe(true);
  });

  it("does not attach an OCO group when only one exit is present", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 95,
      ocoGroupId: "unused-oco",
    });
    expect(issues).toEqual([]);
    expect(plan?.exits).toHaveLength(1);
    expect(plan?.exits[0].ocoGroupId).toBeUndefined();
  });

  it("supports market-only tickets with no bracket exits", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
    });
    expect(issues).toEqual([]);
    expect(plan?.entry.type).toBe("market");
    expect(plan?.exits).toEqual([]);
  });

  it("maps a limit-entry ticket to a resting limit parent while preserving bracket exits", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "btcusdt",
      direction: "long",
      quantity: 0.5,
      entryPrice: 95,
      entryType: "limit",
      entryPostOnly: true,
      stopLoss: 90,
      takeProfit: 105,
      ocoGroupId: "limit-bracket",
    });
    expect(issues).toEqual([]);
    expect(plan?.entry).toEqual({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 0.5,
      limitPrice: 95,
      postOnly: true,
    });
    expect(plan?.exits).toHaveLength(2);
    expect(plan?.exits.every((order) => order.reduceOnly && order.ocoGroupId === "limit-bracket")).toBe(true);
  });

  it("rejects missing symbols and non-positive numeric payload fields", () => {
    const issues = validatePaperBracketTicket({
      symbol: " ",
      direction: "long",
      quantity: 0,
      entryPrice: Number.NaN,
      stopLoss: -1,
      takeProfit: Number.POSITIVE_INFINITY,
    });
    expect(issues.map((issue) => issue.field)).toEqual([
      "symbol",
      "quantity",
      "entryPrice",
      "stopLoss",
      "takeProfit",
    ]);
  });

  it("does not produce a plan when direction validation fails", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 100,
      takeProfit: 100,
    });
    expect(plan).toBeNull();
    expect(issues.map((issue) => issue.field)).toEqual(["stopLoss", "takeProfit"]);
  });
});
