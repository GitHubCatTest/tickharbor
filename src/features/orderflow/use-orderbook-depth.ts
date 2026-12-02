import { useEffect, useState } from "react";
import { datafeed } from "@/features/chart/datafeed";
import type { DepthSnapshot, OrderflowSymbol } from "./types";

export type OrderBookDepthStatus = "idle" | "loading" | "ready" | "timeout" | "error";

function symbolKey(symbol: OrderflowSymbol | null): string {
  if (!symbol) return "none";
  const source = typeof symbol.source === "string" ? symbol.source : "default";
  return `${source}:${symbol.ticker}`;
}

/**
 * Subscribe to the depth feed while coalescing bursty venue updates into a
 * bounded React render cadence. The first snapshot is applied immediately;
 * subsequent snapshots are committed at `throttleMs` intervals.
 */
export function useOrderBookDepth(
  symbol: OrderflowSymbol | null,
  enabled: boolean,
  throttleMs = 150,
) {
  const [depth, setDepth] = useState<DepthSnapshot | null>(null);
  const [status, setStatus] = useState<OrderBookDepthStatus>("idle");
  const [attempt, setAttempt] = useState(0);
  const key = symbolKey(symbol);

  useEffect(() => {
    setDepth(null);
    if (!symbol || !enabled) {
      setStatus("idle");
      return;
    }

    let cancelled = false;
    let received = false;
    let dirty = false;
    let latest: DepthSnapshot | null = null;
    let unsubscribe: () => void = () => {};

    setStatus("loading");
    const timeout = setTimeout(() => {
      if (!cancelled && !received) setStatus("timeout");
    }, 7_000);
    const flush = setInterval(() => {
      if (!cancelled && dirty && latest) {
        dirty = false;
        setDepth(latest);
      }
    }, throttleMs);

    try {
      unsubscribe = datafeed.subscribeDepth(symbol, (next) => {
        if (cancelled) return;
        latest = next;
        dirty = true;
        if (!received) {
          received = true;
          dirty = false;
          clearTimeout(timeout);
          setDepth(next);
          setStatus("ready");
        }
      });
    } catch {
      clearTimeout(timeout);
      setStatus("error");
    }

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      clearInterval(flush);
      unsubscribe();
    };
  }, [key, enabled, attempt, throttleMs, symbol]);

  return {
    depth,
    status,
    retry: () => setAttempt((value) => value + 1),
  };
}
