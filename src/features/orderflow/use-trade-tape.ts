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
  const coin = typeof symbol.coin === "string" ? symbol.coin : "";
  return JSON.stringify([source, symbol.ticker, coin]);
}

function idleState(): TradeTapeState {
  return {
    ...emptyTapeModel(),
    status: { mode: null, phase: "idle" },
  };
}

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
    let currentMode: TradeTapeState["status"]["mode"] = null;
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
        if (cancelled) return;
        const modeChanged = currentMode !== status.mode;
        currentMode = status.mode;
        if (modeChanged) pending.length = 0;
        setState((previous) => {
          if (previous.key !== key) return previous;
          const base = modeChanged ? emptyTapeModel() : previous.tape;
          return { key, tape: { ...base, status } };
        });
      },
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubscribe();
    };
  }, [key, enabled]);

  return state.key === key ? state.tape : idleState();
}
