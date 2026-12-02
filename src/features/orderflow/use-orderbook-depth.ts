import { useEffect, useState } from "react";
import { datafeed } from "@/features/chart/datafeed";
import type { DepthSnapshot, OrderflowSymbol } from "./types";

export type OrderBookDepthStatus = "idle" | "loading" | "ready" | "timeout" | "error";

interface DepthState {
  key: string;
  depth: DepthSnapshot | null;
}

function symbolKey(symbol: OrderflowSymbol | null): string {
  if (!symbol) return "none";
  const source = typeof symbol.source === "string" ? symbol.source : "default";
  return `${source}:${symbol.ticker}`;
}

/**
 * Subscribe to the depth feed while coalescing bursty venue updates into a
 * bounded React render cadence. The first snapshot is applied immediately;
 * subsequent snapshots are committed at `throttleMs` intervals. Snapshots are
 * keyed by symbol so a symbol switch can never paint the previous book.
 */
export function useOrderBookDepth(
  symbol: OrderflowSymbol | null,
  enabled: boolean,
  throttleMs = 150,
) {
  const key = symbolKey(symbol);
  const [snapshot, setSnapshot] = useState<DepthState>(() => ({ key, depth: null }));
  const [statusValue, setStatusValue] = useState<OrderBookDepthStatus>(() =>
    symbol && enabled ? "loading" : "idle",
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setSnapshot({ key, depth: null });
    if (!symbol || !enabled) {
      setStatusValue("idle");
      return;
    }

    let cancelled = false;
    let received = false;
    let dirty = false;
    let latest: DepthSnapshot | null = null;
    let unsubscribe: () => void = () => {};

    setStatusValue("loading");
    const timeout = setTimeout(() => {
      if (!cancelled && !received) setStatusValue("timeout");
    }, 7_000);
    const flush = setInterval(() => {
      if (!cancelled && dirty && latest) {
        dirty = false;
        setSnapshot({ key, depth: latest });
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
          setSnapshot({ key, depth: next });
          setStatusValue("ready");
        }
      });
    } catch {
      clearTimeout(timeout);
      setStatusValue("error");
    }

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      clearInterval(flush);
      unsubscribe();
    };
    // `symbol` is intentionally keyed only by source+ticker; precision/object
    // identity changes do not require a new market-data socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, attempt, throttleMs]);

  const current = snapshot.key === key;
  return {
    depth: current ? snapshot.depth : null,
    status: !enabled ? "idle" : current ? statusValue : "loading",
    retry: () => setAttempt((value) => value + 1),
  };
}
