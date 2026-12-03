import { useSyncExternalStore } from "react";
import { useKlinechartsUIDispatch } from "../provider/ChartTerminalContext";
import type {
  AddCompareSymbolOptions,
  CompareSymbol,
} from "../provider/types";

export type { AddCompareSymbolOptions, CompareSymbol };

/**
 * Per-bar comparison result carried by the internal indicator. `value` is the
 * projected drawing price in the main symbol's domain and is never exported;
 * `close`/`pct` are the real user-visible values.
 */
export interface CompareIndicatorResult {
  value: number | null;
  pct: number | null;
  close: number | null;
}

export interface UseCompareReturn {
  /** Currently compared symbols, in stacking/legend/export order */
  symbols: CompareSymbol[];
  /**
   * Add a symbol — resolves the ticker against the datafeed (adopting the
   * exact-match venue when no explicit `source` is given), fetches history,
   * projects onto the main price scale, renders as an overlay line and
   * subscribes to realtime updates.
   *
   * The second argument accepts the options object or a bare color string
   * (the pre-options signature). Resolves true when the series was added,
   * false when the add was rejected (duplicate, self-comparison, no data).
   */
  addSymbol: (
    ticker: string,
    colorOrOptions?: string | AddCompareSymbolOptions,
  ) => Promise<boolean>;
  /** Remove a symbol overlay by series key */
  removeSymbol: (key: string) => void;
  /** Toggle visibility of a compared symbol by series key */
  toggleSymbol: (key: string) => void;
  /**
   * Move a series one step up/down in the list. The list order is the
   * stacking order on the pane AND the legend/export column order — compare
   * indicators carry ascending z-levels in list order.
   */
  moveSymbol: (key: string, direction: "up" | "down") => void;
  /** Clear all comparisons */
  clearAll: () => void;
}

/**
 * Headless facade over the provider-owned compare runtime.
 *
 * Compare series are a property of the chart/provider, not of whichever React
 * component happens to be open: the provider owns the shared list, historical
 * tapes, indicator instances and exactly one realtime subscription per series.
 * Multiple `useCompare()` consumers therefore observe and mutate the same
 * series instead of accidentally duplicating overlays/subscriptions. Runtime
 * anchors and projected drawing values remain ephemeral; only source-aware
 * identity, color, visibility and order are durable (when the `compare`
 * storage namespace is enabled).
 */
export function useCompare(): UseCompareReturn {
  const {
    compareStore,
    addCompareSymbol,
    removeCompareSymbol,
    toggleCompareSymbol,
    moveCompareSymbol,
    clearCompareSeries,
  } = useKlinechartsUIDispatch();
  const symbols = useSyncExternalStore(
    compareStore.subscribe,
    compareStore.get,
    compareStore.get,
  );

  return {
    symbols,
    addSymbol: addCompareSymbol,
    removeSymbol: removeCompareSymbol,
    toggleSymbol: toggleCompareSymbol,
    moveSymbol: moveCompareSymbol,
    clearAll: clearCompareSeries,
  };
}
