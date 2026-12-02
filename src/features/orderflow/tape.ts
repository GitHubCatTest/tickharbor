import type { TapeModel, TradePrint } from "./types";

export const MAX_TAPE_ROWS = 60;
export const MAX_TAPE_IDS = 500;

export function emptyTapeModel(): TapeModel {
  return {
    trades: [],
    recentIds: [],
    cvd: 0,
    buyVolume: 0,
    sellVolume: 0,
    lastPrice: null,
  };
}

function validTrade(trade: TradePrint): boolean {
  return (
    trade.id.length > 0 &&
    Number.isFinite(trade.price) &&
    Number.isFinite(trade.size) &&
    Number.isFinite(trade.timestamp) &&
    trade.price > 0 &&
    trade.size > 0
  );
}

/**
 * Fold a batch of venue prints into the session tape. Venue batches usually
 * arrive oldest-first; cumulative signed volume is therefore folded in
 * chronological order while the visible tape remains newest-first.
 */
export function reduceTradeBatch(
  previous: TapeModel,
  batch: readonly TradePrint[],
  maxRows = MAX_TAPE_ROWS,
): TapeModel {
  const valid = batch.filter(validTrade);
  if (valid.length === 0) return previous;

  const seen = new Set(previous.recentIds);
  const chronological = [...valid].sort((a, b) => a.timestamp - b.timestamp);
  const fresh: TradePrint[] = [];
  let cvd = previous.cvd;
  let buyVolume = previous.buyVolume;
  let sellVolume = previous.sellVolume;

  for (const trade of chronological) {
    if (seen.has(trade.id)) continue;
    seen.add(trade.id);
    fresh.push(trade);
    if (trade.side === "buy") {
      cvd += trade.size;
      buyVolume += trade.size;
    } else {
      cvd -= trade.size;
      sellVolume += trade.size;
    }
  }

  if (fresh.length === 0) return previous;
  const newestFirst = [...fresh].reverse();
  const recentIds = [...previous.recentIds, ...fresh.map((trade) => trade.id)].slice(-MAX_TAPE_IDS);
  return {
    trades: [...newestFirst, ...previous.trades].slice(0, maxRows),
    recentIds,
    cvd,
    buyVolume,
    sellVolume,
    lastPrice: fresh[fresh.length - 1].price,
  };
}
