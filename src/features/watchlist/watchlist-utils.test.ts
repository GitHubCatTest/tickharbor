import { describe, expect, it } from "vitest";
import {
  addWatchlistEntry,
  addWatchlistList,
  activeWatchlist,
  allWatchlistTickers,
  createDefaultWatchlistsState,
  migrateWatchlistStorage,
  moveWatchlistEntry,
  normalizeWatchlistEntry,
  normalizeWatchlistsState,
  parseWatchlistAnyImport,
  parseWatchlistImport,
  parseWatchlistSymbolListText,
  removeWatchlistEntry,
  removeWatchlistList,
  renameWatchlistList,
  serializeWatchlistsState,
  setActiveWatchlist,
  updateWatchlistEntryDetails,
  validateWatchlistImport,
  watchlistEntryExists,
  watchlistExportFilename,
  type WatchlistEntry,
  type WatchlistsState,
} from "./watchlist-utils";
import { watchlistEntryKey } from "@/features/chart/utils/chart-symbol-url";

function entry(
  ticker: string,
  source = "binance",
  note = "",
  flag: WatchlistEntry["flag"] = "none",
): WatchlistEntry {
  return { source, ticker, note, flag };
}

function state(entries = [entry("BTCUSDT"), entry("ETHUSDT")]): WatchlistsState {
  return {
    version: 1,
    activeListId: "main",
    lists: [{ id: "main", name: "Main", entries }],
  };
}

describe("watchlist entry normalization", () => {
  it("normalizes symbol casing and preserves valid notes and flags", () => {
    expect(normalizeWatchlistEntry({
      source: " BINANCE ",
      ticker: " btcusdt ",
      note: "  first\nnote  ",
      flag: "blue",
    })).toEqual({
      source: "binance",
      ticker: "BTCUSDT",
      note: "first note",
      flag: "blue",
    });
  });

  it("rejects malformed symbols and defaults invalid flags to none", () => {
    expect(normalizeWatchlistEntry({ source: "", ticker: "BTC" })).toBeNull();
    expect(normalizeWatchlistEntry({ source: "binance", ticker: "has space" })).toBeNull();
    expect(normalizeWatchlistEntry({
      source: "binance",
      ticker: "SIM:TREND",
      flag: "not-a-color",
    })).toEqual({ source: "binance", ticker: "SIM:TREND", note: "", flag: "none" });
  });
});

describe("watchlist state migration and normalization", () => {
  it("migrates legacy string tickers into one default Binance list", () => {
    const migrated = migrateWatchlistStorage({ legacy: ["btcusdt", " ethusdt "] });
    expect(migrated.lists).toHaveLength(1);
    expect(migrated.lists[0].entries.map((item) => watchlistEntryKey(item))).toEqual([
      "BINANCE:BTCUSDT",
      "BINANCE:ETHUSDT",
    ]);
    expect(migrated.activeListId).toBe(migrated.lists[0].id);
  });

  it("prefers current v3 state over v2 and legacy data", () => {
    const current = state([entry("SOLUSDT")]);
    const migrated = migrateWatchlistStorage({
      current,
      v2: [{ source: "okx", ticker: "ETH-USDT" }],
      legacy: ["BTCUSDT"],
    });
    expect(migrated.lists[0].entries[0].ticker).toBe("SOLUSDT");
  });

  it("migrates v2 source-aware entries when no v3 state exists", () => {
    const migrated = migrateWatchlistStorage({
      v2: [{ source: "okx", ticker: "eth-usdt" }],
    });
    expect(migrated.lists[0].entries[0]).toMatchObject({
      source: "okx",
      ticker: "ETH-USDT",
      note: "",
      flag: "none",
    });
  });

  it("drops corrupt entries, deduplicates symbols, and falls back to a valid active list", () => {
    const normalized = normalizeWatchlistsState({
      activeListId: "missing",
      lists: [
        {
          id: "main",
          name: "Main",
          entries: [
            entry("BTCUSDT"),
            { source: "BINANCE", ticker: "btcusdt" },
            { source: "bad source", ticker: "XXX" },
            { source: "okx", ticker: "ETH-USDT", note: "valid", flag: "red" },
          ],
        },
      ],
    });
    expect(normalized.activeListId).toBe("main");
    expect(normalized.lists[0].entries).toEqual([
      entry("BTCUSDT"),
      { source: "okx", ticker: "ETH-USDT", note: "valid", flag: "red" },
    ]);
  });

  it("returns the default state for unusable persisted input", () => {
    expect(normalizeWatchlistsState(null)).toEqual(createDefaultWatchlistsState());
    expect(normalizeWatchlistsState({ lists: [] })).toEqual(createDefaultWatchlistsState());
  });
});

describe("watchlist operations", () => {
  it("adds normalized entries and prevents duplicates without mutating state", () => {
    const initial = state();
    const added = addWatchlistEntry(initial, "main", { source: "OKX", ticker: "eth-usdt" });
    expect(added).not.toBe(initial);
    expect(activeWatchlist(added).entries.at(-1)).toMatchObject({
      source: "okx",
      ticker: "ETH-USDT",
    });
    expect(initial.lists[0].entries).toHaveLength(2);

    const duplicate = addWatchlistEntry(added, "main", { source: "okx", ticker: "ETH-USDT" });
    expect(duplicate).toBe(added);
  });

  it("permits the same ticker on different sources because keys are source-aware", () => {
    const initial = state([entry("BTCUSDT", "binance")]);
    const added = addWatchlistEntry(initial, "main", { source: "bybit", ticker: "BTCUSDT" });
    expect(activeWatchlist(added).entries).toHaveLength(2);
  });

  it("detects and removes entries case-insensitively", () => {
    const initial = state();
    expect(watchlistEntryExists(activeWatchlist(initial), { source: "BINANCE", ticker: "btcusdt" })).toBe(true);
    const removed = removeWatchlistEntry(initial, "main", "binance:BTCUSDT");
    expect(activeWatchlist(removed).entries.map((item) => item.ticker)).toEqual(["ETHUSDT"]);
  });

  it("moves entries by bounded offsets without mutating input", () => {
    const initial = state([entry("A"), entry("B"), entry("C")]);
    const moved = moveWatchlistEntry(initial, "main", "BINANCE:A", 2);
    expect(activeWatchlist(moved).entries.map((item) => item.ticker)).toEqual(["B", "C", "A"]);
    expect(activeWatchlist(initial).entries.map((item) => item.ticker)).toEqual(["A", "B", "C"]);
    expect(moveWatchlistEntry(moved, "main", "BINANCE:A", 99)).toBe(moved);
  });

  it("updates notes and flags in place within immutable lists", () => {
    const initial = state();
    const updated = updateWatchlistEntryDetails(initial, "main", "BINANCE:BTCUSDT", {
      note: "watch\n breakout ",
      flag: "purple",
    });
    expect(activeWatchlist(updated).entries[0]).toMatchObject({
      note: "watch breakout",
      flag: "purple",
    });
    expect(activeWatchlist(initial).entries[0]).toMatchObject({ note: "", flag: "none" });
  });

  it("creates uniquely named lists, activates them, and renames around conflicts", () => {
    const initial = state();
    const added = addWatchlistList(initial, "second", "Main");
    expect(added.lists.map((list) => list.name)).toEqual(["Main", "Main (2)"]);
    expect(added.activeListId).toBe("second");

    const renamed = renameWatchlistList(added, "second", "main");
    expect(renamed.lists.map((list) => list.name)).toEqual(["Main", "main (2)"]);
    expect(renameWatchlistList(renamed, "second", "Momentum").lists[1].name).toBe("Momentum");
  });

  it("removes lists only when one remains and repairs the active list", () => {
    const initial = addWatchlistList(state(), "second", "Second");
    const removed = removeWatchlistList(initial, "second");
    expect(removed.lists.map((list) => list.id)).toEqual(["main"]);
    expect(removed.activeListId).toBe("main");
    expect(removeWatchlistList(removed, "main")).toBe(removed);
  });

  it("sets active lists only for existing ids", () => {
    const initial = addWatchlistList(state(), "second", "Second");
    expect(setActiveWatchlist(initial, "main").activeListId).toBe("main");
    expect(setActiveWatchlist(initial, "missing")).toBe(initial);
  });

  it("collects unique sorted realtime tickers across all lists", () => {
    const initial = addWatchlistEntry(state(), "main", { source: "bybit", ticker: "SOLUSDT" });
    expect(allWatchlistTickers(initial)).toEqual(["BTCUSDT", "ETHUSDT", "SOLUSDT"]);
  });
});

describe("watchlist import/export validation", () => {
  it("round-trips exported state with list order, active id, notes, and flags", () => {
    const exportedState: WatchlistsState = {
      version: 1,
      activeListId: "second",
      lists: [
        { id: "main", name: "Main", entries: [entry("BTCUSDT", "binance", "investigate", "red")] },
        { id: "second", name: "Momentum", entries: [entry("ETH-USDT", "okx", "", "none")] },
      ],
    };
    const serialized = serializeWatchlistsState(exportedState, "2026-01-02T03:04:05.000Z");
    expect(serialized).toContain('"format": "tickharbor-watchlists"');
    const result = parseWatchlistImport(serialized);
    expect(result).toMatchObject({ ok: true, errors: [] });
    expect(result.state).toEqual(exportedState);
  });

  it("creates filesystem-safe timestamped export filenames", () => {
    expect(watchlistExportFilename(new Date("2026-01-02T03:04:05.678Z"))).toBe(
      "tickharbor-watchlists-2026-01-02-030405.json",
    );
  });

  it("rejects invalid JSON, unsupported containers, and invalid entries", () => {
    expect(parseWatchlistImport("not json")).toMatchObject({ ok: false, errors: ["json:invalid"] });
    expect(validateWatchlistImport({ format: "other", version: 1, state: {} }).ok).toBe(false);
    expect(validateWatchlistImport({ format: "tickharbor-watchlists", version: 99, state: {} }).ok).toBe(false);

    const invalidEntry = validateWatchlistImport({
      version: 1,
      activeListId: "main",
      lists: [{ id: "main", name: "Main", entries: [{ source: "binance", ticker: "bad symbol" }] }],
    });
    expect(invalidEntry.ok).toBe(false);
    expect(invalidEntry.errors.join(",")).toContain("invalidSymbol");
  });

  it("accepts valid imports while deduplicating duplicate entries with warnings", () => {
    const result = validateWatchlistImport({
      version: 1,
      activeListId: "main",
      lists: [{
        id: "main",
        name: "Main",
        entries: [
          { source: "binance", ticker: "BTCUSDT" },
          { source: "BINANCE", ticker: "btcusdt" },
        ],
      }],
    });
    expect(result.ok).toBe(true);
    expect(result.warnings.join(",")).toContain("duplicate");
    expect(result.state?.lists[0].entries).toHaveLength(1);
  });

  it("falls back to the first list for stale active ids with a warning", () => {
    const result = validateWatchlistImport({
      version: 1,
      activeListId: "missing",
      lists: [{ id: "main", name: "Main", entries: [] }],
    });
    expect(result.ok).toBe(true);
    expect(result.state?.activeListId).toBe("main");
    expect(result.warnings).toContain("activeListId:fallback");
  });

  it("accepts legacy arrays and marks them as a legacy format", () => {
    const result = validateWatchlistImport(["BTCUSDT", "ethusdt"]);
    expect(result.ok).toBe(true);
    expect(result.warnings).toContain("format:legacy");
    expect(result.state?.lists[0].entries.map((item) => item.ticker)).toEqual(["BTCUSDT", "ETHUSDT"]);
  });

  it("rejects duplicate list ids and names", () => {
    const result = validateWatchlistImport({
      version: 1,
      activeListId: "a",
      lists: [
        { id: "a", name: "Main", entries: [] },
        { id: "a", name: "Other", entries: [] },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(",")).toContain("duplicateId");

    const duplicateName = validateWatchlistImport({
      version: 1,
      activeListId: "a",
      lists: [
        { id: "a", name: "Main", entries: [] },
        { id: "b", name: "main", entries: [] },
      ],
    });
    expect(duplicateName.ok).toBe(false);
    expect(duplicateName.errors.join(",")).toContain("duplicateName");
  });
  it("imports CSV rows with source/ticker order inference, notes, and duplicate warnings", () => {
    const result = parseWatchlistSymbolListText(
      "source,ticker,note\nbinance,BTCUSDT,major\nETHUSDT,bybit,watch\nbinance,btcusdt,duplicate",
    );
    expect(result.ok).toBe(true);
    expect(result.state?.lists[0].entries).toEqual([
      entry("BTCUSDT", "binance", "major"),
      entry("ETHUSDT", "bybit", "watch"),
    ]);
    expect(result.warnings.join(",")).toContain("duplicate");
  });

  it("imports plain text symbols and source-prefixed symbols", () => {
    const result = parseWatchlistAnyImport("BTCUSDT\nBYBIT:ETHUSDT\n# comment");
    expect(result.ok).toBe(true);
    expect(result.state?.lists[0].entries.map((item) => `${item.source}:${item.ticker}`)).toEqual([
      "binance:BTCUSDT",
      "bybit:ETHUSDT",
    ]);
    expect(result.warnings).toContain("format:symbol-list");
  });

  it("imports quoted CSV notes and explicit-source whitespace rows", () => {
    const result = parseWatchlistSymbolListText(
      'source,ticker,note\n"binance","SOLUSDT","quoted, note"\nkraken XRPUSDT whitespace note',
    );
    expect(result.ok).toBe(true);
    expect(result.state?.lists[0].entries).toEqual([
      entry("SOLUSDT", "binance", "quoted, note"),
      entry("XRPUSDT", "kraken", "whitespace note"),
    ]);
  });

  it("rejects malformed CSV structure and unbalanced quotes", () => {
    expect(parseWatchlistSymbolListText("BTCUSDT,").ok).toBe(false);
    expect(parseWatchlistSymbolListText('"binance,BTCUSDT').ok).toBe(false);
  });


  it("does not invent exchange names from comma-separated bare tickers", () => {
    const result = parseWatchlistSymbolListText("BTCUSDT,ETHUSDT");
    expect(result.ok).toBe(false);
  });


  it("enforces the plain-text symbol-list row limit", () => {
    const result = parseWatchlistSymbolListText(Array.from({ length: 1_001 }, (_, index) => `S${index}USDT`).join("\n"));
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("symbolList:tooManyRows");
  });

  it("strictly rejects malformed symbol-list rows", () => {
    const result = parseWatchlistSymbolListText("BTCUSDT\nnot valid symbol!");
    expect(result.ok).toBe(false);
    expect(result.errors.join(",")).toContain("invalidSymbol");
  });

});
