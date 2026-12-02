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
  readonly finalPosition: BacktestPositionSnapshot | null;
}
