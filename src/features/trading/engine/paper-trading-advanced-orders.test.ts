import { describe, expect, it } from "vitest";
import {
  createPaperTradingEngine,
  migratePaperTradingState,
  type PaperTradingEngineOptions,
  type PaperTradingState,
} from "./index";

function makeEngine(options: PaperTradingEngineOptions = {}) {
  let id = 0;
  return createPaperTradingEngine({
    initialCash: 10_000,
    feeRate: 0,
    slippageRate: 0,
    now: () => 1_000,
    idFactory: () => `advanced-${++id}`,
    ...options,
  });
}

function candle(
  timestamp: number,
  open: number,
  high: number,
  low: number,
  close: number,
) {
  return { timestamp, open, high, low, close };
}

describe("advanced paper order triggers", () => {
  it("triggers buy and sell stop-market orders only on their adverse side", () => {
    const engine = makeEngine();
    const buyStop = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 105,
      },
      100,
      1_000,
    );
    expect(buyStop.status).toBe("open");
    expect(engine.processPriceUpdate("BTCUSDT", 104.99, 1_100)).toHaveLength(0);
    const buyFills = engine.processPriceUpdate("BTCUSDT", 105, 1_200);
    expect(buyFills).toHaveLength(1);
    expect(buyFills[0].averageFillPrice).toBe(105);
    expect(engine.getPosition("BTCUSDT")?.side).toBe("long");

    const sellStop = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "ETHUSDT",
        side: "sell",
        quantity: 2,
        triggerPrice: 95,
      },
      100,
      1_300,
    );
    expect(sellStop.status).toBe("open");
    expect(engine.processPriceUpdate("ETHUSDT", 95.01, 1_400)).toHaveLength(0);
    const sellFills = engine.processPriceUpdate("ETHUSDT", 94.99, 1_500);
    expect(sellFills).toHaveLength(1);
    expect(engine.getPosition("ETHUSDT")).toMatchObject({ side: "short", quantity: 2 });
  });

  it("uses gap-open references for candle-triggered market stops", () => {
    const engine = makeEngine();
    engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 100,
      },
      undefined,
      1_000,
    );

    const filled = engine.processCandle("BTCUSDT", candle(2_000, 110, 112, 108, 111));
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(110);
  });

  it("activates stop-limit orders and fills them only when the limit becomes marketable", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "stop-limit",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 100,
        limitPrice: 99,
      },
      undefined,
      1_000,
    );

    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_100)).toHaveLength(0);
    const activated = engine.getState().orders.find((candidate) => candidate.id === order.id);
    expect(activated?.status).toBe("open");
    expect(activated?.triggeredAt).toBe(1_100);

    const filled = engine.processPriceUpdate("BTCUSDT", 99, 1_200);
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(99);
    expect(engine.getPosition("BTCUSDT")?.quantity).toBe(1);
  });

  it("does not fill a stop-limit from the same candle that activated it", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "stop-limit",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 100,
        limitPrice: 101,
      },
      undefined,
      1_000,
    );

    expect(engine.processCandle("BTCUSDT", candle(2_000, 99, 110, 98, 105))).toHaveLength(0);
    expect(engine.getState().orders.find((candidate) => candidate.id === order.id)?.triggeredAt).toBe(2_000);

    const filled = engine.processCandle("BTCUSDT", candle(3_000, 100, 102, 100, 101));
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(100);
  });

  it("uses side-based take-profit triggers for market and limit variants", () => {
    const engine = makeEngine();
    const sellTakeProfit = engine.submitOrder(
      {
        type: "take-profit-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 110,
      },
      undefined,
      1_000,
    );
    expect(engine.processPriceUpdate("BTCUSDT", 109.99, 1_100)).toHaveLength(0);
    expect(engine.processPriceUpdate("BTCUSDT", 110, 1_200).map((order) => order.id)).toContain(
      sellTakeProfit.id,
    );
    expect(engine.getPosition("BTCUSDT")?.side).toBe("short");

    const buyTakeProfit = engine.submitOrder(
      {
        type: "take-profit-limit",
        symbol: "ETHUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 90,
        limitPrice: 91,
      },
      undefined,
      1_300,
    );
    expect(engine.processPriceUpdate("ETHUSDT", 90.01, 1_400)).toHaveLength(0);
    const filled = engine.processPriceUpdate("ETHUSDT", 90, 1_500);
    expect(filled.map((order) => order.id)).toContain(buyTakeProfit.id);
    expect(filled[0].averageFillPrice).toBe(90);
  });

  it("ratchets trailing-stop-market orders on exact prices before triggering", () => {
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
    expect(order.trailingReferencePrice).toBe(100);
    expect(order.trailingStopPrice).toBe(95);

    expect(engine.processPriceUpdate("BTCUSDT", 110, 1_100)).toHaveLength(0);
    let current = engine.getState().orders.find((candidate) => candidate.id === order.id);
    expect(current?.trailingReferencePrice).toBe(110);
    expect(current?.trailingStopPrice).toBe(105);

    expect(engine.processPriceUpdate("BTCUSDT", 105.01, 1_200)).toHaveLength(0);
    const filled = engine.processPriceUpdate("BTCUSDT", 105, 1_300);
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(105);
    expect(engine.getPosition("BTCUSDT")?.side).toBe("short");
  });

  it("supports percent trailing offsets for buy stops", () => {
    const engine = makeEngine();
    engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        trailingPercent: 0.1,
      },
      100,
      1_000,
    );

    expect(engine.processPriceUpdate("BTCUSDT", 90, 1_100)).toHaveLength(0);
    expect(engine.processPriceUpdate("BTCUSDT", 98.99, 1_200)).toHaveLength(0);
    const filled = engine.processPriceUpdate("BTCUSDT", 99, 1_300);
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(99);
  });

  it("uses conservative candle ordering for trailing stops", () => {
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

    // Low 96 does not breach the initial 95 stop, so the high may ratchet the
    // reference to 120 only after that adverse extreme has been tested.
    expect(engine.processCandle("BTCUSDT", candle(2_000, 101, 120, 96, 119))).toHaveLength(0);
    expect(engine.getState().orders.find((candidate) => candidate.id === order.id)?.trailingStopPrice).toBe(115);

    const filled = engine.processCandle("BTCUSDT", candle(3_000, 119, 119, 114, 118));
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(115);
  });


  it("uses gap-aware candle references and slippage for take-profit market orders", () => {
    const engine = makeEngine({ slippageRate: 0.01 });
    engine.submitOrder(
      {
        type: "take-profit-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 110,
      },
      undefined,
      1_000,
    );

    const filled = engine.processCandle("BTCUSDT", candle(2_000, 115, 118, 112, 116));
    expect(filled).toHaveLength(1);
    // The bar opened beyond the trigger, so the local market approximation uses
    // that open and then applies adverse sell slippage.
    expect(filled[0].averageFillPrice).toBeCloseTo(113.85, 10);
  });

  it("activates take-profit limits on candles without same-bar limit fills", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "take-profit-limit",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 110,
        limitPrice: 109,
      },
      undefined,
      1_000,
    );

    expect(engine.processCandle("BTCUSDT", candle(2_000, 108, 112, 107, 111))).toHaveLength(0);
    expect(engine.getState().orders.find((candidate) => candidate.id === order.id)?.triggeredAt).toBe(2_000);
    const filled = engine.processCandle("BTCUSDT", candle(3_000, 111, 112, 110, 111));
    expect(filled).toHaveLength(1);
    expect(filled[0].averageFillPrice).toBe(111);
  });

  it("initializes trailing state from the first exact price when no submission mark exists", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        trailingAmount: 5,
      },
      undefined,
      1_000,
    );
    expect(order.trailingReferencePrice).toBeUndefined();

    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_100)).toHaveLength(0);
    const initialized = engine.getState().orders.find((candidate) => candidate.id === order.id);
    expect(initialized?.trailingReferencePrice).toBe(100);
    expect(initialized?.trailingStopPrice).toBe(95);
    expect(engine.processPriceUpdate("BTCUSDT", 95, 1_200)).toHaveLength(1);
  });

  it("pre-validates resting trigger market orders at trigger rather than unrelated current marks", () => {
    const engine = makeEngine({ initialCash: 120, feeRate: 0 });
    expect(
      engine.validateOrder(
        {
          type: "stop-market",
          symbol: "BTCUSDT",
          side: "buy",
          quantity: 1,
          triggerPrice: 100,
        },
        150,
      ),
    ).toHaveLength(0);
  });

  it("preserves reversal accounting when an advanced trigger fills through a position", () => {
    const engine = makeEngine({ feeRate: 0 });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 2 },
      100,
      900,
    );
    engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 3,
        triggerPrice: 110,
      },
      undefined,
      1_000,
    );

    const filled = engine.processPriceUpdate("BTCUSDT", 110, 1_100);
    expect(filled).toHaveLength(1);
    expect(engine.getPosition("BTCUSDT")).toMatchObject({ side: "short", quantity: 1 });
    expect(engine.getState().trades.at(-1)?.positionEffect).toBe("reverse");
    expect(engine.getState().realizedPnl).toBeCloseTo(20, 10);
  });

  it("validates malformed trailing offsets and trigger prices", () => {
    const engine = makeEngine();
    expect(
      engine.validateOrder({
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
      }).map((issue) => issue.code),
    ).toContain("invalid-trailing-offset");
    expect(
      engine.validateOrder({
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        trailingAmount: 1,
        trailingPercent: 0.01,
      }).map((issue) => issue.code),
    ).toContain("invalid-trailing-offset");
    expect(
      engine.validateOrder({
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: Number.NaN,
      }).map((issue) => issue.code),
    ).toContain("invalid-trigger-price");
  });
});

describe("advanced order linking and local validation flags", () => {
  it("cancels OCO siblings when one linked order fills", () => {
    const engine = makeEngine();
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      900,
    );
    const takeProfit = engine.submitOrder(
      {
        type: "take-profit-limit",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 105,
        limitPrice: 105,
        reduceOnly: true,
        ocoGroupId: "exit-1",
      },
      undefined,
      1_000,
    );
    const stop = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 90,
        reduceOnly: true,
        ocoGroupId: "exit-1",
      },
      undefined,
      1_100,
    );

    const filled = engine.processPriceUpdate("BTCUSDT", 105, 1_200);
    expect(filled.map((order) => order.id)).toContain(takeProfit.id);
    expect(engine.getState().orders.find((order) => order.id === stop.id)?.status).toBe("cancelled");
  });


  it("uses conservative stop-first ordering when an OCO bracket triggers both ways in one candle", () => {
    const engine = makeEngine({ feeRate: 0 });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      900,
    );
    const takeProfit = engine.submitOrder(
      {
        type: "take-profit-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 110,
        reduceOnly: true,
        ocoGroupId: "bracket-exit",
      },
      undefined,
      1_000,
    );
    const stop = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 90,
        reduceOnly: true,
        ocoGroupId: "bracket-exit",
      },
      undefined,
      1_100,
    );

    const filled = engine.processCandle("BTCUSDT", candle(2_000, 100, 115, 85, 100));
    expect(filled.map((order) => order.id)).toEqual([stop.id]);
    expect(filled[0].averageFillPrice).toBe(90);
    expect(engine.getState().orders.find((order) => order.id === takeProfit.id)?.status).toBe("cancelled");
  });

  it("activates parent-linked children after the parent fills and cancels them if parent is cancelled", () => {
    const engine = makeEngine();
    const parent = engine.submitOrder(
      { type: "limit", symbol: "BTCUSDT", side: "buy", quantity: 1, limitPrice: 100 },
      undefined,
      900,
    );
    const child = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 90,
        reduceOnly: true,
        parentOrderId: parent.id,
      },
      undefined,
      1_000,
    );

    expect(engine.processPriceUpdate("BTCUSDT", 101, 1_100)).toHaveLength(0);
    expect(engine.getState().orders.find((order) => order.id === child.id)?.status).toBe("open");
    expect(engine.getPosition("BTCUSDT")).toBeNull();

    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_200).map((order) => order.id)).toContain(parent.id);
    expect(engine.getState().orders.find((order) => order.id === child.id)?.workingAt).toBe(1_200);
    expect(engine.processPriceUpdate("BTCUSDT", 90, 1_300).map((order) => order.id)).toContain(child.id);

    const cancelEngine = makeEngine();
    const cancelParent = cancelEngine.submitOrder(
      { type: "limit", symbol: "BTCUSDT", side: "buy", quantity: 1, limitPrice: 100 },
      undefined,
      900,
    );
    const cancelChild = cancelEngine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 90,
        parentOrderId: cancelParent.id,
      },
      undefined,
      1_000,
    );
    cancelEngine.cancelOrder(cancelParent.id, 1_100);
    expect(cancelEngine.getState().orders.find((order) => order.id === cancelChild.id)?.status).toBe("cancelled");
  });

  it("does not let a child activated inside a candle consume that candle's prior high/low", () => {
    const engine = makeEngine();
    const parent = engine.submitOrder(
      { type: "limit", symbol: "BTCUSDT", side: "buy", quantity: 1, limitPrice: 100 },
      undefined,
      900,
    );
    const child = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        triggerPrice: 90,
        reduceOnly: true,
        parentOrderId: parent.id,
      },
      undefined,
      1_000,
    );

    const parentFill = engine.processCandle("BTCUSDT", candle(2_000, 95, 101, 89, 100));
    expect(parentFill.map((order) => order.id)).toContain(parent.id);
    expect(parentFill.map((order) => order.id)).not.toContain(child.id);
    expect(engine.getState().orders.find((order) => order.id === child.id)?.status).toBe("open");

    const childFill = engine.processCandle("BTCUSDT", candle(3_000, 95, 96, 89, 94));
    expect(childFill.map((order) => order.id)).toContain(child.id);
  });

  it("enforces reduce-only as a complete-fill local validation rule", () => {
    const engine = makeEngine({ allowShort: false });
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      900,
    );

    expect(
      engine.validateOrder(
        {
          type: "market",
          symbol: "BTCUSDT",
          side: "sell",
          quantity: 1.01,
          reduceOnly: true,
        },
        110,
      ).map((issue) => issue.code),
    ).toContain("reduce-only-violation");
    expect(
      engine.validateOrder(
        {
          type: "market",
          symbol: "BTCUSDT",
          side: "buy",
          quantity: 0.1,
          reduceOnly: true,
        },
        110,
      ).map((issue) => issue.code),
    ).toContain("reduce-only-violation");
    expect(
      engine.validateOrder(
        {
          type: "market",
          symbol: "BTCUSDT",
          side: "sell",
          quantity: 1,
          reduceOnly: true,
        },
        110,
      ),
    ).toHaveLength(0);
  });

  it("applies post-only local validation to immediately marketable plain limits", () => {
    const engine = makeEngine();
    expect(
      engine.validateOrder(
        {
          type: "limit",
          symbol: "BTCUSDT",
          side: "buy",
          quantity: 1,
          limitPrice: 100,
          postOnly: true,
        },
        99,
      ).map((issue) => issue.code),
    ).toContain("post-only-violation");
    expect(
      engine.validateOrder({
        type: "market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        postOnly: true,
      }).map((issue) => issue.code),
    ).toContain("invalid-order-flag");
  });


  it("allows a resting post-only plain limit to fill after the mark moves to it", () => {
    const engine = makeEngine({ feeRate: 0 });
    const order = engine.submitOrder(
      {
        type: "limit",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        limitPrice: 100,
        postOnly: true,
      },
      101,
      1_000,
    );
    expect(order.status).toBe("open");
    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_100)).toHaveLength(1);
    expect(engine.getPosition("BTCUSDT")?.quantity).toBe(1);
  });

  it("keeps post-only triggered limits resting on the activating tick", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      {
        type: "stop-limit",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 100,
        limitPrice: 101,
        postOnly: true,
      },
      undefined,
      1_000,
    );

    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_100)).toHaveLength(0);
    expect(engine.getState().orders.find((candidate) => candidate.id === order.id)).toMatchObject({
      status: "open",
      triggeredAt: 1_100,
    });
    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_200)).toHaveLength(1);
  });
});

describe("ordering, trigger revalidation, and persistence migration", () => {
  it("never fills a new order from candle highs or lows printed before activation", () => {
    const engine = makeEngine();
    const order = engine.submitOrder(
      { type: "limit", symbol: "BTCUSDT", side: "buy", quantity: 1, limitPrice: 100 },
      undefined,
      2_000,
    );

    expect(engine.processCandle("BTCUSDT", candle(1_500, 101, 102, 90, 101))).toHaveLength(0);
    expect(engine.getState().orders.find((candidate) => candidate.id === order.id)?.status).toBe("open");
    expect(engine.processCandle("BTCUSDT", candle(2_500, 101, 102, 99, 101))).toHaveLength(1);
  });


  it("uses the engine clock for candles with omitted timestamps", () => {
    const engine = makeEngine();
    engine.submitOrder(
      { type: "limit", symbol: "BTCUSDT", side: "buy", quantity: 1, limitPrice: 100 },
      undefined,
      1_000,
    );

    const filled = engine.processCandle("BTCUSDT", {
      open: 101,
      high: 102,
      low: 99,
      close: 100,
    });

    expect(filled).toHaveLength(1);
    expect(filled[0].filledAt).toBe(1_000);
    expect(engine.getState().latestCandleTimestamps.BTCUSDT).toBe(1_000);
  });

  it("rejects internally inconsistent candles before using their high/low", () => {
    const engine = makeEngine();
    expect(() => engine.processCandle("BTCUSDT", candle(1_000, 100, 99, 98, 100))).toThrow(
      "consistent",
    );
  });

  it("rejects out-of-order candle replay per symbol", () => {
    const engine = makeEngine();
    engine.processCandle("BTCUSDT", candle(2_000, 100, 101, 99, 100));
    expect(() => engine.processCandle("BTCUSDT", candle(1_999, 100, 101, 99, 100))).toThrow(
      "strictly increasing",
    );
  });

  it("revalidates triggered orders against current cash and rejects insufficient funds", () => {
    const engine = makeEngine({ initialCash: 150, feeRate: 0 });
    const resting = engine.submitOrder(
      {
        type: "stop-market",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        triggerPrice: 100,
      },
      undefined,
      900,
    );
    engine.submitOrder(
      { type: "market", symbol: "ETHUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    expect(engine.getState().cashBalance).toBe(50);

    expect(engine.processPriceUpdate("BTCUSDT", 100, 1_100)).toHaveLength(0);
    const rejected = engine.getState().orders.find((order) => order.id === resting.id);
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.rejectionReason).toContain("Insufficient free cash");
  });


  it("round-trips advanced order metadata through persistence", async () => {
    const { createMemoryPaperTradingAdapter } = await import("./index");
    const adapter = createMemoryPaperTradingAdapter();
    const engine = makeEngine({ persistence: adapter });
    const order = engine.submitOrder(
      {
        type: "trailing-stop-market",
        symbol: "BTCUSDT",
        side: "sell",
        quantity: 1,
        trailingAmount: 5,
        reduceOnly: false,
        ocoGroupId: "persistent-oco",
      },
      100,
      1_000,
    );

    const restored = makeEngine({ persistence: adapter });
    const restoredOrder = restored.getState().orders.find((candidate) => candidate.id === order.id);
    expect(restoredOrder).toMatchObject({
      type: "trailing-stop-market",
      trailingReferencePrice: 100,
      trailingStopPrice: 95,
      ocoGroupId: "persistent-oco",
      status: "open",
    });
    expect(restored.processPriceUpdate("BTCUSDT", 95, 1_100)).toHaveLength(1);
  });

  it("migrates version-1 persisted state losslessly to version 2", () => {
    const engine = makeEngine();
    engine.submitOrder(
      { type: "market", symbol: "BTCUSDT", side: "buy", quantity: 1 },
      100,
      1_000,
    );
    const current = engine.snapshot();
    const legacy = {
      ...current,
      version: 1,
    } as Record<string, unknown>;
    delete legacy.latestCandleTimestamps;

    const migrated = migratePaperTradingState(legacy);
    expect(migrated?.version).toBe(2);
    expect(migrated?.latestCandleTimestamps).toEqual({});
    expect(migrated?.positions).toHaveLength(1);
    expect(migrated?.cashBalance).toBeCloseTo(current.cashBalance, 10);

    let loadCount = 0;
    const restored = makeEngine({
      persistence: {
        load: () => {
          loadCount += 1;
          return legacy as unknown as PaperTradingState;
        },
        save: () => undefined,
        clear: () => undefined,
      },
    });
    expect(loadCount).toBe(1);
    expect(restored.getState().version).toBe(2);
    expect(restored.getPosition("BTCUSDT")?.quantity).toBe(1);
  });
});
