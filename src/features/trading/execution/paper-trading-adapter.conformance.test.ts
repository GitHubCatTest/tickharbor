import { describe, expect, it } from "vitest";
import {
  createMemoryPaperTradingAdapter,
  createPaperTradingEngine,
  PaperTradingError,
  type PaperTradingEngineOptions,
} from "../engine";
import {
  buildPaperBracketOrderPlan,
  createPaperTradingAdapter,
  submitPaperBracketOrderPlan,
  validatePaperBracketTicket,
  type ExecutionEvent,
} from "./index";

function makeHarness(options: PaperTradingEngineOptions = {}) {
  let id = 0;
  const persistence = createMemoryPaperTradingAdapter();
  const engine = createPaperTradingEngine({
    initialCash: 10_000,
    feeRate: 0,
    slippageRate: 0,
    persistence,
    idFactory: () => `conformance-${++id}`,
    ...options,
  });
  const adapter = createPaperTradingAdapter(engine, { now: () => 2_000 });
  const events: ExecutionEvent[] = [];
  const disconnect = adapter.connect({ onExecutionEvent: (event) => events.push(event) });
  return { adapter, engine, events, persistence, disconnect };
}

function operationEvents(events: ExecutionEvent[]) {
  return events.filter((event) => event.cause.operation !== "snapshot");
}

describe("PaperTradingAdapter conformance", () => {
  it("describes a local paper venue with explicit capability flags and no live routing", () => {
    const { adapter, disconnect } = makeHarness();
    expect(adapter.descriptor).toMatchObject({
      venue: "paper",
      liveOrderRouting: false,
    });
    expect(adapter.capabilities).toMatchObject({
      marketOrders: true,
      limitOrders: true,
      stopOrders: true,
      takeProfitOrders: true,
      trailingStopOrders: true,
      parentChildOrders: true,
      ocoOrders: true,
      cancelOrder: true,
      modifyOrder: true,
      cancelReplaceOrder: false,
      accountSnapshots: true,
      candleProcessing: true,
      orderEvents: true,
      positionEvents: true,
    });
    expect(adapter.descriptor).not.toHaveProperty("apiKey");
    expect(adapter.descriptor).not.toHaveProperty("secret");
    disconnect();
  });

  it("replays an account snapshot and reports snapshots without mutating state", () => {
    const { adapter, events } = makeHarness();
    expect(events[0]).toMatchObject({ type: "account", cause: { operation: "snapshot" } });
    const snapshot = adapter.getAccountSnapshot();
    expect(snapshot.venue).toBe("paper");
    expect(snapshot.cashBalance).toBe(10_000);
    expect(snapshot.equity).toBe(10_000);
    expect(snapshot.openOrders).toEqual([]);
    expect(snapshot.positions).toEqual([]);
    expect(adapter.validateOrder({
      type: "market",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
    }, { markPrice: 100 })).toEqual([]);
  });

  it("emits causally ordered order, position, trade, and account events for a market fill", async () => {
    const { adapter, events } = makeHarness();
    const order = await adapter.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      { markPrice: 100, source: "conformance" },
    );
    expect(order.status).toBe("filled");

    const causal = operationEvents(events);
    const orderAccepted = causal.findIndex((event) => event.type === "order" && event.kind === "accepted");
    const orderFilled = causal.findIndex((event) => event.type === "order" && event.kind === "filled");
    const positionOpened = causal.findIndex((event) => event.type === "position" && event.kind === "opened");
    const trade = causal.findIndex((event) => event.type === "trade");
    const account = causal.findIndex((event) => event.type === "account");
    expect(orderAccepted).toBeGreaterThanOrEqual(0);
    expect(orderFilled).toBeGreaterThan(orderAccepted);
    expect(positionOpened).toBeGreaterThan(orderFilled);
    expect(trade).toBeGreaterThan(positionOpened);
    expect(account).toBeGreaterThan(trade);
    expect(causal.map((event) => event.sequence)).toEqual(
      [...causal.map((event) => event.sequence)].sort((a, b) => a - b),
    );
    expect(causal[orderFilled]).toMatchObject({
      cause: { operation: "submit", orderId: order.id, source: "conformance" },
    });
  });

  it("does not emit spurious updates for unchanged orders cloned by engine drafts", async () => {
    const { adapter, events } = makeHarness();
    const first = await adapter.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    const beforeSecondSubmit = events.length;
    await adapter.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 94,
    });
    const firstOrderEvents = events
      .slice(beforeSecondSubmit)
      .filter((event) => event.type === "order" && event.order.id === first.id);
    expect(firstOrderEvents).toEqual([]);
  });

  it("supports cancellation and emits no position effects for an unfilled resting order", async () => {
    const { adapter, events } = makeHarness();
    const order = await adapter.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      limitPrice: 95,
    });
    expect(order.status).toBe("open");

    const cancelled = await adapter.cancelOrder(order.id, { source: "conformance" });
    expect(cancelled.status).toBe("cancelled");
    const causal = operationEvents(events).filter((event) => event.cause.operation === "cancel");
    expect(causal.some((event) => event.type === "order" && event.kind === "cancelled" && event.order.id === order.id)).toBe(true);
    expect(causal.some((event) => event.type === "position" || event.type === "trade")).toBe(false);
    expect(causal.at(-1)?.type).toBe("account");
  });

  it("modifies trigger prices in place without disturbing OCO or parent links", async () => {
    const { adapter, events } = makeHarness();
    const entry = await adapter.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      { markPrice: 100 },
    );
    const stop = await adapter.submitOrder({
      type: "stop-market",
      symbol: "BTCUSDT",
      side: "sell",
      quantity: 1,
      triggerPrice: 95,
      reduceOnly: true,
      parentOrderId: entry.id,
    });

    const modified = await adapter.modifyOrder(stop.id, { triggerPrice: 94 });
    expect(modified).toMatchObject({
      id: stop.id,
      status: "open",
      triggerPrice: 94,
      parentOrderId: entry.id,
      reduceOnly: true,
    });
    const update = operationEvents(events).find(
      (event) =>
        event.type === "order" &&
        event.kind === "updated" &&
        event.order.id === stop.id &&
        event.cause.operation === "modify",
    );
    expect(update).toBeDefined();
  });

  it("rejects structurally impossible modifications without changing the order", async () => {
    const { adapter } = makeHarness();
    const order = await adapter.submitOrder({
      type: "stop-market",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 1,
      triggerPrice: 105,
    });
    await expect(adapter.modifyOrder(order.id, { limitPrice: 100 })).rejects.toBeInstanceOf(PaperTradingError);
    expect(adapter.listOrders().find((candidate) => candidate.id === order.id)).toMatchObject({
      status: "open",
      triggerPrice: 105,
      limitPrice: undefined,
    });
  });

  it("surfaces validation rejections before state mutation", async () => {
    const { adapter, events } = makeHarness({ initialCash: 50 });
    await expect(
      adapter.submitOrder(
        { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
        { markPrice: 100 },
      ),
    ).rejects.toBeInstanceOf(PaperTradingError);
    expect(adapter.listOrders()).toEqual([]);
    expect(operationEvents(events)).toEqual([]);
  });

  it("reports order removal and position closure when the paper account resets", async () => {
    const { adapter, events } = makeHarness();
    const entry = await adapter.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      { markPrice: 100 },
    );
    const resting = await adapter.submitOrder({
      type: "limit",
      symbol: "BTCUSDT",
      side: "sell",
      quantity: 1,
      limitPrice: 110,
    });
    await adapter.resetAccount();
    const resetEvents = operationEvents(events).filter((event) => event.cause.operation === "reset");
    expect(resetEvents.some((event) =>
      event.type === "order" && event.kind === "removed" && event.order.id === resting.id,
    )).toBe(true);
    expect(resetEvents.some((event) =>
      event.type === "order" && event.kind === "removed" && event.order.id === entry.id,
    )).toBe(true);
    expect(resetEvents.some((event) => event.type === "position" && event.kind === "closed")).toBe(true);
    expect(resetEvents.at(-1)).toMatchObject({ type: "account" });
    expect(adapter.getAccountSnapshot()).toMatchObject({
      cashBalance: 10_000,
      equity: 10_000,
      openOrdersCount: 0,
      openPositionsCount: 0,
    });
  });

  it("publishes direct engine mutations as external causal events", async () => {
    const { adapter, engine, events } = makeHarness();
    engine.submitOrder(
      { type: "market", symbol: "ETHUSDT", side: "buy", quantity: 1 },
      100,
      3_000,
    );
    const external = operationEvents(events);
    expect(external.some((event) => event.cause.operation === "external")).toBe(true);
    expect(adapter.getAccountSnapshot().positions).toHaveLength(1);
  });
});

describe("paper bracket mapping and lifecycle", () => {
  it("maps a long chart ticket to a market entry plus reduce-only parent/child OCO exits", () => {
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "btcusdt",
      direction: "long",
      quantity: 0.25,
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 110,
      ocoGroupId: "bracket-test",
    });
    expect(issues).toEqual([]);
    expect(plan?.entry).toEqual({
      type: "market",
      symbol: "BTCUSDT",
      side: "buy",
      quantity: 0.25,
    });
    expect(plan?.exits).toEqual([
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 0.25,
        triggerPrice: 95,
        reduceOnly: true,
        ocoGroupId: "bracket-test",
      },
      {
        type: "take-profit-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 0.25,
        triggerPrice: 110,
        reduceOnly: true,
        ocoGroupId: "bracket-test",
      },
    ]);
  });

  it("validates direction-specific stop and take-profit price relationships", () => {
    expect(validatePaperBracketTicket({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 101,
      takeProfit: 99,
    }).map((issue) => issue.field)).toEqual(["stopLoss", "takeProfit"]);
    expect(validatePaperBracketTicket({
      symbol: "BTCUSDT",
      direction: "short",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 99,
      takeProfit: 101,
    }).map((issue) => issue.field)).toEqual(["stopLoss", "takeProfit"]);
  });

  it("submits parent/child OCO brackets and stops out the sibling conservatively", async () => {
    const { adapter, events } = makeHarness();
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 110,
      ocoGroupId: "bracket-test",
    });
    expect(issues).toEqual([]);
    expect(plan).not.toBeNull();

    const result = await submitPaperBracketOrderPlan(adapter, plan!, {
      markPrice: 100,
      source: "conformance",
    });
    expect(result.complete).toBe(true);
    expect(result.entry.status).toBe("filled");
    expect(result.childOrders).toHaveLength(2);
    expect(result.childOrders.every((order) => order.parentOrderId === result.entry.id)).toBe(true);
    expect(new Set(result.childOrders.map((order) => order.ocoGroupId))).toEqual(new Set(["bracket-test"]));
    expect(result.childOrders.every((order) => order.reduceOnly)).toBe(true);

    const filled = await adapter.processMarketPrice("BTCUSDT", 95);
    expect(filled.map((order) => order.type)).toEqual(["stop-market"]);
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.type === "stop-market")?.status).toBe("filled");
    expect(orders.find((order) => order.type === "take-profit-market")?.status).toBe("cancelled");
    expect(adapter.getAccountSnapshot().positions).toEqual([]);

    const causal = operationEvents(events).filter((event) => event.cause.operation === "market-data");
    const stopFill = causal.findIndex((event) =>
      event.type === "order" && event.kind === "filled" && event.order.type === "stop-market",
    );
    const siblingCancel = causal.findIndex((event) =>
      event.type === "order" && event.kind === "cancelled" && event.order.type === "take-profit-market",
    );
    const positionClosed = causal.findIndex((event) => event.type === "position" && event.kind === "closed");
    expect(stopFill).toBeGreaterThanOrEqual(0);
    expect(positionClosed).toBeGreaterThan(stopFill);
    expect(siblingCancel).toBeGreaterThan(positionClosed);
    const closedEvent = causal.find((event) => event.type === "position" && event.kind === "closed");
    expect(closedEvent?.cause.orderId).toBe(filled[0].id);
  });

  it("preserves conservative stop-first candle semantics for ambiguous OCO bracket fills", async () => {
    const { adapter } = makeHarness();
    const { plan } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 110,
      ocoGroupId: "candle-bracket",
    });
    const result = await submitPaperBracketOrderPlan(adapter, plan!, { markPrice: 100 });
    expect(result.complete).toBe(true);

    const filled = await adapter.processCandle("BTCUSDT", {
      timestamp: 4_000,
      open: 100,
      high: 111,
      low: 94,
      close: 98,
    });
    expect(filled).toHaveLength(1);
    expect(filled[0].type).toBe("stop-market");
    expect(filled[0].averageFillPrice).toBe(95);
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.type === "take-profit-market")?.status).toBe("cancelled");
    expect(adapter.getAccountSnapshot().positions).toEqual([]);
  });

  it("cancels one bracket child through the adapter and cascades its OCO sibling", async () => {
    const { adapter } = makeHarness();
    const { plan } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "short",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 105,
      takeProfit: 90,
      ocoGroupId: "short-bracket",
    });
    const result = await submitPaperBracketOrderPlan(adapter, plan!, { markPrice: 100 });
    const stop = result.childOrders.find((order) => order.type === "stop-market");
    const takeProfit = result.childOrders.find((order) => order.type === "take-profit-market");
    expect(stop).toBeDefined();
    expect(takeProfit).toBeDefined();

    await adapter.cancelOrder(stop!.id);
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.id === stop!.id)?.status).toBe("cancelled");
    expect(orders.find((order) => order.id === takeProfit!.id)?.status).toBe("cancelled");
  });

  it("accepts a resting limit-entry bracket and activates reduce-only OCO children only after the parent fills", async () => {
    const { adapter } = makeHarness();
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 95,
      entryType: "limit",
      stopLoss: 90,
      takeProfit: 105,
      ocoGroupId: "limit-entry-bracket",
    });
    expect(issues).toEqual([]);
    const result = await submitPaperBracketOrderPlan(adapter, plan!, {
      markPrice: 100,
      source: "conformance",
    });

    expect(result.complete).toBe(true);
    expect(result.entry).toMatchObject({ type: "limit", status: "open", limitPrice: 95 });
    expect(result.childOrders).toHaveLength(2);
    expect(result.childOrders.every((order) =>
      order.status === "open" &&
      order.parentOrderId === result.entry.id &&
      order.workingAt == null &&
      order.reduceOnly === true,
    )).toBe(true);
    expect(adapter.getAccountSnapshot().positions).toEqual([]);

    const entryFills = await adapter.processMarketPrice("BTCUSDT", 95);
    expect(entryFills.map((order) => order.id)).toEqual([result.entry.id]);
    const activatedChildren = adapter
      .listOrders("BTCUSDT")
      .filter((order) => order.parentOrderId === result.entry.id);
    expect(activatedChildren.every((order) => order.status === "open" && order.workingAt != null)).toBe(true);
    expect(adapter.listPositions()).toHaveLength(1);

    const exitFills = await adapter.processMarketPrice("BTCUSDT", 105);
    expect(exitFills.map((order) => order.type)).toEqual(["take-profit-market"]);
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.type === "take-profit-market")?.status).toBe("filled");
    expect(orders.find((order) => order.type === "stop-market")?.status).toBe("cancelled");
    expect(adapter.getAccountSnapshot().positions).toEqual([]);
  });

  it("cancelling a resting limit-entry parent cascades to its inactive bracket children", async () => {
    const { adapter } = makeHarness();
    const { plan } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "short",
      quantity: 1,
      entryPrice: 105,
      entryType: "limit",
      stopLoss: 110,
      takeProfit: 95,
      ocoGroupId: "cancel-limit-bracket",
    });
    const result = await submitPaperBracketOrderPlan(adapter, plan!, { markPrice: 100 });
    expect(result.entry.status).toBe("open");
    expect(result.childOrders).toHaveLength(2);

    await adapter.cancelOrder(result.entry.id, { source: "conformance" });
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.id === result.entry.id)?.status).toBe("cancelled");
    expect(result.childOrders.every((child) =>
      orders.find((order) => order.id === child.id)?.status === "cancelled",
    )).toBe(true);
    expect(adapter.listPositions()).toEqual([]);
  });

  it("compensates a resting limit parent when protective child validation fails", async () => {
    const { adapter } = makeHarness({ initialCash: 105 });
    const { plan, issues } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "short",
      quantity: 1,
      entryPrice: 105,
      entryType: "limit",
      stopLoss: 250,
      takeProfit: 95,
      ocoGroupId: "unfunded-exit-bracket",
    });
    expect(issues).toEqual([]);

    await expect(
      submitPaperBracketOrderPlan(adapter, plan!, { markPrice: 100 }),
    ).rejects.toBeInstanceOf(PaperTradingError);
    const snapshot = adapter.getAccountSnapshot();
    expect(snapshot.openOrdersCount).toBe(0);
    expect(snapshot.positions).toEqual([]);
    const orders = adapter.listOrders("BTCUSDT");
    expect(orders.find((order) => order.type === "limit")?.status).toBe("cancelled");
    expect(orders.some((order) => order.status === "open")).toBe(false);
  });

  it("exposes adapter trade history without revealing mutable engine records", async () => {
    const { adapter, engine } = makeHarness();
    const order = await adapter.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      { markPrice: 100 },
    );
    const trades = adapter.listTrades("btcusdt");
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ orderId: order.id, symbol: "BTCUSDT", price: 100 });
    expect(trades[0]).not.toBe(engine.getTrades()[0]);
  });

  it("persists bracket state in the existing engine format across adapter instances", async () => {
    const harness = makeHarness();
    const { plan } = buildPaperBracketOrderPlan({
      symbol: "BTCUSDT",
      direction: "long",
      quantity: 1,
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 110,
      ocoGroupId: "persisted-bracket",
    });
    const result = await submitPaperBracketOrderPlan(harness.adapter, plan!, { markPrice: 100 });
    expect(result.complete).toBe(true);

    let id = 100;
    const reloadedEngine = createPaperTradingEngine({
      initialCash: 10_000,
      feeRate: 0,
      slippageRate: 0,
      persistence: harness.persistence,
      idFactory: () => `reload-${++id}`,
    });
    const reloadedOrders = reloadedEngine.getOrderHistory();
    expect(reloadedEngine.getState().version).toBe(2);
    expect(reloadedOrders).toHaveLength(3);
    expect(reloadedOrders.filter((order) => order.parentOrderId === result.entry.id)).toHaveLength(2);
    expect(reloadedOrders.filter((order) => order.ocoGroupId === "persisted-bracket")).toHaveLength(2);
  });
});
