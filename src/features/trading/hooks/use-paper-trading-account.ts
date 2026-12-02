import { useMemo, useState } from "react";
import {
  createLocalStoragePaperTradingAdapter,
  createPaperTradingEngine,
  type PaperTradingConfig,
  type PaperTradingEngine,
} from "../engine";
import { createPaperTradingAdapter, type PaperTradingAdapter } from "../execution";
import { usePaperTradingState } from "./use-paper-trading-engine";

export interface PaperTradingAccount {
  readonly engine: PaperTradingEngine;
  readonly adapter: PaperTradingAdapter;
}

export interface SharedPaperTradingAccountOptions {
  readonly initialCash?: PaperTradingConfig["initialCash"];
  readonly persistenceKey?: string;
  readonly persist?: boolean;
}

const sharedAccounts = new Map<string, PaperTradingAccount>();

export function createPaperTradingAccount(
  options: SharedPaperTradingAccountOptions = {},
): PaperTradingAccount {
  const engine = createPaperTradingEngine({
    initialCash: options.initialCash ?? 100_000,
    persistence:
      options.persist === false
        ? undefined
        : createLocalStoragePaperTradingAdapter(options.persistenceKey),
  });
  return {
    engine,
    adapter: createPaperTradingAdapter(engine),
  };
}

export function getSharedPaperTradingAccount(
  options: SharedPaperTradingAccountOptions = {},
): PaperTradingAccount {
  if (options.persist === false) return createPaperTradingAccount(options);
  const key = options.persistenceKey ?? "default";
  const existing = sharedAccounts.get(key);
  if (existing) return existing;
  const account = createPaperTradingAccount(options);
  sharedAccounts.set(key, account);
  return account;
}

export function usePaperTradingAccount(
  options: SharedPaperTradingAccountOptions = {},
): PaperTradingAccount & { state: ReturnType<typeof usePaperTradingState> } {
  const [account] = useState(() => getSharedPaperTradingAccount(options));
  const state = usePaperTradingState(account.engine);
  return useMemo(() => ({ ...account, state }), [account, state]);
}
