import type {
  DepthCurveModel,
  DepthLevel,
  DepthSnapshot,
  LadderModel,
  LadderRow,
  OrderBookImbalance,
  OrderBookSide,
} from "./types";

function validLevel(level: DepthLevel): boolean {
  const [price, size] = level;
  return (
    Number.isFinite(price) &&
    Number.isFinite(size) &&
    price > 0 &&
    size > 0
  );
}

/**
 * Merge duplicate price levels, drop malformed/empty levels, sort best-first,
 * and cap the visible depth. Exchange adapters already sort most books, but
 * normalizing here keeps the panel correct for partial and synthetic feeds.
 */
export function normalizeDepthLevels(
  levels: readonly DepthLevel[],
  side: OrderBookSide,
  limit = Number.POSITIVE_INFINITY,
): DepthLevel[] {
  const merged = new Map<number, number>();
  for (const level of levels) {
    if (!validLevel(level)) continue;
    const [price, size] = level;
    merged.set(price, (merged.get(price) ?? 0) + size);
  }

  return [...merged.entries()]
    .sort(([a], [b]) => (side === "bid" ? b - a : a - b))
    .slice(0, limit);
}

/** Cumulate sizes from the inside (best price) outward. */
export function cumulativeRows(levels: readonly DepthLevel[]): LadderRow[] {
  let total = 0;
  return levels.map(([price, size]) => {
    total += size;
    return { price, size, total };
  });
}

function volume(levels: readonly DepthLevel[]): number {
  return levels.reduce((sum, [, size]) => sum + size, 0);
}

function weightedPrice(levels: readonly DepthLevel[]): number | null {
  const totalSize = volume(levels);
  if (totalSize <= 0) return null;
  const notional = levels.reduce((sum, [price, size]) => sum + price * size, 0);
  return notional / totalSize;
}

function signedImbalance(bidVolume: number, askVolume: number): number {
  const total = bidVolume + askVolume;
  return total > 0 ? (bidVolume - askVolume) / total : 0;
}

/** Calculate live liquidity imbalance over the visible book and inside levels. */
export function computeImbalance(
  bids: readonly DepthLevel[],
  asks: readonly DepthLevel[],
  topLevels = 5,
): OrderBookImbalance | null {
  const bidVolume = volume(bids);
  const askVolume = volume(asks);
  if (bidVolume <= 0 && askVolume <= 0) return null;

  const topBids = bids.slice(0, topLevels);
  const topAsks = asks.slice(0, topLevels);
  const topBidVolume = volume(topBids);
  const topAskVolume = volume(topAsks);
  const total = bidVolume + askVolume;
  const totalImbalance = signedImbalance(bidVolume, askVolume);
  const topImbalance = signedImbalance(topBidVolume, topAskVolume);

  const bestBid = bids[0];
  const bestAsk = asks[0];
  let microprice: number | null = null;
  let micropriceDeltaBps: number | null = null;
  if (bestBid && bestAsk) {
    const [bidPrice, bidSize] = bestBid;
    const [askPrice, askSize] = bestAsk;
    const denominator = bidSize + askSize;
    if (denominator > 0) {
      microprice = (bidPrice * askSize + askPrice * bidSize) / denominator;
      const mid = (bidPrice + askPrice) / 2;
      micropriceDeltaBps = mid > 0 ? ((microprice - mid) / mid) * 10_000 : null;
    }
  }

  return {
    bidVolume,
    askVolume,
    topBidVolume,
    topAskVolume,
    bidShare: total > 0 ? bidVolume / total : 0,
    askShare: total > 0 ? askVolume / total : 0,
    volumeRatio: askVolume > 0 ? bidVolume / askVolume : null,
    totalImbalance,
    topImbalance,
    pressure: totalImbalance * 0.5 + topImbalance * 0.5,
    weightedBidPrice: weightedPrice(bids),
    weightedAskPrice: weightedPrice(asks),
    microprice,
    micropriceDeltaBps,
  };
}

/** Build the render model for the price ladder, including spread and imbalance. */
export function buildLadder(depth: DepthSnapshot, levels = 50): LadderModel {
  const bidLevels = normalizeDepthLevels(depth.bids, "bid", levels);
  const askLevels = normalizeDepthLevels(depth.asks, "ask", levels);
  const bids = cumulativeRows(bidLevels);
  const asks = cumulativeRows(askLevels);
  const bestBid = bidLevels[0]?.[0] ?? null;
  const bestAsk = askLevels[0]?.[0] ?? null;
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : null;
  const spreadPct =
    spread != null && bestBid != null && bestBid > 0
      ? (spread / bestBid) * 100
      : null;
  const mid = bestBid != null && bestAsk != null ? (bestAsk + bestBid) / 2 : null;

  return {
    asks,
    bids,
    maxSize: Math.max(
      1,
      ...bids.map((row) => row.size),
      ...asks.map((row) => row.size),
    ),
    maxTotal: Math.max(
      1,
      bids[bids.length - 1]?.total ?? 0,
      asks[asks.length - 1]?.total ?? 0,
    ),
    bestAsk,
    bestBid,
    spread,
    spreadPct,
    mid,
    imbalance: computeImbalance(bidLevels, askLevels),
  };
}

/**
 * Build cumulative liquidity curves for the stepped SVG depth chart.
 * Bid points are returned ascending by price so both sides share one x-axis.
 */
export function buildDepthCurves(depth: DepthSnapshot, levels = 50): DepthCurveModel {
  const bidLevels = normalizeDepthLevels(depth.bids, "bid", levels);
  const askLevels = normalizeDepthLevels(depth.asks, "ask", levels);
  const bidRows = cumulativeRows(bidLevels).map(({ price, total }) => ({ price, total }));
  const askRows = cumulativeRows(askLevels).map(({ price, total }) => ({ price, total }));
  const bids = [...bidRows].sort((a, b) => a.price - b.price);
  const asks = askRows;
  const prices = [...bids, ...asks].map((point) => point.price);
  const bestBid = bidLevels[0]?.[0] ?? null;
  const bestAsk = askLevels[0]?.[0] ?? null;
  const fallbackPrice = prices[0] ?? 1;

  return {
    bids,
    asks,
    maxTotal: Math.max(
      1,
      bids[0]?.total ?? 0,
      asks[asks.length - 1]?.total ?? 0,
    ),
    minPrice: prices.length ? Math.min(...prices) : fallbackPrice,
    maxPrice: prices.length ? Math.max(...prices) : fallbackPrice,
    mid: bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : null,
  };
}
