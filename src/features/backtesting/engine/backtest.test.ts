import { describe, expect, it } from "vitest";
import {
  BacktestValidationError,
  createMovingAverageCrossoverStrategy,
  createRsiMeanReversionStrategy,
  ema,
  rsi,
  runBacktest,
  sma,
  type BacktestStrategy,
  type BacktestStrategyTarget,
  type OhlcvCandle,
} from "@/features/backtesting";

function candle(index: number, open: number, close: number): OhlcvCandle {
  return {
    timestamp: (index + 1) * 60_000,
    open,
    high: Math.max(open, close) * 1.01,
    low: Math.min(open, close) * 0.99,
    close,
    volume: 100,
  };
}

function scriptedStrategy(
  decisions: Record<number, BacktestStrategyTarget>,
  name = "scripted",
): BacktestStrategy {
  return {
    name,
    decide({ index }) {
      return { target: decisions[index] ?? "hold" };
    },
  };
}

describe("backtest indicators", () => {
  it("calculates aligned SMA, EMA, RSI, and validation failures", () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(ema([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3]);

    const rising = Array.from({ length: 15 }, (_, index) => index + 1);
    const risingRsi = rsi(rising, 14);
    expect(risingRsi.slice(0, 14)).toEqual(Array(14).fill(null));
    expect(risingRsi[14]).toBe(100);

    const falling = Array.from({ length: 15 }, (_, index) => 15 - index);
    expect(rsi(falling, 14)[14]).toBe(0);
    expect(() => sma([1], 0)).toThrow("positive integer");
  });
});

describe("example strategies", () => {
  it("emits crossover reversal signals at aligned crossovers", () => {
    const strategy = createMovingAverageCrossoverStrategy({
      fastPeriod: 2,
      slowPeriod: 3,
      type: "sma",
    });
    const candles = [1, 2, 3, 2, 1, 2, 3].map((close, index) => candle(index, close, close));

    expect(strategy.decide({
      index: 4,
      candle: candles[4],
      candles,
      position: null,
      cash: 10_000,
      equity: 10_000,
    }).target).toBe("short");
    expect(strategy.decide({
      index: 6,
      candle: candles[6],
      candles,
      position: null,
      cash: 10_000,
      equity: 10_000,
    }).target).toBe("long");
    expect(strategy.warmup).toBe(3);
  });

  it("validates RSI mean-reversion thresholds", () => {
    expect(() =>
      createRsiMeanReversionStrategy({ oversold: 60, exitLevel: 50 }),
    ).toThrow("thresholds");
    const strategy = createRsiMeanReversionStrategy({ period: 3 });
    expect(strategy.name).toContain("RSI");
    expect(strategy.warmup).toBe(4);
  });

  it("recomputes strategy indicators when reused with different same-length series", () => {
    const strategy = createMovingAverageCrossoverStrategy({
      fastPeriod: 2,
      slowPeriod: 3,
      type: "sma",
    });
    const first = [1, 2, 3, 2, 1, 2, 3].map((close, index) => candle(index, close, close));
    const second = [10, 9, 8, 9, 10, 9, 8].map((close, index) => candle(index, close, close));

    expect(strategy.decide({
      index: 4,
      candle: first[4],
      candles: first,
      position: null,
      cash: 10_000,
      equity: 10_000,
    }).target).toBe("short");
    expect(strategy.decide({
      index: 4,
      candle: second[4],
      candles: second,
      position: null,
      cash: 10_000,
      equity: 10_000,
    }).target).toBe("long");
  });
});

describe("runBacktest", () => {
  it("executes signals at the next candle open and reports long metrics", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 105),
      candle(2, 105, 108),
      candle(3, 110, 110),
      candle(4, 110, 112),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "long", 2: "flat" }),
      {
        initialCash: 10_000,
        feeRate: 0,
        slippageRate: 0,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({
      side: "long",
      entryIndex: 1,
      exitIndex: 3,
      entryPrice: 100,
      exitPrice: 110,
      barsHeld: 2,
    });
    expect(result.trades[0].quantity).toBeCloseTo(100, 8);
    expect(result.trades[0].netPnl).toBeCloseTo(1_000, 8);
    expect(result.finalEquity).toBeCloseTo(11_000, 8);
    expect(result.metrics.totalReturnPct).toBeCloseTo(10, 8);
    expect(result.metrics.winRate).toBe(100);
    expect(result.metrics.exposure).toBeCloseTo(0.4, 8);
    expect(result.equityCurve[0].equity).toBe(10_000);
    expect(result.equityCurve[1].positionQuantity).toBeCloseTo(100, 8);
  });

  it("applies adverse slippage and entry/exit fees", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 105),
      candle(2, 105, 108),
      candle(3, 110, 110),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "long", 2: "flat" }),
      {
        initialCash: 10_000,
        feeRate: 0.001,
        slippageRate: 0.001,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );
    const trade = result.trades[0];
    expect(trade.entryPrice).toBeCloseTo(100.1, 8);
    expect(trade.exitPrice).toBeCloseTo(109.89, 8);
    expect(trade.entryFee).toBeCloseTo(10, 8);
    expect(trade.exitFee).toBeCloseTo(10.978022, 6);
    expect(trade.netPnl).toBeCloseTo(957.043956, 5);
    expect(result.finalEquity).toBeCloseTo(10_957.043956, 5);
    expect(result.metrics.totalFees).toBeCloseTo(20.978022, 6);
  });

  it("supports profitable short trades", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 96),
      candle(2, 96, 94),
      candle(3, 90, 90),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "short", 2: "flat" }),
      {
        initialCash: 10_000,
        feeRate: 0,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );
    expect(result.trades[0].side).toBe("short");
    expect(result.trades[0].netPnl).toBeCloseTo(1_000, 8);
    expect(result.finalEquity).toBeCloseTo(11_000, 8);
    expect(result.metrics.shortTrades).toBe(1);
  });

  it("computes win rate, profit factor, expectancy, and drawdown across trades", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 98),
      candle(2, 95, 97),
      candle(3, 100, 104),
      candle(4, 110, 110),
      candle(5, 110, 110),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "long", 1: "flat", 2: "long", 3: "flat" }),
      {
        initialCash: 10_000,
        feeRate: 0,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );

    expect(result.trades).toHaveLength(2);
    expect(result.trades[0].netPnl).toBeCloseTo(-500, 8);
    expect(result.trades[1].netPnl).toBeCloseTo(950, 8);
    expect(result.metrics.winningTrades).toBe(1);
    expect(result.metrics.losingTrades).toBe(1);
    expect(result.metrics.winRate).toBe(50);
    expect(result.metrics.profitFactor).toBeCloseTo(1.9, 8);
    expect(result.metrics.expectancy).toBeCloseTo(225, 8);
    expect(result.metrics.maxDrawdown).toBeCloseTo(500, 8);
    expect(result.metrics.maxDrawdownPct).toBeCloseTo(5, 8);
    expect(result.finalEquity).toBeCloseTo(10_450, 8);
  });

  it("supports fixed-quantity sizing independently of account equity", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 105),
      candle(2, 105, 108),
      candle(3, 110, 110),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "long", 2: "flat" }),
      {
        initialCash: 1_000,
        feeRate: 0,
        positionSizing: { type: "fixed-quantity", quantity: 2 },
      },
    );
    expect(result.trades[0].quantity).toBe(2);
    expect(result.trades[0].netPnl).toBeCloseTo(20, 8);
    expect(result.finalEquity).toBeCloseTo(1_020, 8);
  });

  it("reports neutral metrics for zero trades and infinite profit factor for only winners", () => {
    const candles = [candle(0, 100, 100), candle(1, 100, 100)];
    const flat = runBacktest(candles, scriptedStrategy({}), { feeRate: 0 });
    expect(flat.metrics).toMatchObject({
      totalTrades: 0,
      winRate: 0,
      profitFactor: 0,
      expectancy: 0,
      exposure: 0,
    });

    const winning = runBacktest(
      [candle(0, 100, 100), candle(1, 100, 105), candle(2, 105, 110)],
      scriptedStrategy({ 0: "long" }),
      {
        feeRate: 0,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );
    expect(winning.metrics.profitFactor).toBe(Number.POSITIVE_INFINITY);
  });

  it("maps an impermissible short target to flat rather than keeping a long open", () => {
    const candles = [
      candle(0, 100, 100),
      candle(1, 100, 102),
      candle(2, 95, 97),
      candle(3, 97, 110),
    ];
    const result = runBacktest(
      candles,
      scriptedStrategy({ 0: "long", 1: "short" }),
      {
        initialCash: 10_000,
        feeRate: 0,
        allowShort: false,
        positionSizing: { type: "percent-of-equity", fraction: 1 },
      },
    );

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].side).toBe("long");
    expect(result.trades[0].exitIndex).toBe(2);
    expect(result.finalEquity).toBeCloseTo(9_500, 8);
    expect(result.finalPosition).toBeNull();
  });

  it("force-closes at end of data by default or reports an open final position", () => {
    const candles = [candle(0, 100, 100), candle(1, 100, 105), candle(2, 105, 110)];
    const closed = runBacktest(candles, scriptedStrategy({ 0: "long" }), {
      feeRate: 0,
      positionSizing: { type: "percent-of-equity", fraction: 1 },
    });
    expect(closed.trades).toHaveLength(1);
    expect(closed.trades[0].exitReason).toBe("end-of-data");
    expect(closed.finalPosition).toBeNull();

    const open = runBacktest(candles, scriptedStrategy({ 0: "long" }), {
      feeRate: 0,
      closeOnEnd: false,
      positionSizing: { type: "percent-of-equity", fraction: 1 },
    });
    expect(open.trades).toHaveLength(0);
    expect(open.finalPosition?.side).toBe("long");
    expect(open.finalEquity).toBeCloseTo(11_000, 8);
  });

  it("rejects malformed candles and invalid configuration", () => {
    expect(() =>
      runBacktest(
        [candle(0, 100, 100), candle(0, 100, 100)],
        scriptedStrategy({}),
      ),
    ).toThrow(BacktestValidationError);
    expect(() =>
      runBacktest([candle(0, 100, 100), candle(1, 100, 100)], scriptedStrategy({}), {
        initialCash: 0,
      }),
    ).toThrow("Initial cash");
  });
});
