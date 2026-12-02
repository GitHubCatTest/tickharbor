import { useEffect, useMemo, useRef } from "react";
import { useWatchlist, watchlistQuoteKey, type WatchlistItem } from "@/core/headless";
import type { WatchlistsState } from "./watchlist-utils";

/**
 * Reconciles provider-owned quote subscriptions with the union of
 * source-aware tickers in every named list.
 */
export function useSyncedWatchlistQuotes(state: WatchlistsState): WatchlistItem[] {
  const { items, addSymbol, removeSymbol } = useWatchlist();
  const ownedTickersRef = useRef(new Map<string, { ticker: string; source: string }>());
  const desiredTargets = useMemo(() => {
    const targets = new Map<string, { ticker: string; source: string }>();
    for (const list of state.lists) {
      for (const entry of list.entries) {
        const key = watchlistQuoteKey(entry.ticker, entry.source);
        if (!targets.has(key)) targets.set(key, { ticker: entry.ticker, source: entry.source });
      }
    }
    return [...targets.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [state]);

  useEffect(() => {
    const desired = new Map(desiredTargets);
    const owned = ownedTickersRef.current;

    desired.forEach((target, key) => {
      if (owned.has(key)) return;
      addSymbol(target.ticker, target.source);
      owned.set(key, target);
    });
    [...owned].forEach(([key, target]) => {
      if (desired.has(key)) return;
      removeSymbol(target.ticker, target.source);
      owned.delete(key);
    });
  }, [desiredTargets, addSymbol, removeSymbol]);

  useEffect(() => {
    const owned = ownedTickersRef.current;
    return () => {
      owned.forEach((target) => removeSymbol(target.ticker, target.source));
      owned.clear();
    };
  }, [removeSymbol]);

  return items;
}
