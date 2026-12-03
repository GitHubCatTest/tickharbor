export {
  DEFAULT_BACKTEST_CONFIG,
  BacktestValidationError,
  runBacktest,
} from "./backtest";
export { crossover, ema, rsi, sma } from "./indicators";
export {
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
export {
  buildBacktestCsvExport,
  equityCurveToCsv,
  metricsSummaryToCsv,
  tradesToCsv,
} from "./export-csv";
export type {
  BacktestConfig,
  BacktestMetrics,
  BacktestOptions,
  BacktestPositionSide,
  BacktestPositionSizing,
  BacktestPositionSnapshot,
  BacktestResult,
  BacktestSideMetrics,
  BacktestStrategy,
  BacktestStrategyContext,
  BacktestStrategyDecision,
  BacktestStrategyTarget,
  BacktestTrade,
  EquityCurvePoint,
  MonthlyReturnEntry,
  OhlcvCandle,
} from "./types";
export {
  BACKTEST_SWEEP_METRICS,
  compareBacktestSweepResults,
  createParameterSweepCombinations,
  rerankBacktestSweepSummary,
  runBacktestParameterSweep,
  scoreBacktestSweepRun,
} from "./optimize";
export type {
  BacktestParameterCombination,
  BacktestSweepMetric,
  BacktestSweepParameter,
  BacktestSweepProgress,
  BacktestSweepRun,
  BacktestSweepSummary,
  RunBacktestParameterSweepOptions,
} from "./optimize";
