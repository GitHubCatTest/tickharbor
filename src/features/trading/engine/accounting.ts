import type {
  PaperAccountSummary,
  PaperPosition,
  PaperPositionView,
  PaperTradingState,
} from "./types";
import { normalizeAmount } from "./validation";

export function calculateUnrealizedPnl(
  position: PaperPosition,
  markPrice: number,
): number {
  const difference =
    position.side === "long"
      ? markPrice - position.averageEntryPrice
      : position.averageEntryPrice - markPrice;
  return normalizeAmount(difference * position.quantity);
}

export function createPositionView(
  position: PaperPosition,
  markPrice = position.averageEntryPrice,
): PaperPositionView {
  const notional = normalizeAmount(position.quantity * markPrice);
  const unrealizedPnl = calculateUnrealizedPnl(position, markPrice);
  const entryNotional = position.averageEntryPrice * position.quantity;
  return {
    position,
    markPrice,
    marketValue: notional,
    notional,
    unrealizedPnl,
    unrealizedPnlPct:
      entryNotional > 0 ? (unrealizedPnl / entryNotional) * 100 : 0,
  };
}

/**
 * Account valuation under the engine's cash/margin model:
 * - long exposure is valued at current market value because its purchase cost
 *   was fully debited from free cash;
 * - short exposure contributes its reserved margin plus unrealized PnL because
 *   short sale proceeds are not reused as free cash.
 */
export function calculatePaperAccountSummary(
  state: PaperTradingState,
  markPriceOverrides: Readonly<Record<string, number>> = {},
): PaperAccountSummary {
  let longMarketValue = 0;
  let reservedMargin = 0;
  let unrealizedPnl = 0;
  let shortEquityValue = 0;
  let grossExposure = 0;

  for (const position of state.positions) {
    const mark =
      markPriceOverrides[position.symbol] ??
      state.marketPrices[position.symbol] ??
      position.averageEntryPrice;
    const view = createPositionView(position, mark);
    grossExposure += view.notional;
    unrealizedPnl += view.unrealizedPnl;
    if (position.side === "long") {
      longMarketValue += view.marketValue;
    } else {
      reservedMargin += position.marginReserved;
      shortEquityValue += position.marginReserved + view.unrealizedPnl;
    }
  }

  const equity = normalizeAmount(
    state.cashBalance + longMarketValue + shortEquityValue,
  );
  const totalProfitLoss = normalizeAmount(equity - state.initialCashBalance);

  return {
    initialCashBalance: state.initialCashBalance,
    cashBalance: normalizeAmount(state.cashBalance),
    equity,
    totalProfitLoss,
    totalReturnPct:
      state.initialCashBalance > 0
        ? (totalProfitLoss / state.initialCashBalance) * 100
        : 0,
    realizedPnl: normalizeAmount(state.realizedPnl),
    unrealizedPnl: normalizeAmount(unrealizedPnl),
    totalFees: normalizeAmount(state.totalFees),
    reservedMargin: normalizeAmount(reservedMargin),
    longMarketValue: normalizeAmount(longMarketValue),
    grossExposure: normalizeAmount(grossExposure),
    openPositionsCount: state.positions.length,
    openOrdersCount: state.orders.filter((order) => order.status === "open").length,
  };
}
