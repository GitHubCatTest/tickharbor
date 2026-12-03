export interface OhlcvCandle {
  readonly timestamp: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
}

export type BacktestPositionSide = "long" | "short";
export type BacktestStrategyTarget = "hold" | "flat" | "long" | "short";

export interface BacktestPositionSnapshot {
  readonly side: BacktestPositionSide;
  readonly quantity: number;
  readonly entryPrice: number;
  readonly entryTime: number;
  readonly entryIndex: number;
}

export interface BacktestStrategyContext {
  readonly index: number;
  readonly candle: OhlcvCandle;
  /** Complete candle series. Strategies must only inspect indexes <= `index`. */
  readonly candles: readonly OhlcvCandle[];
  readonly position: BacktestPositionSnapshot | null;
  readonly cash: number;
  readonly equity: number;
}

export interface BacktestStrategyDecision {
  readonly target: BacktestStrategyTarget;
  /** Optional per-signal override for percent-of-equity sizing. */
  readonly sizeFraction?: number;
  readonly reason?: string;
}

export interface BacktestStrategy {
  readonly name: string;
  readonly warmup?: number;
  decide(context: BacktestStrategyContext): BacktestStrategyDecision;
}

export type BacktestPositionSizing =
  | {
      readonly type: "percent-of-equity";
      /** 1 = 100% of current equity as entry notional. */
      readonly fraction: number;
    }
  | {
      readonly type: "fixed-quantity";
      readonly quantity: number;
    };

export interface BacktestConfig {
  readonly initialCash: number;
  /** Decimal fraction of notional charged on both entry and exit (0.001 = 0.1%). */
  readonly feeRate: number;
  /** Decimal adverse price movement applied to market execution. */
  readonly slippageRate: number;
  readonly positionSizing: BacktestPositionSizing;
  readonly allowShort: boolean;
  /** Force-close any open position at the final candle close. */
  readonly closeOnEnd: boolean;
}

export interface BacktestOptions extends Partial<Omit<BacktestConfig, "positionSizing">> {
  readonly positionSizing?: BacktestPositionSizing;
}

export interface BacktestTrade {
  readonly id: string;
  readonly side: BacktestPositionSide;
  readonly quantity: number;
  readonly entryIndex: number;
  readonly exitIndex: number;
  readonly entryTime: number;
  readonly exitTime: number;
  readonly entryPrice: number;
  readonly exitPrice: number;
  readonly entryFee: number;
  readonly exitFee: number;
  readonly grossPnl: number;
  readonly netPnl: number;
  readonly returnPct: number;
  readonly barsHeld: number;
  readonly entryReason?: string;
  readonly exitReason?: string;
}

export interface EquityCurvePoint {
  readonly timestamp: number;
  readonly index: number;
  readonly close: number;
  readonly cash: number;
  readonly unrealizedPnl: number;
  readonly equity: number;
  readonly drawdown: number;
  readonly drawdownPct: number;
  /** Signed position quantity: positive long, negative short, zero flat. */
  readonly positionQuantity: number;
}

/** Per-side trade breakdown, mirroring the overall trade statistics. */
export interface BacktestSideMetrics {
  readonly trades: number;
  readonly winningTrades: number;
  readonly losingTrades: number;
  /** Percent of closed trades with positive net PnL, 0 when no trades. */
  readonly winRate: number;
  readonly netPnl: number;
  readonly grossProfit: number;
  readonly grossLoss: number;
  /**
   * Same convention as the overall profit factor: `Infinity` when only
   * winners exist, 0 when there is nothing to compare.
   */
  readonly profitFactor: number;
}

export interface BacktestMetrics {
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly netProfit: number;
  readonly totalReturnPct: number;
  readonly realizedPnl: number;
  readonly totalFees: number;
  readonly totalTrades: number;
  readonly longTrades: number;
  readonly shortTrades: number;
  readonly winningTrades: number;
  readonly losingTrades: number;
  readonly winRate: number;
  readonly grossProfit: number;
  readonly grossLoss: number;
  readonly profitFactor: number;
  readonly averageWin: number;
  readonly averageLoss: number;
  readonly expectancy: number;
  readonly maxDrawdown: number;
  readonly maxDrawdownPct: number;
  /** Fraction of bars with non-zero position exposure, 0..1. */
  readonly exposure: number;
  /**
   * Time-weighted fraction of the candle span spent with an open position,
   * 0..100. Unlike `exposure` (bar counting) this tolerates irregularly
   * spaced candles. Measured over inter-bar intervals only, so a position
   * opened on the final bar contributes nothing.
   */
  readonly timeInMarketPct: number;
  /**
   * Annualized Sharpe ratio of per-bar equity returns (risk-free rate 0),
   * using the median bar spacing for annualization. `null` when undefined
   * (fewer than two usable returns, or zero mean and zero variance).
   * Signed infinity when variance is zero but the mean is not.
   */
  readonly sharpeRatio: number | null;
  /**
   * Annualized Sortino ratio using downside deviation against a 0 target
   * return. Same null/infinity conventions as `sharpeRatio`.
   */
  readonly sortinoRatio: number | null;
  /**
   * Compound annual growth rate in percent derived from start/end equity
   * and the candle time span. `null` when the span is zero or final equity
   * is non-positive (geometric growth is undefined there).
   */
  readonly cagrPct: number | null;
  /**
   * CAGR divided by max drawdown percent. `null` when undefined (no
   * drawdown with non-positive growth, or missing CAGR); `Infinity` when
   * growth is positive with zero drawdown.
   */
  readonly calmarRatio: number | null;
  /** Passive buy-and-hold return over the same candles, close-to-close, percent. */
  readonly buyHoldReturnPct: number;
  /** Arithmetic mean of per-trade net return percent; 0 when no trades. */
  readonly averageTradeReturnPct: number;
  /** Largest single-trade net profit, or `null` when no trade won. */
  readonly largestWin: number | null;
  /** Largest single-trade net loss as a negative number, or `null` when no trade lost. */
  readonly largestLoss: number | null;
  /** Mean bars held per closed trade; 0 when no trades. */
  readonly averageBarsHeld: number;
  /** Longest run of consecutive winning trades; breakeven trades reset the run. */
  readonly maxConsecutiveWins: number;
  /** Longest run of consecutive losing trades; breakeven trades reset the run. */
  readonly maxConsecutiveLosses: number;
  /**
   * Longest underwater episode in bars: bars from equity dropping below its
   * running peak until a new peak is set (or the end of data). 0 when equity
   * never closed below peak.
   */
  readonly longestDrawdownBars: number;
  /** Same episode measured in milliseconds using candle timestamps. */
  readonly longestDrawdownMs: number;
  /** Closed-trade statistics for long trades only. */
  readonly long: BacktestSideMetrics;
  /** Closed-trade statistics for short trades only. */
  readonly short: BacktestSideMetrics;
}

/** UTC calendar-month return bucket derived from the equity curve. */
export interface MonthlyReturnEntry {
  /** UTC four-digit year. */
  readonly year: number;
  /** UTC month, 1-12. */
  readonly month: number;
  /** Equity at the last curve point of the month. */
  readonly endEquity: number;
  /**
   * Percent return across the month, measured from the previous month's
   * closing equity (or initial cash for the first month). `null` when the
   * starting equity was non-positive.
   */
  readonly returnPct: number | null;
}

export interface BacktestResult {
  readonly strategyName: string;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly trades: readonly BacktestTrade[];
  readonly equityCurve: readonly EquityCurvePoint[];
  readonly metrics: BacktestMetrics;
  /**
   * UTC calendar-month returns derived from the equity curve, in ascending
   * time order. Empty when the curve has fewer than two points.
   */
  readonly monthlyReturns: readonly MonthlyReturnEntry[];
  readonly finalPosition: BacktestPositionSnapshot | null;
}
