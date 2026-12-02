import { useCallback, useSyncExternalStore } from "react";
import type { ChartWatchlistEntry } from "@/features/chart/utils/chart-symbol-url";
import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";
import {
  addWatchlistEntry,
  addWatchlistList,
  migrateWatchlistStorage,
  moveWatchlistEntry,
  removeWatchlistEntry,
  removeWatchlistList,
  renameWatchlistList,
  setActiveWatchlist,
  updateWatchlistEntryDetails,
  type WatchlistFlagColor,
  type WatchlistsState,
} from "./watchlist-utils";

const STORAGE_KEY = "watchlists.v3";

let currentState: WatchlistsState | null = null;
const listeners = new Set<() => void>();

function initialState(): WatchlistsState {
  return migrateWatchlistStorage({
    current: loadPersisted<unknown>(STORAGE_KEY, null),
    v2: loadPersisted<unknown>("watchlist.v2", null),
    legacy: loadPersisted<unknown>("watchlist", null),
  });
}

function getSnapshot(): WatchlistsState {
  if (currentState == null) currentState = initialState();
  return currentState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(recipe: (state: WatchlistsState) => WatchlistsState): boolean {
  const previous = getSnapshot();
  const next = recipe(previous);
  if (next === previous) return false;
  currentState = next;
  savePersisted(STORAGE_KEY, next);
  listeners.forEach((listener) => listener());
  return true;
}

function makeListId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `list-${crypto.randomUUID()}`;
  }
  return `list-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface UseWatchlistsReturn {
  state: WatchlistsState;
  replaceState: (state: WatchlistsState) => boolean;
  setActiveList: (listId: string) => boolean;
  createList: (name: string) => boolean;
  renameList: (listId: string, name: string) => boolean;
  removeList: (listId: string) => boolean;
  addEntry: (entry: ChartWatchlistEntry, listId?: string) => boolean;
  removeEntry: (entryKey: string, listId?: string) => boolean;
  moveEntry: (entryKey: string, offset: number, listId?: string) => boolean;
  setEntryNote: (entryKey: string, note: string, listId?: string) => boolean;
  setEntryFlag: (entryKey: string, flag: WatchlistFlagColor, listId?: string) => boolean;
}

/**
 * Feature-level watchlist metadata store. It is external to React so the
 * screener and dock panel share one immutable snapshot without widening the
 * headless chart provider API.
 */
export function useWatchlists(): UseWatchlistsReturn {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const replaceState = useCallback((nextState: WatchlistsState) => {
    return commit(() => nextState);
  }, []);

  const setActiveList = useCallback((listId: string) => {
    return commit((current) => setActiveWatchlist(current, listId));
  }, []);

  const createList = useCallback((name: string) => {
    return commit((current) => addWatchlistList(current, makeListId(), name));
  }, []);

  const renameList = useCallback((listId: string, name: string) => {
    return commit((current) => renameWatchlistList(current, listId, name));
  }, []);

  const removeList = useCallback((listId: string) => {
    return commit((current) => removeWatchlistList(current, listId));
  }, []);

  const addEntry = useCallback((entry: ChartWatchlistEntry, listId?: string) => {
    return commit((current) =>
      addWatchlistEntry(current, listId ?? current.activeListId, entry),
    );
  }, []);

  const removeEntry = useCallback((entryKey: string, listId?: string) => {
    return commit((current) =>
      removeWatchlistEntry(current, listId ?? current.activeListId, entryKey),
    );
  }, []);

  const moveEntry = useCallback((entryKey: string, offset: number, listId?: string) => {
    return commit((current) =>
      moveWatchlistEntry(current, listId ?? current.activeListId, entryKey, offset),
    );
  }, []);

  const setEntryNote = useCallback((entryKey: string, note: string, listId?: string) => {
    return commit((current) =>
      updateWatchlistEntryDetails(current, listId ?? current.activeListId, entryKey, {
        note,
      }),
    );
  }, []);

  const setEntryFlag = useCallback(
    (entryKey: string, flag: WatchlistFlagColor, listId?: string) => {
      return commit((current) =>
        updateWatchlistEntryDetails(current, listId ?? current.activeListId, entryKey, {
          flag,
        }),
      );
    },
    [],
  );

  return {
    state,
    replaceState,
    setActiveList,
    createList,
    renameList,
    removeList,
    addEntry,
    removeEntry,
    moveEntry,
    setEntryNote,
    setEntryFlag,
  };
}
