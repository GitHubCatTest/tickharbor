import { describe, expect, it } from "vitest";
import {
  MS_PER_YEAR,
  computeBuyHoldReturnPct,
  computeCagrPct,
  computeCalmarRatio,
  computeConsecutiveStats,
  computeEquityReturns,
  computeLongestDrawdownDuration,
  computeMonthlyReturns,
  computeSharpeRatio,
  computeSideMetrics,
  computeSortinoRatio,
  computeTimeInMarketPct,
  inferBarSpacingMs,
} from "./analytics";
import type { BacktestTrade, EquityCurvePoint } from "./types";

function curvePoint(
  index: number,
  equity: number,
  options: { timestamp?: number; positionQuantity?: number } = {},
): EquityCurvePoint {
  return {
    timestamp: options.timestamp ?? (index + 1) * 60_000,
    index,
    close: 100,
    cash: equity,
    unrealizedPnl: 0,
    equity,
    drawdown: 0,
    drawdownPct: 0,
    positionQuantity: options.positionQuantity ?? 0,
  };
}

let tradeSequence = 0;
function trade(netPnl: number, side: "long" | "short" = "long"): BacktestTrade {
  tradeSequence += 1;
  return {
    id: `t-${tradeSequence}`,
    side,
    quantity: 1,
    entryIndex: 0,
    exitIndex: 1,
    entryTime: 0,
    exitTime: 1,
    entryPrice: 100,
    exitPrice: 100,
    entryFee: 0,
    exitFee: 0,
    grossPnl: netPnl,
    netPnl,
    returnPct: netPnl,
    barsHeld: 1,
  };
}

describe("inferBarSpacingMs", () => {
  it("returns the median spacing, robust to outliers", () => {
    expect(inferBarSpacingMs([0, 60_000, 120_000, 180_000])).toBe(60_000);
    // One large gap does not shift the median of a regular series.
    expect(inferBarSpacingMs([0, 60_000, 120_000, 1_000_000, 1_060_000])).toBe(60_000);
    // Three spacings (10, 20, 30) -> true median.
    expect(inferBarSpacingMs([0, 10, 30, 60])).toBe(20);
    // Even count averages the two middle values (20 and 30).
    expect(inferBarSpacingMs([0, 10, 30, 60, 100])).toBe(25);
  });

  it("returns null for short or degenerate input", () => {
    expect(inferBarSpacingMs([])).toBeNull();
    expect(inferBarSpacingMs([1000])).toBeNull();
    expect(inferBarSpacingMs([1000, 1000])).toBeNull();
    expect(inferBarSpacingMs([2000, 1000])).toBeNull();
  });
});

describe("computeEquityReturns", () => {
  it("computes simple per-bar returns", () => {
    const curve = [curvePoint(0, 100), curvePoint(1, 110), curvePoint(2, 99)];
    expect(computeEquityReturns(curve)).toEqual([0.1, -0.1]);
  });

  it("skips returns whose previous equity is non-positive", () => {
    const curve = [curvePoint(0, 100), curvePoint(1, 0), curvePoint(2, 50), curvePoint(3, -10)];
    // 100 -> 0 is usable (-1); the 0 -> 50 step is skipped because its
    // denominator is zero; 50 -> -10 is usable because the positive
    // denominator keeps the sign meaningful ((-10 - 50) / 50 = -1.2).
    expect(computeEquityReturns(curve)).toEqual([-1, -1.2]);
  });

  it("returns empty for a single point", () => {
    expect(computeEquityReturns([curvePoint(0, 100)])).toEqual([]);
  });
});

describe("computeSharpeRatio", () => {
  it("annualizes mean over sample standard deviation", () => {
    // Deterministic series: mean = 0.001, sample std of [-0.001, 0.003]
    const returns = [-0.001, 0.003];
    const mean = 0.001;
    const sampleStd = Math.sqrt(((-0.001 - mean) ** 2 + (0.003 - mean) ** 2) / 1);
    const expected = (mean / sampleStd) * Math.sqrt(100);
    expect(computeSharpeRatio(returns, 100)).toBeCloseTo(expected, 8);
  });

  it("returns null for fewer than two returns or invalid annualization", () => {
    expect(computeSharpeRatio([], 100)).toBeNull();
    expect(computeSharpeRatio([0.01], 100)).toBeNull();
    expect(computeSharpeRatio([0.01, 0.02], 0)).toBeNull();
    expect(computeSharpeRatio([0.01, 0.02], -5)).toBeNull();
    expect(computeSharpeRatio([0.01, 0.02], Number.NaN)).toBeNull();
  });

  it("returns null when all returns are zero (0/0 undefined)", () => {
    expect(computeSharpeRatio([0, 0, 0], 100)).toBeNull();
  });

  it("returns signed infinity when variance is zero but the mean is not", () => {
    expect(computeSharpeRatio([0.01, 0.01, 0.01], 100)).toBe(Number.POSITIVE_INFINITY);
    expect(computeSharpeRatio([-0.01, -0.01], 100)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("computeSortinoRatio", () => {
  it("uses downside deviation against a zero target over all periods", () => {
    const returns = [0.02, -0.01, 0.03];
    const mean = (0.02 - 0.01 + 0.03) / 3;
    const downsideDeviation = Math.sqrt((0 + 0.01 ** 2 + 0) / 3);
    const expected = (mean / downsideDeviation) * Math.sqrt(50);
    expect(computeSortinoRatio(returns, 50)).toBeCloseTo(expected, 8);
  });

  it("returns positive infinity for all-positive nonzero returns", () => {
    expect(computeSortinoRatio([0.01, 0.02, 0.03], 100)).toBe(Number.POSITIVE_INFINITY);
  });

  it("returns null when all returns are zero", () => {
    expect(computeSortinoRatio([0, 0], 100)).toBeNull();
  });

  it("handles all-negative returns with a finite negative ratio", () => {
    const result = computeSortinoRatio([-0.01, -0.02], 100);
    expect(result).not.toBeNull();
    expect(result!).toBeLessThan(0);
    expect(Number.isFinite(result)).toBe(true);
  });
});

describe("computeCagrPct", () => {
  it("computes geometric annualized growth", () => {
    // Doubling over exactly one year -> +100%.
    expect(computeCagrPct(10_000, 20_000, MS_PER_YEAR)).toBeCloseTo(100, 6);
    // +21% over two years -> +10% per year.
    expect(computeCagrPct(10_000, 12_100, MS_PER_YEAR * 2)).toBeCloseTo(10, 6);
  });

  it("returns null for non-positive span or equity", () => {
    expect(computeCagrPct(10_000, 11_000, 0)).toBeNull();
    expect(computeCagrPct(10_000, 11_000, -1)).toBeNull();
    expect(computeCagrPct(10_000, 0, MS_PER_YEAR)).toBeNull();
    expect(computeCagrPct(10_000, -500, MS_PER_YEAR)).toBeNull();
    expect(computeCagrPct(0, 11_000, MS_PER_YEAR)).toBeNull();
  });

  it("is negative for losing periods", () => {
    const cagr = computeCagrPct(10_000, 5_000, MS_PER_YEAR);
    expect(cagr).toBeCloseTo(-50, 6);
  });
});

describe("computeCalmarRatio", () => {
  it("divides CAGR by max drawdown percent", () => {
    expect(computeCalmarRatio(30, 15)).toBeCloseTo(2, 8);
    expect(computeCalmarRatio(-20, 10)).toBeCloseTo(-2, 8);
  });

  it("returns null when cagr is null or non-finite", () => {
    expect(computeCalmarRatio(null, 10)).toBeNull();
    expect(computeCalmarRatio(Number.NaN, 10)).toBeNull();
  });

  it("returns positive infinity for growth with zero drawdown", () => {
    expect(computeCalmarRatio(25, 0)).toBe(Number.POSITIVE_INFINITY);
  });

  it("returns null for zero growth and zero drawdown", () => {
    expect(computeCalmarRatio(0, 0)).toBeNull();
  });
});

describe("computeLongestDrawdownDuration", () => {
  it("measures the longest underwater episode in bars and ms", () => {
    // Peak at index 1 (equity 120), underwater at 2,3,4, recovered at 5.
    // Later a shallow but longer episode from 6 to 9.
    const equities = [100, 120, 110, 105, 110, 125, 120, 115, 118, 124, 130];
    const curve = equities.map((equity, index) => curvePoint(index, equity));
    const result = computeLongestDrawdownDuration(curve, 100);
    // Episode one: bars 2,3,4 underwater (3 bars). Episode two: bars 6,7,8,9 (4 bars).
    expect(result.bars).toBe(4);
    expect(result.ms).toBe(4 * 60_000);
  });

  it("extends to end of data when equity never recovers", () => {
    const curve = [100, 90, 85, 80].map((equity, index) => curvePoint(index, equity));
    const result = computeLongestDrawdownDuration(curve, 100);
    expect(result.bars).toBe(3);
    expect(result.ms).toBe(3 * 60_000);
  });

  it("returns zero when equity never drops below peak", () => {
    const curve = [100, 110, 120, 130].map((equity, index) => curvePoint(index, equity));
    expect(computeLongestDrawdownDuration(curve, 100)).toEqual({ bars: 0, ms: 0 });
  });

  it("uses initial cash as the starting peak reference", () => {
    // Equity starts above initial cash, dips below its own peak but stays
    // above initial cash: still a drawdown relative to the running peak.
    const curve = [150, 140, 150].map((equity, index) => curvePoint(index, equity));
    const result = computeLongestDrawdownDuration(curve, 100);
    expect(result.bars).toBe(1);
  });
});

describe("computeConsecutiveStats", () => {
  it("tracks longest win and loss runs", () => {
    const trades = [10, 20, -5, -3, -1, 7, 8, 9, -2].map((pnl) => trade(pnl));
    expect(computeConsecutiveStats(trades)).toEqual({ maxWins: 3, maxLosses: 3 });
  });

  it("resets both runs on breakeven trades", () => {
    const trades = [10, 10, 0, 5, -1, 0, -2, -3].map((pnl) => trade(pnl));
    expect(computeConsecutiveStats(trades)).toEqual({ maxWins: 2, maxLosses: 2 });
  });

  it("returns zeros for empty input", () => {
    expect(computeConsecutiveStats([])).toEqual({ maxWins: 0, maxLosses: 0 });
  });
});

describe("computeSideMetrics", () => {
  it("aggregates wins, losses, and profit factor", () => {
    const trades = [100, -40, -20, 50].map((pnl) => trade(pnl));
    const metrics = computeSideMetrics(trades);
    expect(metrics.trades).toBe(4);
    expect(metrics.winningTrades).toBe(2);
    expect(metrics.losingTrades).toBe(2);
    expect(metrics.winRate).toBe(50);
    expect(metrics.netPnl).toBe(90);
    expect(metrics.grossProfit).toBe(150);
    expect(metrics.grossLoss).toBe(60);
    expect(metrics.profitFactor).toBeCloseTo(2.5, 8);
  });

  it("returns zeroed metrics for no trades", () => {
    const metrics = computeSideMetrics([]);
    expect(metrics).toMatchObject({
      trades: 0,
      winRate: 0,
      netPnl: 0,
      profitFactor: 0,
    });
  });

  it("returns infinite profit factor for only winners and zero for only losers", () => {
    expect(computeSideMetrics([trade(5), trade(10)]).profitFactor).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(computeSideMetrics([trade(-5)]).profitFactor).toBe(0);
  });
});

describe("computeTimeInMarketPct", () => {
  it("weights exposure by time rather than bar count", () => {
    // 4 bars, irregular spacing: 0 -> 1min -> 2min -> 12min.
    // Position open at indexes 0 and 2; flat at 1.
    const curve = [
      curvePoint(0, 100, { timestamp: 0, positionQuantity: 5 }),
      curvePoint(1, 100, { timestamp: 60_000, positionQuantity: 0 }),
      curvePoint(2, 100, { timestamp: 120_000, positionQuantity: -3 }),
      curvePoint(3, 100, { timestamp: 720_000 }),
    ];
    // Exposed intervals: [0,1min) long + [2min,12min) short = 1 + 10 = 11 of 12 minutes.
    expect(computeTimeInMarketPct(curve)).toBeCloseTo((11 / 12) * 100, 8);
  });

  it("returns zero for short or zero-span curves", () => {
    expect(computeTimeInMarketPct([])).toBe(0);
    expect(computeTimeInMarketPct([curvePoint(0, 100)])).toBe(0);
    const zeroSpan = [
      curvePoint(0, 100, { timestamp: 5000, positionQuantity: 1 }),
      curvePoint(1, 100, { timestamp: 5000 }),
    ];
    expect(computeTimeInMarketPct(zeroSpan)).toBe(0);
  });
});

describe("computeMonthlyReturns", () => {
  const jan = Date.UTC(2024, 0, 15, 12);
  const janEnd = Date.UTC(2024, 0, 31, 23);
  const feb = Date.UTC(2024, 1, 10, 12);

  it("groups curve points into UTC months measured from prior equity", () => {
    const curve = [
      curvePoint(0, 10_000, { timestamp: jan }),
      curvePoint(1, 11_000, { timestamp: janEnd }),
      curvePoint(2, 9_900, { timestamp: feb }),
    ];
    const entries = computeMonthlyReturns(curve, 10_000);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ year: 2024, month: 1, endEquity: 11_000 });
    expect(entries[0].returnPct).toBeCloseTo(10, 8);
    expect(entries[1]).toMatchObject({ year: 2024, month: 2, endEquity: 9_900 });
    expect(entries[1].returnPct).toBeCloseTo(-10, 8);
  });

  it("uses UTC so month boundaries are timezone independent", () => {
    // 2024-02-01T00:30Z is still January in US timezones but February in UTC.
    const boundary = Date.UTC(2024, 1, 1, 0, 30);
    const curve = [
      curvePoint(0, 10_000, { timestamp: Date.UTC(2024, 0, 20) }),
      curvePoint(1, 10_500, { timestamp: boundary }),
    ];
    const entries = computeMonthlyReturns(curve, 10_000);
    expect(entries.map((entry) => entry.month)).toEqual([1, 2]);
  });

  it("returns empty for degenerate curves and null pct for non-positive start equity", () => {
    expect(computeMonthlyReturns([], 10_000)).toEqual([]);
    expect(computeMonthlyReturns([curvePoint(0, 1)], 10_000)).toEqual([]);
    const curve = [
      curvePoint(0, -50, { timestamp: jan }),
      curvePoint(1, -40, { timestamp: janEnd }),
      curvePoint(2, -30, { timestamp: feb }),
    ];
    const entries = computeMonthlyReturns(curve, -50);
    expect(entries[0].returnPct).toBeNull();
  });
});

describe("computeBuyHoldReturnPct", () => {
  it("computes close-to-close passive return", () => {
    expect(computeBuyHoldReturnPct(100, 110)).toBeCloseTo(10, 8);
    expect(computeBuyHoldReturnPct(100, 90)).toBeCloseTo(-10, 8);
    expect(computeBuyHoldReturnPct(0, 100)).toBe(0);
  });
});
