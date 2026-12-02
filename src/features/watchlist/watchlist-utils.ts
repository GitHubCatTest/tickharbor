import {
  migrateWatchlistEntries,
  parseWatchlistEntry,
  watchlistEntryKey,
  type ChartWatchlistEntry,
} from "@/features/chart/utils/chart-symbol-url";

export const WATCHLIST_FLAG_COLORS = [
  "none",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
] as const;

export type WatchlistFlagColor = (typeof WATCHLIST_FLAG_COLORS)[number];

export interface WatchlistEntry extends ChartWatchlistEntry {
  note: string;
  flag: WatchlistFlagColor;
}

export interface WatchlistList {
  id: string;
  name: string;
  entries: WatchlistEntry[];
}

export interface WatchlistsState {
  version: 1;
  activeListId: string;
  lists: WatchlistList[];
}

export const WATCHLIST_IMPORT_FORMAT = "tickharbor-watchlists";
export const WATCHLIST_IMPORT_VERSION = 1;

const MAX_LISTS = 50;
const MAX_ENTRIES_PER_LIST = 1_000;
const MAX_NAME_LENGTH = 48;
const MAX_NOTE_LENGTH = 240;
const SOURCE_PATTERN = /^[a-z0-9_-]{1,32}$/;
const TICKER_PATTERN = /^[\p{L}\p{N}._:/-]{1,64}$/u;

export const DEFAULT_WATCHLIST_ENTRIES: readonly ChartWatchlistEntry[] = [
  { source: "binance", ticker: "BTCUSDT" },
  { source: "binance", ticker: "ETHUSDT" },
  { source: "binance", ticker: "SOLUSDT" },
  { source: "binance", ticker: "BNBUSDT" },
  { source: "binance", ticker: "XRPUSDT" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collapseWhitespace(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeWatchlistSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const source = value.trim().toLowerCase();
  return SOURCE_PATTERN.test(source) ? source : null;
}

export function normalizeWatchlistTicker(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const ticker = value.trim().toUpperCase();
  return TICKER_PATTERN.test(ticker) ? ticker : null;
}

export function normalizeWatchlistNote(value: unknown): string {
  return typeof value === "string"
    ? collapseWhitespace(value).slice(0, MAX_NOTE_LENGTH)
    : "";
}

export function normalizeWatchlistFlag(value: unknown): WatchlistFlagColor {
  return WATCHLIST_FLAG_COLORS.includes(value as WatchlistFlagColor)
    ? (value as WatchlistFlagColor)
    : "none";
}

export function normalizeWatchlistListName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = collapseWhitespace(value).slice(0, MAX_NAME_LENGTH);
  return name || null;
}

export function normalizeWatchlistEntry(input: unknown): WatchlistEntry | null {
  if (!isRecord(input)) return null;
  const source = normalizeWatchlistSource(input.source);
  const ticker = normalizeWatchlistTicker(input.ticker);
  if (!source || !ticker) return null;
  return {
    source,
    ticker,
    note: normalizeWatchlistNote(input.note),
    flag: normalizeWatchlistFlag(input.flag),
  };
}

function normalizeEntries(input: unknown): WatchlistEntry[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const entries: WatchlistEntry[] = [];
  for (const item of input.slice(0, MAX_ENTRIES_PER_LIST)) {
    const entry = normalizeWatchlistEntry(item);
    if (!entry) continue;
    const key = watchlistEntryKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries;
}

export function createWatchlistList(
  id: string,
  name: string,
  entries: readonly ChartWatchlistEntry[] = [],
): WatchlistList {
  return {
    id,
    name: normalizeWatchlistListName(name) ?? "Watchlist",
    entries: normalizeEntries(entries),
  };
}

export function createDefaultWatchlistsState(): WatchlistsState {
  const list = createWatchlistList("list-default", "Main", DEFAULT_WATCHLIST_ENTRIES);
  return { version: 1, activeListId: list.id, lists: [list] };
}

export function normalizeWatchlistsState(input: unknown): WatchlistsState {
  if (!isRecord(input) || !Array.isArray(input.lists)) {
    return createDefaultWatchlistsState();
  }
  const seenIds = new Set<string>();
  const lists: WatchlistList[] = [];
  for (const item of input.lists.slice(0, MAX_LISTS)) {
    if (!isRecord(item)) continue;
    const name = normalizeWatchlistListName(item.name);
    if (!name) continue;
    let id = typeof item.id === "string" ? collapseWhitespace(item.id).slice(0, 64) : "";
    if (!id) id = `list-${lists.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    lists.push({ id, name, entries: normalizeEntries(item.entries) });
  }
  if (lists.length === 0) return createDefaultWatchlistsState();
  const activeListId =
    typeof input.activeListId === "string" && lists.some((list) => list.id === input.activeListId)
      ? input.activeListId
      : lists[0].id;
  return { version: 1, activeListId, lists };
}

export interface WatchlistStorageSnapshot {
  current?: unknown;
  v2?: unknown;
  legacy?: unknown;
}

export function migrateWatchlistStorage(snapshot: WatchlistStorageSnapshot): WatchlistsState {
  if (isRecord(snapshot.current) && Array.isArray(snapshot.current.lists)) {
    return normalizeWatchlistsState(snapshot.current);
  }

  const legacyInput = Array.isArray(snapshot.v2) && snapshot.v2.length > 0
    ? snapshot.v2
    : snapshot.legacy;
  const migrated = migrateWatchlistEntries(legacyInput)
    .map((entry) => normalizeWatchlistEntry(entry))
    .filter((entry): entry is WatchlistEntry => entry != null);

  if (migrated.length === 0) return createDefaultWatchlistsState();
  const list = createWatchlistList("list-default", "Main", migrated);
  return { version: 1, activeListId: list.id, lists: [list] };
}

export function activeWatchlist(state: WatchlistsState): WatchlistList {
  return state.lists.find((list) => list.id === state.activeListId) ?? state.lists[0];
}

export function watchlistEntryExists(
  list: WatchlistList,
  entry: ChartWatchlistEntry,
): boolean {
  const normalized = normalizeWatchlistEntry(entry);
  if (!normalized) return false;
  const key = watchlistEntryKey(normalized);
  return list.entries.some((item) => watchlistEntryKey(item) === key);
}

function updateList(
  state: WatchlistsState,
  listId: string,
  update: (list: WatchlistList) => WatchlistList,
): WatchlistsState {
  let changed = false;
  const lists = state.lists.map((list) => {
    if (list.id !== listId) return list;
    const next = update(list);
    if (next !== list) changed = true;
    return next;
  });
  return changed ? { ...state, lists } : state;
}

export function setActiveWatchlist(state: WatchlistsState, listId: string): WatchlistsState {
  return state.lists.some((list) => list.id === listId) && state.activeListId !== listId
    ? { ...state, activeListId: listId }
    : state;
}

export function uniqueWatchlistName(
  lists: readonly WatchlistList[],
  desired: string,
): string | null {
  const base = normalizeWatchlistListName(desired);
  if (!base) return null;
  const used = new Set(lists.map((list) => list.name.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let index = 2; index < 1_000; index += 1) {
    const suffix = ` (${index})`;
    const candidate = `${base.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return null;
}

export function addWatchlistList(
  state: WatchlistsState,
  id: string,
  name: string,
): WatchlistsState {
  const uniqueName = uniqueWatchlistName(state.lists, name);
  const cleanId = collapseWhitespace(id).slice(0, 64);
  if (!uniqueName || !cleanId || state.lists.some((list) => list.id === cleanId)) return state;
  if (state.lists.length >= MAX_LISTS) return state;
  const list = createWatchlistList(cleanId, uniqueName);
  return { ...state, activeListId: list.id, lists: [...state.lists, list] };
}

export function renameWatchlistList(
  state: WatchlistsState,
  listId: string,
  name: string,
): WatchlistsState {
  const others = state.lists.filter((list) => list.id !== listId);
  const uniqueName = uniqueWatchlistName(others, name);
  if (!uniqueName) return state;
  return updateList(state, listId, (list) =>
    list.name === uniqueName ? list : { ...list, name: uniqueName },
  );
}

export function removeWatchlistList(state: WatchlistsState, listId: string): WatchlistsState {
  if (state.lists.length <= 1 || !state.lists.some((list) => list.id === listId)) return state;
  const lists = state.lists.filter((list) => list.id !== listId);
  return {
    ...state,
    lists,
    activeListId:
      state.activeListId === listId ? lists[0].id : state.activeListId,
  };
}

export function addWatchlistEntry(
  state: WatchlistsState,
  listId: string,
  input: unknown,
): WatchlistsState {
  const entry = normalizeWatchlistEntry(input);
  if (!entry) return state;
  return updateList(state, listId, (list) => {
    if (list.entries.length >= MAX_ENTRIES_PER_LIST || watchlistEntryExists(list, entry)) {
      return list;
    }
    return { ...list, entries: [...list.entries, entry] };
  });
}

export function removeWatchlistEntry(
  state: WatchlistsState,
  listId: string,
  entryKey: string,
): WatchlistsState {
  const normalizedKey = entryKey.toUpperCase();
  return updateList(state, listId, (list) => {
    const entries = list.entries.filter((entry) => watchlistEntryKey(entry) !== normalizedKey);
    return entries.length === list.entries.length ? list : { ...list, entries };
  });
}

export function moveWatchlistEntry(
  state: WatchlistsState,
  listId: string,
  entryKey: string,
  offset: number,
): WatchlistsState {
  const normalizedKey = entryKey.toUpperCase();
  return updateList(state, listId, (list) => {
    const from = list.entries.findIndex((entry) => watchlistEntryKey(entry) === normalizedKey);
    if (from < 0) return list;
    const to = Math.max(0, Math.min(list.entries.length - 1, from + offset));
    if (to === from) return list;
    const entries = [...list.entries];
    const [entry] = entries.splice(from, 1);
    entries.splice(to, 0, entry);
    return { ...list, entries };
  });
}

export function updateWatchlistEntryDetails(
  state: WatchlistsState,
  listId: string,
  entryKey: string,
  patch: { note?: unknown; flag?: unknown },
): WatchlistsState {
  const normalizedKey = entryKey.toUpperCase();
  return updateList(state, listId, (list) => {
    let changed = false;
    const entries = list.entries.map((entry) => {
      if (watchlistEntryKey(entry) !== normalizedKey) return entry;
      const next = {
        ...entry,
        note: patch.note === undefined ? entry.note : normalizeWatchlistNote(patch.note),
        flag: patch.flag === undefined ? entry.flag : normalizeWatchlistFlag(patch.flag),
      };
      if (next.note !== entry.note || next.flag !== entry.flag) changed = true;
      return next;
    });
    return changed ? { ...list, entries } : list;
  });
}

export function allWatchlistTickers(state: WatchlistsState): string[] {
  const tickers = new Set<string>();
  for (const list of state.lists) {
    for (const entry of list.entries) tickers.add(entry.ticker.toUpperCase());
  }
  return [...tickers].sort();
}

export function serializeWatchlistsState(
  input: unknown,
  exportedAt = new Date().toISOString(),
): string {
  const state = normalizeWatchlistsState(input);
  return JSON.stringify(
    {
      format: WATCHLIST_IMPORT_FORMAT,
      version: WATCHLIST_IMPORT_VERSION,
      exportedAt,
      state,
    },
    null,
    2,
  );
}

export function watchlistExportFilename(date = new Date()): string {
  const iso = date.toISOString();
  return `tickharbor-watchlists-${iso.slice(0, 10)}-${iso
    .slice(11, 19)
    .replaceAll(":", "")}.json`;
}

export interface WatchlistImportValidation {
  ok: boolean;
  state: WatchlistsState | null;
  errors: string[];
  warnings: string[];
}

function strictEntry(input: unknown, errors: string[], position: string): WatchlistEntry | null {
  if (!isRecord(input)) {
    errors.push(`${position}:notObject`);
    return null;
  }
  const source = normalizeWatchlistSource(input.source);
  const ticker = normalizeWatchlistTicker(input.ticker);
  if (!source || !ticker) {
    errors.push(`${position}:invalidSymbol`);
    return null;
  }
  if (input.note !== undefined && typeof input.note !== "string") {
    errors.push(`${position}:invalidNote`);
    return null;
  }
  if (input.flag !== undefined && !WATCHLIST_FLAG_COLORS.includes(input.flag as WatchlistFlagColor)) {
    errors.push(`${position}:invalidFlag`);
    return null;
  }
  return {
    source,
    ticker,
    note: normalizeWatchlistNote(input.note),
    flag: normalizeWatchlistFlag(input.flag),
  };
}

function validateLists(
  rawLists: unknown,
  activeListId: unknown,
  errors: string[],
  warnings: string[],
): WatchlistsState | null {
  if (!Array.isArray(rawLists) || rawLists.length === 0) {
    errors.push("lists:missing");
    return null;
  }
  if (rawLists.length > MAX_LISTS) {
    errors.push("lists:tooMany");
    return null;
  }

  const listIds = new Set<string>();
  const listNames = new Set<string>();
  const lists: WatchlistList[] = [];

  for (const [index, rawList] of rawLists.entries()) {
    const position = `lists[${index}]`;
    if (!isRecord(rawList)) {
      errors.push(`${position}:notObject`);
      continue;
    }
    const id = typeof rawList.id === "string" ? collapseWhitespace(rawList.id).slice(0, 64) : "";
    const name = normalizeWatchlistListName(rawList.name);
    if (!id) errors.push(`${position}:invalidId`);
    if (!name) errors.push(`${position}:invalidName`);
    if (!id || !name) continue;
    if (listIds.has(id)) {
      errors.push(`${position}:duplicateId`);
      continue;
    }
    if (listNames.has(name.toLowerCase())) {
      errors.push(`${position}:duplicateName`);
      continue;
    }
    if (!Array.isArray(rawList.entries)) {
      errors.push(`${position}:entriesMissing`);
      continue;
    }
    if (rawList.entries.length > MAX_ENTRIES_PER_LIST) {
      errors.push(`${position}:tooManyEntries`);
      continue;
    }

    const entries: WatchlistEntry[] = [];
    const entryKeys = new Set<string>();
    const beforeErrorCount = errors.length;
    for (const [entryIndex, rawEntry] of rawList.entries.entries()) {
      const entry = strictEntry(rawEntry, errors, `${position}.entries[${entryIndex}]`);
      if (!entry) continue;
      const key = watchlistEntryKey(entry);
      if (entryKeys.has(key)) {
        warnings.push(`${position}.entries[${entryIndex}]:duplicate`);
        continue;
      }
      entryKeys.add(key);
      entries.push(entry);
    }
    if (errors.length !== beforeErrorCount) continue;
    listIds.add(id);
    listNames.add(name.toLowerCase());
    lists.push({ id, name, entries });
  }

  if (errors.length > 0 || lists.length === 0) {
    if (lists.length === 0 && errors.length === 0) errors.push("lists:noValidLists");
    return null;
  }

  const cleanActive =
    typeof activeListId === "string" && lists.some((list) => list.id === activeListId)
      ? activeListId
      : lists[0].id;
  if (activeListId !== undefined && cleanActive !== activeListId) {
    warnings.push("activeListId:fallback");
  }
  return { version: 1, activeListId: cleanActive, lists };
}

export function validateWatchlistImport(input: unknown): WatchlistImportValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (Array.isArray(input)) {
    warnings.push("format:legacy");
    const migrated = migrateWatchlistEntries(input);
    const entries: WatchlistEntry[] = [];
    const keys = new Set<string>();
    for (const [index, item] of migrated.entries()) {
      const entry = strictEntry(item, errors, `entries[${index}]`);
      if (!entry) continue;
      const key = watchlistEntryKey(entry);
      if (keys.has(key)) {
        warnings.push(`entries[${index}]:duplicate`);
        continue;
      }
      keys.add(key);
      entries.push(entry);
    }
    if (errors.length > 0) return { ok: false, state: null, errors, warnings };
    const list = { id: "list-imported", name: "Imported", entries };
    return {
      ok: true,
      state: { version: 1, activeListId: list.id, lists: [list] },
      errors,
      warnings,
    };
  }

  if (!isRecord(input)) {
    return { ok: false, state: null, errors: ["root:notObject"], warnings };
  }

  let stateInput: unknown = input;
  if (input.format !== undefined || input.state !== undefined) {
    if (input.format !== WATCHLIST_IMPORT_FORMAT) errors.push("format:unsupported");
    if (input.version !== WATCHLIST_IMPORT_VERSION) errors.push("version:unsupported");
    stateInput = input.state;
    if (!isRecord(stateInput)) errors.push("state:missing");
  }

  if (errors.length > 0 || !isRecord(stateInput)) {
    return { ok: false, state: null, errors, warnings };
  }

  const state = validateLists(stateInput.lists, stateInput.activeListId, errors, warnings);
  return state
    ? { ok: true, state, errors, warnings }
    : { ok: false, state: null, errors, warnings };
}


const KNOWN_WATCHLIST_SOURCES = new Set([
  "binance",
  "bybit",
  "okx",
  "bitget",
  "kraken",
  "hyperliquid",
  "synthetic",
]);
const MAX_SYMBOL_LIST_ROWS = 1_000;

function splitCsvRow(line: string): string[] | null {
  const delimiter = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  let quoteClosed = false;
  const pushField = () => {
    fields.push(current.trim());
    current = "";
    quoteClosed = false;
  };

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
          quoteClosed = true;
        }
      } else {
        current += char;
      }
      continue;
    }

    if (quoteClosed) {
      if (char === delimiter) {
        pushField();
      } else if (char !== " " && char !== "\t") {
        return null;
      }
      continue;
    }

    if (char === delimiter) {
      pushField();
    } else if (char === '"') {
      if (current.trim().length > 0) return null;
      current = "";
      quoted = true;
    } else {
      current += char;
    }
  }
  if (quoted) return null;
  pushField();
  return fields;
}

function parseSymbolListRow(line: string): WatchlistEntry | null | undefined {
  const collapsed = line.trim();
  if (!collapsed || collapsed.startsWith("#")) return null;
  const delimited = /[;,\t]/.test(collapsed);
  const parsedFields = delimited ? splitCsvRow(collapsed) : collapsed.split(/\s+/).filter(Boolean);
  if (parsedFields === null) return undefined;
  const fields = parsedFields;
  if (fields.length === 0) return null;
  // Once a row uses a delimiter, the first two structural columns must be
  // present. Otherwise trailing/leading commas would silently change meaning.
  if (delimited && (fields.length < 2 || !fields[0] || !fields[1])) return undefined;
  // Whitespace rows are only unambiguous when an explicit known source is one
  // of the first two columns; otherwise arbitrary notes cannot be told apart
  // from malformed multi-word input.
  if (
    !delimited &&
    fields.length > 1 &&
    !KNOWN_WATCHLIST_SOURCES.has(fields[0].toLowerCase()) &&
    !KNOWN_WATCHLIST_SOURCES.has(fields[1].toLowerCase())
  ) {
    return undefined;
  }

  const header = fields.map((field) => field.toLowerCase());
  if (
    (header[0] === "source" && header[1] === "ticker") ||
    (header[0] === "ticker" && header[1] === "source") ||
    header[0] === "symbol"
  ) {
    return null;
  }

  let source = "binance";
  let tickerField = fields[0];
  let note = "";
  let interpretedMultiColumn = false;
  const noteSeparator = delimited ? ", " : " ";
  if (fields.length === 1) {
    const parsed = parseWatchlistEntry(fields[0]);
    if (parsed) {
      source = parsed.source;
      tickerField = parsed.ticker;
    }
  } else {
    const first = normalizeWatchlistSource(fields[0]);
    const second = normalizeWatchlistSource(fields[1]);
    const prefixed = parseWatchlistEntry(fields[0]);
    if (first && KNOWN_WATCHLIST_SOURCES.has(first)) {
      source = first;
      tickerField = fields[1];
      note = fields.slice(2).join(noteSeparator);
      interpretedMultiColumn = true;
    } else if (second && KNOWN_WATCHLIST_SOURCES.has(second)) {
      source = second;
      tickerField = fields[0];
      note = fields.slice(2).join(noteSeparator);
      interpretedMultiColumn = true;
    } else if (prefixed) {
      source = prefixed.source;
      tickerField = prefixed.ticker;
      note = fields.slice(1).join(noteSeparator);
      interpretedMultiColumn = true;
    }
  }
  if (fields.length > 1 && !interpretedMultiColumn) return undefined;

  return normalizeWatchlistEntry({ source, ticker: tickerField, note }) ?? undefined;
}

/**
 * Parse a plain-text or CSV symbol list. Accepted rows are `BINANCE:BTCUSDT`,
 * bare `BTCUSDT` (Binance legacy default), `source,ticker[,note]`, or
 * `ticker,source[,note]`; whitespace rows require an explicit source. Duplicate
 * symbols are skipped with warnings and malformed rows are strict errors.
 */
export function parseWatchlistSymbolListText(text: string): WatchlistImportValidation {
  const errors: string[] = [];
  const warnings = ["format:symbol-list"];
  if (typeof text !== "string" || text.trim().length === 0) {
    return { ok: false, state: null, errors: ["symbolList:empty"], warnings: [] };
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > MAX_SYMBOL_LIST_ROWS) {
    return { ok: false, state: null, errors: ["symbolList:tooManyRows"], warnings: [] };
  }

  const entries: WatchlistEntry[] = [];
  const keys = new Set<string>();
  for (const [index, line] of lines.entries()) {
    const parsed = parseSymbolListRow(line);
    if (parsed == null) {
      // Comments, blank rows, and headers are structurally empty rows, not errors.
      if (parsed === null || line.startsWith("#") || /^(source|ticker|symbol)\b/i.test(line)) continue;
      errors.push(`rows[${index}]:invalidSymbol`);
      continue;
    }
    const key = watchlistEntryKey(parsed);
    if (keys.has(key)) {
      warnings.push(`rows[${index}]:duplicate`);
      continue;
    }
    keys.add(key);
    entries.push(parsed);
  }
  if (errors.length > 0) return { ok: false, state: null, errors, warnings };
  if (entries.length === 0) return { ok: false, state: null, errors: ["symbolList:noSymbols"], warnings };
  const list = { id: "list-imported", name: "Imported", entries };
  return {
    ok: true,
    state: { version: 1, activeListId: list.id, lists: [list] },
    errors,
    warnings,
  };
}

/** Parse JSON watchlist exports, falling back to plain text/CSV symbol lists. */
export function parseWatchlistAnyImport(text: string): WatchlistImportValidation {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return parseWatchlistImport(text);
  return parseWatchlistSymbolListText(text);
}

export function parseWatchlistImport(text: string): WatchlistImportValidation {
  try {
    return validateWatchlistImport(JSON.parse(text));
  } catch {
    return { ok: false, state: null, errors: ["json:invalid"], warnings: [] };
  }
}
