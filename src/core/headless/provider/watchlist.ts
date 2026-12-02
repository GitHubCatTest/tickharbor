import type { KLineData } from "klinecharts";

export interface WatchlistItem {
  ticker: string;
  /** Lowercase market-data source id when the quote subscription is source-aware. */
  source?: string;
  lastPrice: number | null;
  /**
   * Move of the CURRENTLY FORMING bar (close − open of the subscribed
   * period's bar) — NOT the day/session change a watchlist column usually
   * shows: it collapses to ~0 on every new bar and creeps up as the bar
   * forms. Computing a true day change requires a session-open baseline the
   * realtime subscription does not provide; consumers needing it should
   * fetch the daily open themselves (the examples' WatchlistPanel does).
   */
  change: number | null;
  /** `change` as a percentage of the forming bar's open. */
  changePercent: number | null;
}

/** Stable realtime-quote identity. Source-less keys preserve the pre-source-aware API. */
export function watchlistQuoteKey(ticker: string, source?: string): string {
  const normalizedTicker = ticker.trim().toUpperCase();
  const normalizedSource = source?.trim().toLowerCase();
  return normalizedSource ? `${normalizedSource}:${normalizedTicker}` : normalizedTicker;
}

function keyForItem(item: Pick<WatchlistItem, "ticker" | "source">): string {
  return watchlistQuoteKey(item.ticker, item.source);
}

/** Blank row for a freshly added ticker (no quote yet). */
export function blankWatchlistItem(ticker: string, source?: string): WatchlistItem {
  const normalizedTicker = ticker.trim().toUpperCase();
  const normalizedSource = source?.trim().toLowerCase();
  return {
    ticker: normalizedTicker,
    ...(normalizedSource ? { source: normalizedSource } : {}),
    lastPrice: null,
    change: null,
    changePercent: null,
  };
}

/**
 * Fold one realtime bar into the watchlist snapshot. Pure — returns a new
 * array, so the shared store only notifies when the ticker is actually listed.
 */
export function applyWatchlistTick(
  items: WatchlistItem[],
  ticker: string,
  bar: KLineData,
  source?: string,
): WatchlistItem[] {
  const key = watchlistQuoteKey(ticker, source);
  return items.map((item) => {
    if (keyForItem(item) !== key) return item;
    const change = bar.close - bar.open;
    const changePercent = bar.open !== 0 ? (change / bar.open) * 100 : null;
    return {
      ...item,
      lastPrice: bar.close,
      change,
      changePercent,
    };
  });
}
