import type { BacktestResult, BacktestTrade, EquityCurvePoint } from "./types";

/**
 * CSV export helpers for backtest reports. Output is fully deterministic:
 * rows follow input order, numbers use locale-independent JavaScript
 * stringification, timestamps are Unix milliseconds plus an ISO-8601 UTC
 * column for readability, and nullish/non-finite values serialize to empty
 * cells except infinities which use the strings `Infinity`/`-Infinity`.
 */

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvNumber(value: number | null | undefined): string {
  if (value == null) return "";
  if (Number.isNaN(value)) return "";
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
  return String(value);
}

function csvCell(value: string | number | null | undefined): string {
  if (typeof value === "string") return csvEscape(value);
  return csvNumber(value);
}

function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function isoUtc(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return "";
  return new Date(timestamp).toISOString();
}

/** Serialize the closed trade list with a stable header row. */
export function tradesToCsv(trades: readonly BacktestTrade[]): string {
  const header = [
    "id",
    "side",
    "quantity",
    "entry_index",
    "exit_index",
    "entry_time_utc",
    "exit_time_utc",
    "entry_time_ms",
    "exit_time_ms",
    "entry_price",
    "exit_price",
    "entry_fee",
    "exit_fee",
    "gross_pnl",
    "net_pnl",
    "return_pct",
    "bars_held",
    "entry_reason",
    "exit_reason",
  ] as const;
  const rows = trades.map((trade) => [
    trade.id,
    trade.side,
    trade.quantity,
    trade.entryIndex,
    trade.exitIndex,
    isoUtc(trade.entryTime),
    isoUtc(trade.exitTime),
    trade.entryTime,
    trade.exitTime,
    trade.entryPrice,
    trade.exitPrice,
    trade.entryFee,
    trade.exitFee,
    trade.grossPnl,
    trade.netPnl,
    trade.returnPct,
    trade.barsHeld,
    trade.entryReason ?? "",
    trade.exitReason ?? "",
  ]);
  return toCsv([header, ...rows]);
}

/** Serialize the equity curve with a stable header row. */
export function equityCurveToCsv(points: readonly EquityCurvePoint[]): string {
  const header = [
    "index",
    "time_utc",
    "time_ms",
    "close",
    "cash",
    "unrealized_pnl",
    "equity",
    "drawdown",
    "drawdown_pct",
    "position_quantity",
  ] as const;
  const rows = points.map((point) => [
    point.index,
    isoUtc(point.timestamp),
    point.timestamp,
    point.close,
    point.cash,
    point.unrealizedPnl,
    point.equity,
    point.drawdown,
    point.drawdownPct,
    point.positionQuantity,
  ]);
  return toCsv([header, ...rows]);
}

/** Serialize headline metrics as a two-column key/value sheet. */
export function metricsSummaryToCsv(result: BacktestResult): string {
  const { metrics } = result;
  const entries: Array<readonly [string, string | number | null]> = [
    ["strategy", result.strategyName],
    ["started_at_utc", isoUtc(result.startedAt)],
    ["ended_at_utc", isoUtc(result.endedAt)],
    ["initial_cash", metrics.initialCash],
    ["final_equity", metrics.finalEquity],
    ["net_profit", metrics.netProfit],
    ["total_return_pct", metrics.totalReturnPct],
    ["buy_hold_return_pct", metrics.buyHoldReturnPct],
    ["realized_pnl", metrics.realizedPnl],
    ["total_fees", metrics.totalFees],
    ["total_trades", metrics.totalTrades],
    ["long_trades", metrics.longTrades],
    ["short_trades", metrics.shortTrades],
    ["winning_trades", metrics.winningTrades],
    ["losing_trades", metrics.losingTrades],
    ["win_rate_pct", metrics.winRate],
    ["gross_profit", metrics.grossProfit],
    ["gross_loss", metrics.grossLoss],
    ["profit_factor", metrics.profitFactor],
    ["expectancy", metrics.expectancy],
    ["average_win", metrics.averageWin],
    ["average_loss", metrics.averageLoss],
    ["average_trade_return_pct", metrics.averageTradeReturnPct],
    ["largest_win", metrics.largestWin],
    ["largest_loss", metrics.largestLoss],
    ["average_bars_held", metrics.averageBarsHeld],
    ["max_consecutive_wins", metrics.maxConsecutiveWins],
    ["max_consecutive_losses", metrics.maxConsecutiveLosses],
    ["max_drawdown", metrics.maxDrawdown],
    ["max_drawdown_pct", metrics.maxDrawdownPct],
    ["longest_drawdown_bars", metrics.longestDrawdownBars],
    ["longest_drawdown_ms", metrics.longestDrawdownMs],
    ["exposure_fraction", metrics.exposure],
    ["time_in_market_pct", metrics.timeInMarketPct],
    ["sharpe_ratio", metrics.sharpeRatio],
    ["sortino_ratio", metrics.sortinoRatio],
    ["cagr_pct", metrics.cagrPct],
    ["calmar_ratio", metrics.calmarRatio],
    ["long_side_trades", metrics.long.trades],
    ["long_side_net_pnl", metrics.long.netPnl],
    ["long_side_win_rate_pct", metrics.long.winRate],
    ["long_side_profit_factor", metrics.long.profitFactor],
    ["short_side_trades", metrics.short.trades],
    ["short_side_net_pnl", metrics.short.netPnl],
    ["short_side_win_rate_pct", metrics.short.winRate],
    ["short_side_profit_factor", metrics.short.profitFactor],
  ];
  return toCsv([["metric", "value"], ...entries]);
}

export interface BacktestCsvExport {
  readonly tradesCsv: string;
  readonly equityCurveCsv: string;
  readonly summaryCsv: string;
}

/** Build all three CSV documents for a completed backtest. */
export function buildBacktestCsvExport(result: BacktestResult): BacktestCsvExport {
  return {
    tradesCsv: tradesToCsv(result.trades),
    equityCurveCsv: equityCurveToCsv(result.equityCurve),
    summaryCsv: metricsSummaryToCsv(result),
  };
}
