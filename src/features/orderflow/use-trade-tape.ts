import { useEffect, useRef, useState } from "react";
import { subscribeOrderflowTrades } from "./trade-adapters";
import { emptyTapeModel, MAX_TAPE_ROWS, reduceTradeBatch } from "./tape";
import type { OrderflowSymbol, TradePrint, TradeTapeState } from "./types";

const FLUSH_MS = 250;

interface KeyedTapeState {
  key: string;
  tape: TradeTapeState;
}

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
 * busy venue cannot force the terminal to render once per print. Tape state is
 * keyed by symbol to avoid flashing prints from the previously selected market.
 */
export function useTradeTape(
  symbol: OrderflowSymbol | null,
  enabled: boolean,
  referencePrice: number | null,
): TradeTapeState {
  const key = symbolKey(symbol);
  const [state, setState] = useState<KeyedTapeState>(() => ({ key, tape: idleState() }));
  const referenceRef = useRef(referencePrice);

  useEffect(() => {
    referenceRef.current = referencePrice;
  }, [referencePrice]);

  useEffect(() => {
    if (!symbol || !enabled) {
      setState({ key, tape: idleState() });
      return;
    }

    let cancelled = false;
    const pending: TradePrint[] = [];
    setState({ key, tape: idleState() });

    const flush = () => {
      if (cancelled || pending.length === 0) return;
      const batch = pending.splice(0, pending.length);
      setState((previous) => {
        if (previous.key !== key) return previous;
        const reduced = reduceTradeBatch(previous.tape, batch, MAX_TAPE_ROWS);
        if (reduced === previous.tape) return previous;
        return { key, tape: { ...previous.tape, ...reduced } };
      });
    };
    const timer = setInterval(flush, FLUSH_MS);
    const unsubscribe = subscribeOrderflowTrades(symbol, {
      referencePrice: () => referenceRef.current,
      onTrades: (trades) => {
        if (!cancelled) pending.push(...trades);
      },
      onStatus: (status) => {
        if (!cancelled) {
          setState((previous) =>
            previous.key === key
              ? { key, tape: { ...previous.tape, status } }
              : previous,
          );
        }
      },
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubscribe();
    };
    // As with depth, source+ticker is the socket identity; other symbol object
    // metadata is display-only and does not warrant reconnecting the tape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return state.key === key ? state.tape : idleState();
}
