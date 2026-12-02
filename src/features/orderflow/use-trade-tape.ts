import { useEffect, useRef, useState } from "react";
import { subscribeOrderflowTrades } from "./trade-adapters";
import { emptyTapeModel, MAX_TAPE_ROWS, reduceTradeBatch } from "./tape";
import type { OrderflowSymbol, TradePrint, TradeTapeState } from "./types";

const FLUSH_MS = 250;

function symbolKey(symbol: OrderflowSymbol | null): string {
  if (!symbol) return "none";
  const source = typeof symbol.source === "string" ? symbol.source : "default";
  return `${source}:${symbol.ticker}`;
}

function idleState(): TradeTapeState {
  return {
    ...emptyTapeModel(),
    status: { mode: null, phase: "idle" },
  };
}

/**
 * Buffer high-frequency trade prints and commit them in bounded batches so a
 * busy venue cannot force the terminal to render once per print.
 */
export function useTradeTape(
  symbol: OrderflowSymbol | null,
  enabled: boolean,
  referencePrice: number | null,
): TradeTapeState {
  const [state, setState] = useState<TradeTapeState>(idleState);
  const referenceRef = useRef(referencePrice);
  const key = symbolKey(symbol);

  useEffect(() => {
    referenceRef.current = referencePrice;
  }, [referencePrice]);

  useEffect(() => {
    if (!symbol || !enabled) {
      setState(idleState());
      return;
    }

    let cancelled = false;
    const pending: TradePrint[] = [];
    setState(idleState());

    const flush = () => {
      if (cancelled || pending.length === 0) return;
      const batch = pending.splice(0, pending.length);
      setState((previous) => ({
        ...previous,
        ...reduceTradeBatch(previous, batch, MAX_TAPE_ROWS),
      }));
    };
    const timer = setInterval(flush, FLUSH_MS);
    const unsubscribe = subscribeOrderflowTrades(symbol, {
      referencePrice: () => referenceRef.current,
      onTrades: (trades) => {
        if (!cancelled) pending.push(...trades);
      },
      onStatus: (status) => {
        if (!cancelled) {
          setState((previous) => ({ ...previous, status }));
        }
      },
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubscribe();
    };
  }, [key, enabled, symbol]);

  return state;
}
