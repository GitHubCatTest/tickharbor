import { useCallback, useEffect, useState } from "react";
import {
  ThrottledLiquidationAggregator,
  type LiquidationAggregatorSnapshot,
} from "./aggregation";
import { BinanceLiquidationsClient } from "./binance";
import { startSyntheticLiquidationFeed } from "./synthetic";
import type { LiquidationDiagnostics, LiquidationFeedStatus } from "./types";

export type LiquidationsMode = "live" | "demo";

export interface UseLiquidationsOptions {
  mode: LiquidationsMode;
  enabled?: boolean;
  maxEvents?: number;
  retentionMs?: number;
  throttleMs?: number;
}

export interface UseLiquidationsResult {
  snapshot: LiquidationAggregatorSnapshot;
  status: LiquidationFeedStatus;
  diagnostics: LiquidationDiagnostics;
  restart: () => void;
}

const EMPTY_SNAPSHOT: LiquidationAggregatorSnapshot = {
  events: [],
  updatedAt: 0,
  ingestedCount: 0,
};

export function useLiquidations({
  mode,
  enabled = true,
  maxEvents = 5_000,
  retentionMs = 60 * 60_000,
  throttleMs = 500,
}: UseLiquidationsOptions): UseLiquidationsResult {
  const [snapshot, setSnapshot] = useState<LiquidationAggregatorSnapshot>(EMPTY_SNAPSHOT);
  const [status, setStatus] = useState<LiquidationFeedStatus>("idle");
  const [diagnostics, setDiagnostics] = useState<LiquidationDiagnostics>({
    unsupportedEvents: 0,
    malformedMessages: 0,
  });
  const [restartToken, setRestartToken] = useState(0);

  useEffect(() => {
    setSnapshot(EMPTY_SNAPSHOT);
    setDiagnostics({ unsupportedEvents: 0, malformedMessages: 0 });
    setStatus(enabled ? (mode === "demo" ? "demo" : "connecting") : "idle");

    const aggregator = new ThrottledLiquidationAggregator({ maxEvents, retentionMs, throttleMs });
    const unsubscribe = aggregator.subscribe(setSnapshot);
    let stopSource: (() => void) | undefined;
    let client: BinanceLiquidationsClient | undefined;

    if (enabled && mode === "demo") {
      stopSource = startSyntheticLiquidationFeed((event) => aggregator.ingest(event));
    } else if (enabled) {
      client = new BinanceLiquidationsClient({
        onEvent: (event) => aggregator.ingest(event),
        onStatus: setStatus,
        onError: (message) => {
          setDiagnostics((current) => ({ ...current, lastError: message }));
        },
        onUnsupportedEvent: () => {
          setDiagnostics((current) => ({
            ...current,
            unsupportedEvents: current.unsupportedEvents + 1,
          }));
        },
        onMalformedMessage: () => {
          setDiagnostics((current) => ({
            ...current,
            malformedMessages: current.malformedMessages + 1,
          }));
        },
      });
      client.connect();
    }

    return () => {
      stopSource?.();
      client?.close();
      unsubscribe();
      aggregator.dispose();
    };
  }, [enabled, maxEvents, mode, restartToken, retentionMs, throttleMs]);

  const restart = useCallback(() => setRestartToken((token) => token + 1), []);

  return { snapshot, status, diagnostics, restart };
}
