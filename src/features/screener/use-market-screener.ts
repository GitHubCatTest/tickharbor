import { useEffect, useState } from "react";
import { fetchScreenerSnapshot } from "./market-data";
import type { ScreenerSnapshot } from "./types";

export interface UseMarketScreenerResult {
  snapshot: ScreenerSnapshot | null;
  isLoading: boolean;
  isRefreshing: boolean;
  fatalError: string | null;
  reload: () => void;
}

export function useMarketScreener(refreshMs = 15_000): UseMarketScreenerResult {
  const [snapshot, setSnapshot] = useState<ScreenerSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let inFlight = false;

    const load = async (initial: boolean) => {
      if (inFlight) return;
      inFlight = true;
      if (initial) setIsLoading(true);
      else setIsRefreshing(true);

      try {
        const next = await fetchScreenerSnapshot(controller.signal);
        if (cancelled) return;
        setSnapshot(next);
        setFatalError(null);
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setFatalError(error instanceof Error ? error.message : "Market data failed");
      } finally {
        inFlight = false;
        if (!cancelled) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    void load(true);
    const timer =
      Number.isFinite(refreshMs) && refreshMs > 0
        ? window.setInterval(() => void load(false), refreshMs)
        : null;
    return () => {
      cancelled = true;
      controller.abort();
      if (timer != null) window.clearInterval(timer);
    };
  }, [refreshMs, reloadKey]);

  return {
    snapshot,
    isLoading,
    isRefreshing,
    fatalError,
    reload: () => setReloadKey((key) => key + 1),
  };
}
