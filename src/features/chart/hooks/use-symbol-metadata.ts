import { useEffect, useMemo, useState } from "react";
import { datafeed as defaultDatafeed } from "@/features/chart/datafeed";
import type { Datafeed, PartialSymbolInfo } from "@/features/chart/datafeed";
import {
  getSymbolMetadata,
  hasInstrumentMetadata,
  mergeSymbolMetadata,
  type VenueSymbolMetadata,
} from "@/features/chart/datafeed/symbol-metadata";

/**
 * Resolve {@link VenueSymbolMetadata} for a chart symbol.
 *
 * Symbols picked from search already carry metadata embedded by the venue
 * adapters. Symbols restored from URLs or storage are reduced to
 * `{ticker, source}` — for those, the hook asynchronously scans the cached
 * source universes (exact ticker match, owning source first) and re-renders
 * with the enriched metadata once found. Everything is advisory: the result
 * is an empty object until/unless metadata becomes available, so consumers
 * must always render a sane no-metadata fallback.
 */
export function useSymbolMetadata(
  symbol: PartialSymbolInfo | null | undefined,
  feed: Datafeed = defaultDatafeed,
): VenueSymbolMetadata {
  const embedded = useMemo(() => getSymbolMetadata(symbol), [symbol]);
  const ticker = typeof symbol?.ticker === "string" ? symbol.ticker : "";
  const source = typeof symbol?.source === "string" ? symbol.source : "";

  const [resolved, setResolved] = useState<VenueSymbolMetadata>({});

  useEffect(() => {
    setResolved({});
    if (!ticker || typeof feed.resolveSymbol !== "function") return;
    let cancelled = false;
    const controller = new AbortController();
    void feed
      .resolveSymbol({ ticker, ...(source ? { source } : {}) }, controller.signal)
      .then((match) => {
        if (cancelled || !match) return;
        const found = getSymbolMetadata(match);
        if (hasInstrumentMetadata(found)) setResolved(found);
      })
      .catch(() => {
        // Metadata is advisory; a failed/offline universe leaves the embedded
        // snapshot and no-metadata fallback intact.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [ticker, source, feed]);

  return useMemo(
    // Universe data is the fresher copy of the same venue truth the embedded
    // snapshot was taken from; embedded fields fill gaps when the universe
    // has not loaded (offline, fallback list).
    () => mergeSymbolMetadata(resolved, embedded),
    [resolved, embedded],
  );
}
