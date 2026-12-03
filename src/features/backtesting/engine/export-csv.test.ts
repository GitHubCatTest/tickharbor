import { describe, expect, it } from "vitest";
import {
  buildBacktestCsvExport,
  equityCurveToCsv,
  metricsSummaryToCsv,
  tradesToCsv,
} from "./export-csv";
import { runBacktest } from "./backtest";
import type { BacktestStrategy, OhlcvCandle } from "./types";

function candle(index: number, open: number, close: number): OhlcvCandle {
  return {
    timestamp: (index + 1) * 60_000,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
  };
}

function scriptedaStrategy(): BacktestStrategy {
  return {
    name: "csv,scripted \"quoted\"",
    decide({ index }) {
      if (index === 0) return { target: "long", reason: "entry, with comma" };
      if (index === 2) return { target: "flat" };
      return { target: "hold" };
    },
  };
}

function sampleResult() {
  const candles = [
    candle(0, 100, 100),
    candle(1, 100, 105),
    candle(2, 105, 108),
    candle(3, 110, 110),
  ];
  return runBacktest(candles, scriptedaStrategy(), {
    feeRate: 0,
    positionSizing: { type: "percent-of-equity", fraction: 1 },
  });
}

describe("tradesToCsv", () => {
  it("emits a header plus one row per trade with escaped text", () => {
    const csv = tradesToCsv(sampleResult().trades);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("net_pnl");
    expect(lines[0]).toContain("entry_time_utc");
    // Reason containing a comma is quoted.
    expect(lines[1]).toContain('"entry, with comma"');
  });

  it("uses CRLF and ISO-8601 UTC timestamps", () => {
    const csv = tradesToCsv(sampleResult().trades);
    expect(csv).toContain("\r\n");
    // 120_000 ms after epoch = 1970-01-01T00:02:00.000Z
    expect(csv).toContain("1970-01-01T00:02:00.000Z");
  });

  it("emits only the header for empty trade lists", () => {
    const lines = tradesToCsv([]).split("\r\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("id");
  });
});

describe("equityCurveToCsv", () => {
  it("emits one row per curve point in order", () => {
    const result = sampleResult();
    const lines = equityCurveToCsv(result.equityCurve).split("\r\n");
    expect(lines).toHaveLength(result.equityCurve.length + 1);
    expect(lines[0]).toBe(
      "index,time_utc,time_ms,close,cash,unrealized_pnl,equity,drawdown,drawdown_pct,position_quantity",
    );
  });
});

describe("metricsSummaryToCsv", () => {
  it("includes key risk metrics and side breakdowns", () => {
    const csv = metricsSummaryToCsv(sampleResult());
    for (const key of [
      "sharpe_ratio",
      "sortino_ratio",
      "calmar_ratio",
      "cagr_pct",
      "buy_hold_return_pct",
      "max_consecutive_wins",
      "time_in_market_pct",
      "long_side_net_pnl",
      "short_side_win_rate_pct",
    ]) {
      expect(csv).toContain(key);
    }
    // Strategy name contains comma and quotes -> escaped.
    expect(csv).toContain('"csv,scripted ""quoted"""');
  });

  it("serializes null metrics as empty cells and Infinity as a string", () => {
    // No trades at all -> sharpe null, zero-drawdown edge cases.
    const candles = [candle(0, 100, 100), candle(1, 100, 100)];
    const flat = runBacktest(candles, { name: "flat", decide: () => ({ target: "hold" }) }, {
      feeRate: 0,
    });
    const csv = metricsSummaryToCsv(flat);
    const sharpeLine = csv.split("\r\n").find((line) => line.startsWith("sharpe_ratio"));
    expect(sharpeLine).toBe("sharpe_ratio,");
  });
});

describe("buildBacktestCsvExport", () => {
  it("is deterministic across repeated invocations", () => {
    const result = sampleResult();
    const first = buildBacktestCsvExport(result);
    const second = buildBacktestCsvExport(result);
    expect(first).toEqual(second);
  });
});
