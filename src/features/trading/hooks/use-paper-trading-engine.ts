import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import {
  createPaperTradingEngine,
  PaperTradingEngine,
  type PaperTradingEngineOptions,
  type PaperTradingState,
} from "@/features/trading/engine";

// React external-store integration follows the documented immutable snapshot
// contract: https://react.dev/reference/react/useSyncExternalStore
export function usePaperTradingState(engine: PaperTradingEngine): PaperTradingState {
  const subscribe = useCallback(
    (listener: () => void) => engine.subscribe(listener),
    [engine],
  );
  const getSnapshot = useCallback(() => engine.getState(), [engine]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Create one stable engine for the lifetime of the calling component. Option
 * changes after first render are intentionally ignored; pass a preconfigured
 * engine instead when the caller needs dynamic replacement.
 */
export function usePaperTradingEngine(options: PaperTradingEngineOptions = {}) {
  const [engine] = useState(() => createPaperTradingEngine(options));
  const state = usePaperTradingState(engine);
  return useMemo(() => ({ engine, state }), [engine, state]);
}
