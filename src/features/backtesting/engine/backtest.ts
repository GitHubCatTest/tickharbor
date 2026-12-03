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
import type {
  BacktestConfig,
  BacktestMetrics,
  BacktestOptions,
  BacktestPositionSide,
  BacktestPositionSnapshot,
  BacktestResult,
  BacktestStrategy,
  BacktestStrategyDecision,
  BacktestTrade,
  EquityCurvePoint,
  OhlcvCandle,
} from "./types";

const EPSILON = 1e-10;

interface InternalPosition extends BacktestPositionSnapshot {
  entryFee: number;
  entryReason?: string;
}

interface CurvePointWithoutDrawdown extends Omit<EquityCurvePoint, "drawdown" | "drawdownPct"> {}

export class BacktestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BacktestValidationError";
  }
}

export const DEFAULT_BACKTEST_CONFIG: BacktestConfig = {
  initialCash: 10_000,
  feeRate: 0.0005,
  slippageRate: 0,
  positionSizing: { type: "percent-of-equity", fraction: 0.95 },
  allowShort: true,
  closeOnEnd: true,
};

function round(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 1e10) / 1e10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function resolveConfig(options: BacktestOptions = {}): BacktestConfig {
  return {
    ...DEFAULT_BACKTEST_CONFIG,
    ...Object.fromEntries(
      Object.entries(options).filter(([, value]) => value !== undefined),
    ),
    positionSizing:
      options.positionSizing ?? DEFAULT_BACKTEST_CONFIG.positionSizing,
  } as BacktestConfig;
}

function validateConfig(config: BacktestConfig): void {
  if (!Number.isFinite(config.initialCash) || config.initialCash <= 0) {
    throw new BacktestValidationError("Initial cash must be a positive finite number.");
  }
  if (!Number.isFinite(config.feeRate) || config.feeRate < 0 || config.feeRate > 0.25) {
    throw new BacktestValidationError("Fee rate must be between 0 and 0.25.");
  }
  if (
    !Number.isFinite(config.slippageRate) ||
    config.slippageRate < 0 ||
    config.slippageRate >= 1
  ) {
    throw new BacktestValidationError("Slippage rate must be at least 0 and less than 1.");
  }
  if (config.positionSizing.type === "fixed-quantity") {
    if (
      !Number.isFinite(config.positionSizing.quantity) ||
      config.positionSizing.quantity <= 0
    ) {
      throw new BacktestValidationError("Fixed position quantity must be positive.");
    }
  } else if (
    !Number.isFinite(config.positionSizing.fraction) ||
    config.positionSizing.fraction <= 0
  ) {
    throw new BacktestValidationError("Position size fraction must be positive.");
  }
}

function validateCandles(candles: readonly OhlcvCandle[]): void {
  if (candles.length < 2) {
    throw new BacktestValidationError("At least two candles are required because signals execute at the next candle open.");
  }
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    if (
      !Number.isFinite(candle.timestamp) ||
      !Number.isFinite(candle.open) ||
      !Number.isFinite(candle.high) ||
      !Number.isFinite(candle.low) ||
      !Number.isFinite(candle.close) ||
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0
    ) {
      throw new BacktestValidationError(`Candle at index ${index} must contain positive finite OHLC values and a finite timestamp.`);
    }
    if (
      candle.high + EPSILON < Math.max(candle.open, candle.close) ||
      candle.low - EPSILON > Math.min(candle.open, candle.close) ||
      candle.high + EPSILON < candle.low
    ) {
      throw new BacktestValidationError(`Candle at index ${index} has inconsistent high/low/open/close values.`);
    }
    if (index > 0 && candle.timestamp <= candles[index - 1].timestamp) {
      throw new BacktestValidationError("Candles must be sorted by strictly increasing timestamp.");
    }
    if (candle.volume != null && (!Number.isFinite(candle.volume) || candle.volume < 0)) {
      throw new BacktestValidationError(`Candle at index ${index} has invalid volume.`);
    }
  }
}

function executionPrice(price: number, isBuy: boolean, slippageRate: number): number {
  return round(isBuy ? price * (1 + slippageRate) : price * (1 - slippageRate));
}

function unrealizedPnl(position: InternalPosition, price: number): number {
  const difference =
    position.side === "long"
      ? price - position.entryPrice
      : position.entryPrice - price;
  return round(difference * position.quantity);
}

function signedPositionQuantity(position: InternalPosition | null): number {
  if (!position) return 0;
  return position.side === "long" ? position.quantity : -position.quantity;
}

function validateDecision(decision: BacktestStrategyDecision): void {
  if (
    decision.target !== "hold" &&
    decision.target !== "flat" &&
    decision.target !== "long" &&
    decision.target !== "short"
  ) {
    throw new BacktestValidationError(`Unknown strategy target: ${String(decision.target)}`);
  }
  if (
    decision.sizeFraction != null &&
    (!Number.isFinite(decision.sizeFraction) || decision.sizeFraction <= 0)
  ) {
    throw new BacktestValidationError("Strategy decision sizeFraction must be positive when provided.");
  }
}

/**
 * Run a single-symbol candle backtest.
 *
 * Signals are evaluated on a candle close and executed at the next candle's
 * open. This explicit one-bar delay prevents the example strategies from using
 * same-bar close information to fill at a price that was already known.
 *
 * Account math is cash-settled contract accounting: position notional controls
 * exposure size, while cash changes only by fees and realized PnL. Equity is
 * cash plus open unrealized PnL. This keeps long and short results symmetric;
 * it is not a spot inventory ledger.
 */
export function runBacktest(
  candlesInput: readonly OhlcvCandle[],
  strategy: BacktestStrategy,
  options: BacktestOptions = {},
): BacktestResult {
  const candles = [...candlesInput].map((candle) => ({ ...candle }));
  validateCandles(candles);
  if (!strategy || typeof strategy.decide !== "function" || !strategy.name) {
    throw new BacktestValidationError("A named strategy with a decide function is required.");
  }
  const config = resolveConfig(options);
  validateConfig(config);

  let cash = config.initialCash;
  let position: InternalPosition | null = null;
  let totalFees = 0;
  let realizedPnl = 0;
  let tradeSequence = 0;
  const trades: BacktestTrade[] = [];
  const rawCurve: CurvePointWithoutDrawdown[] = [];

  const positionSnapshot = (): BacktestPositionSnapshot | null =>
    position
      ? {
          side: position.side,
          quantity: position.quantity,
          entryPrice: position.entryPrice,
          entryTime: position.entryTime,
          entryIndex: position.entryIndex,
        }
      : null;

  const closePosition = (
    price: number,
    timestamp: number,
    index: number,
    reason: string,
  ): void => {
    if (!position) return;
    const exitIsBuy = position.side === "short";
    const exitPrice = executionPrice(price, exitIsBuy, config.slippageRate);
    const grossPnl = unrealizedPnl(position, exitPrice);
    const exitFee = round(position.quantity * exitPrice * config.feeRate);
    const netPnl = round(grossPnl - position.entryFee - exitFee);
    const entryNotional = position.entryPrice * position.quantity;

    cash = round(cash + grossPnl - exitFee);
    totalFees = round(totalFees + exitFee);
    realizedPnl = round(realizedPnl + netPnl);
    tradeSequence += 1;
    trades.push({
      id: `trade-${tradeSequence}`,
      side: position.side,
      quantity: position.quantity,
      entryIndex: position.entryIndex,
      exitIndex: index,
      entryTime: position.entryTime,
      exitTime: timestamp,
      entryPrice: position.entryPrice,
      exitPrice,
      entryFee: position.entryFee,
      exitFee,
      grossPnl,
      netPnl,
      returnPct: entryNotional > 0 ? (netPnl / entryNotional) * 100 : 0,
      barsHeld: index - position.entryIndex,
      entryReason: position.entryReason,
      exitReason: reason,
    });
    position = null;
  };

  const openPosition = (
    side: BacktestPositionSide,
    price: number,
    timestamp: number,
    index: number,
    decision: BacktestStrategyDecision,
  ): void => {
    const entryIsBuy = side === "long";
    const entryPrice = executionPrice(price, entryIsBuy, config.slippageRate);
    const fraction = decision.sizeFraction ?? (
      config.positionSizing.type === "percent-of-equity"
        ? config.positionSizing.fraction
        : 1
    );
    const quantity =
      config.positionSizing.type === "fixed-quantity"
        ? config.positionSizing.quantity
        : (cash * fraction) / entryPrice;

    if (!Number.isFinite(quantity) || quantity <= EPSILON || cash <= 0) return;
    const entryFee = round(quantity * entryPrice * config.feeRate);
    cash = round(cash - entryFee);
    totalFees = round(totalFees + entryFee);
    position = {
      side,
      quantity,
      entryPrice,
      entryTime: timestamp,
      entryIndex: index,
      entryFee,
      entryReason: decision.reason,
    };
  };

  const executeDecision = (
    decision: BacktestStrategyDecision,
    candle: OhlcvCandle,
    index: number,
  ): void => {
    if (decision.target === "hold") return;
    if (decision.target === "flat") {
      if (position) {
        closePosition(candle.open, candle.timestamp, index, decision.reason ?? "strategy-exit");
      }
      return;
    }
    if (decision.target === "short" && !config.allowShort) {
      if (position) {
        closePosition(
          candle.open,
          candle.timestamp,
          index,
          decision.reason ?? "shorting-disabled",
        );
      }
      return;
    }
    if (position?.side === decision.target) return;

    if (position) {
      closePosition(
        candle.open,
        candle.timestamp,
        index,
        decision.reason ?? `reverse-to-${decision.target}`,
      );
    }
    openPosition(decision.target, candle.open, candle.timestamp, index, decision);
  };

  let pendingDecision: BacktestStrategyDecision | null = null;

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];

    if (pendingDecision) {
      executeDecision(pendingDecision, candle, index);
      pendingDecision = null;
    }

    const openPnl = position ? unrealizedPnl(position, candle.close) : 0;
    const equity = round(cash + openPnl);
    rawCurve.push({
      timestamp: candle.timestamp,
      index,
      close: candle.close,
      cash: round(cash),
      unrealizedPnl: openPnl,
      equity,
      positionQuantity: signedPositionQuantity(position),
    });

    if (index === candles.length - 1) break;
    if (strategy.warmup != null && index < strategy.warmup) continue;

    const decision = strategy.decide({
      index,
      candle,
      candles,
      position: positionSnapshot(),
      cash: round(cash),
      equity,
    });
    validateDecision(decision);
    if (decision.target !== "hold") pendingDecision = decision;
  }

  if (position && config.closeOnEnd) {
    const last = candles[candles.length - 1];
    closePosition(last.close, last.timestamp, candles.length - 1, "end-of-data");
    const finalPoint = rawCurve[rawCurve.length - 1];
    rawCurve[rawCurve.length - 1] = {
      ...finalPoint,
      cash: round(cash),
      unrealizedPnl: 0,
      equity: round(cash),
      positionQuantity: 0,
    };
  }

  let peak = config.initialCash;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let exposedBars = 0;
  const equityCurve: EquityCurvePoint[] = rawCurve.map((point) => {
    peak = Math.max(peak, point.equity);
    const drawdown = round(Math.max(0, peak - point.equity));
    const drawdownPct = peak > 0 ? (drawdown / peak) * 100 : 0;
    maxDrawdown = Math.max(maxDrawdown, drawdown);
    maxDrawdownPct = Math.max(maxDrawdownPct, drawdownPct);
    if (point.positionQuantity !== 0) exposedBars += 1;
    return { ...point, drawdown, drawdownPct };
  });

  const finalEquity = round(equityCurve[equityCurve.length - 1]?.equity ?? cash);
  const winning = trades.filter((trade) => trade.netPnl > 0);
  const losing = trades.filter((trade) => trade.netPnl < 0);
  const grossProfit = round(winning.reduce((sum, trade) => sum + trade.netPnl, 0));
  const grossLoss = round(Math.abs(losing.reduce((sum, trade) => sum + trade.netPnl, 0)));
  const totalTrades = trades.length;

  const timestamps = candles.map((candle) => candle.timestamp);
  const spacingMs = inferBarSpacingMs(timestamps);
  const periodsPerYear = spacingMs != null && spacingMs > 0 ? MS_PER_YEAR / spacingMs : 0;
  const returns = computeEquityReturns(equityCurve);
  const spanMs = timestamps[timestamps.length - 1] - timestamps[0];
  const cagrPct = computeCagrPct(config.initialCash, finalEquity, spanMs);
  const consecutive = computeConsecutiveStats(trades);
  const drawdownDuration = computeLongestDrawdownDuration(equityCurve, config.initialCash);
  const winPnls = winning.map((trade) => trade.netPnl);
  const lossPnls = losing.map((trade) => trade.netPnl);

  const metrics: BacktestMetrics = {
    initialCash: config.initialCash,
    finalEquity,
    netProfit: round(finalEquity - config.initialCash),
    totalReturnPct: ((finalEquity - config.initialCash) / config.initialCash) * 100,
    realizedPnl,
    totalFees,
    totalTrades,
    longTrades: trades.filter((trade) => trade.side === "long").length,
    shortTrades: trades.filter((trade) => trade.side === "short").length,
    winningTrades: winning.length,
    losingTrades: losing.length,
    winRate: totalTrades > 0 ? (winning.length / totalTrades) * 100 : 0,
    grossProfit,
    grossLoss,
    profitFactor:
      grossLoss > EPSILON
        ? grossProfit / grossLoss
        : grossProfit > EPSILON
          ? Number.POSITIVE_INFINITY
          : 0,
    averageWin: winning.length > 0 ? grossProfit / winning.length : 0,
    averageLoss: losing.length > 0 ? grossLoss / losing.length : 0,
    expectancy: totalTrades > 0 ? realizedPnl / totalTrades : 0,
    maxDrawdown,
    maxDrawdownPct,
    exposure: candles.length > 0 ? exposedBars / candles.length : 0,
    timeInMarketPct: computeTimeInMarketPct(equityCurve),
    sharpeRatio: computeSharpeRatio(returns, periodsPerYear),
    sortinoRatio: computeSortinoRatio(returns, periodsPerYear),
    cagrPct,
    calmarRatio: computeCalmarRatio(cagrPct, maxDrawdownPct),
    buyHoldReturnPct: computeBuyHoldReturnPct(candles[0].close, candles[candles.length - 1].close),
    averageTradeReturnPct:
      totalTrades > 0
        ? round(trades.reduce((sum, trade) => sum + trade.returnPct, 0) / totalTrades)
        : 0,
    largestWin: winPnls.length > 0 ? Math.max(...winPnls) : null,
    largestLoss: lossPnls.length > 0 ? Math.min(...lossPnls) : null,
    averageBarsHeld:
      totalTrades > 0
        ? round(trades.reduce((sum, trade) => sum + trade.barsHeld, 0) / totalTrades)
        : 0,
    maxConsecutiveWins: consecutive.maxWins,
    maxConsecutiveLosses: consecutive.maxLosses,
    longestDrawdownBars: drawdownDuration.bars,
    longestDrawdownMs: drawdownDuration.ms,
    long: computeSideMetrics(trades.filter((trade) => trade.side === "long")),
    short: computeSideMetrics(trades.filter((trade) => trade.side === "short")),
  };

  return {
    strategyName: strategy.name,
    startedAt: candles[0].timestamp,
    endedAt: candles[candles.length - 1].timestamp,
    initialCash: config.initialCash,
    finalEquity,
    trades,
    equityCurve,
    metrics,
    monthlyReturns: computeMonthlyReturns(equityCurve, config.initialCash),
    finalPosition: positionSnapshot(),
  };
}
