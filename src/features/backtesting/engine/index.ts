export {
  DEFAULT_BACKTEST_CONFIG,
  BacktestValidationError,
  runBacktest,
} from "./backtest";
export { crossover, ema, rsi, sma } from "./indicators";
export type {
  BacktestConfig,
  BacktestMetrics,
  BacktestOptions,
  BacktestPositionSide,
  BacktestPositionSizing,
  BacktestPositionSnapshot,
  BacktestResult,
  BacktestStrategy,
  BacktestStrategyContext,
  BacktestStrategyDecision,
  BacktestStrategyTarget,
  BacktestTrade,
  EquityCurvePoint,
  OhlcvCandle,
} from "./types";
