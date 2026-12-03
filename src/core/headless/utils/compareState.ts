import type { TerminalPeriod } from "../data/periods";
import {
  compareSeriesKey,
  normalizeCompareSource,
  normalizeCompareTicker,
} from "./compareSeries";

/**
 * Durable, declarative compare-series state.
 *
 * Only the user-owned inputs are persisted: source-aware identity, color,
 * visibility, and list order. The compare tape, anchor, realtime subscription
 * and internal projected drawing values are runtime state and are deliberately
 * absent. A restore performs a fresh validated add, so the baseline is again
 * the first common valid close for the chart it is restored onto.
 */
export const COMPARE_STATE_VERSION = 1;
export const MAX_COMPARE_SERIES = 20;
export const MAX_COMPARE_TICKER_CHARS = 64;
export const MAX_COMPARE_SOURCE_CHARS = 32;
export const MAX_COMPARE_COLOR_CHARS = 64;
export const MAX_COMPARE_PERIOD_LABEL_CHARS = 32;

const COMPARE_SOURCE_PATTERN = /^[a-z0-9_-]{1,32}$/;
const COMPARE_TICKER_PATTERN = /^[\p{L}\p{N}._:/-]{1,64}$/u;
const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/u;
const PERIOD_TYPES = new Set([
  "second",
  "minute",
  "hour",
  "day",
  "week",
  "month",
  "year",
]);

export interface CompareSeriesEntry {
  /** Canonical normalized ticker (no `@source` suffix embedded). */
  ticker: string;
  /** Canonical normalized venue/source tag when the series is source-pinned. */
  source?: string;
  /** User-assigned series color. Bounded but intentionally color-syntax agnostic. */
  color: string;
  /** Visibility flag; list order is represented by the array position. */
  visible: boolean;
}

export interface CompareSeriesContextSymbol {
  ticker: string;
  source?: string;
}

export interface CompareSeriesContextPeriod {
  span: number;
  type: TerminalPeriod["type"];
  label: string;
}

/**
 * Compare series are meaningful only for the main symbol/period they were
 * added against. Persisted snapshots therefore carry that context explicitly;
 * a layout or browser key whose context does not match the active chart is
 * inert rather than being re-anchored onto the wrong series.
 */
export interface CompareSeriesSnapshot {
  version: typeof COMPARE_STATE_VERSION;
  symbol: CompareSeriesContextSymbol;
  period: CompareSeriesContextPeriod;
  series: CompareSeriesEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every((key) => allowedKeys.has(key));
}

function validTicker(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_COMPARE_TICKER_CHARS &&
    COMPARE_TICKER_PATTERN.test(value)
  );
}

function validSource(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_COMPARE_SOURCE_CHARS &&
    COMPARE_SOURCE_PATTERN.test(value)
  );
}

function validColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= MAX_COMPARE_COLOR_CHARS &&
    !CONTROL_CHARS_PATTERN.test(value)
  );
}

function normalizeContextSymbol(input: unknown): CompareSeriesContextSymbol | null {
  if (!isRecord(input) || !hasOnlyKeys(input, ["ticker", "source"])) return null;
  const ticker = normalizeCompareTicker(typeof input.ticker === "string" ? input.ticker : "");
  if (!validTicker(ticker)) return null;
  if (input.source === undefined) return { ticker };
  const source = normalizeCompareSource(typeof input.source === "string" ? input.source : "");
  return source && validSource(source) ? { ticker, source } : null;
}

function normalizeContextPeriod(input: unknown): CompareSeriesContextPeriod | null {
  if (!isRecord(input) || !hasOnlyKeys(input, ["span", "type", "label"])) return null;
  if (
    typeof input.span !== "number" ||
    !Number.isFinite(input.span) ||
    input.span <= 0 ||
    typeof input.type !== "string" ||
    !PERIOD_TYPES.has(input.type) ||
    typeof input.label !== "string" ||
    input.label.trim().length === 0 ||
    input.label.length > MAX_COMPARE_PERIOD_LABEL_CHARS
  ) {
    return null;
  }
  return {
    span: input.span,
    type: input.type as TerminalPeriod["type"],
    label: input.label,
  };
}

/** Validate and canonicalize one durable compare entry. Strictly rejects malformed shapes. */
export function normalizeCompareSeriesEntry(input: unknown): CompareSeriesEntry | null {
  if (!isRecord(input) || !hasOnlyKeys(input, ["ticker", "source", "color", "visible"])) {
    return null;
  }
  const ticker = normalizeCompareTicker(typeof input.ticker === "string" ? input.ticker : "");
  if (!validTicker(ticker)) return null;
  let source: string | undefined;
  if (input.source !== undefined) {
    const normalizedSource = normalizeCompareSource(
      typeof input.source === "string" ? input.source : "",
    );
    if (!normalizedSource || !validSource(normalizedSource)) return null;
    source = normalizedSource;
  }
  if (!validColor(input.color) || typeof input.visible !== "boolean") return null;
  return {
    ticker,
    ...(source ? { source } : {}),
    color: input.color,
    visible: input.visible,
  };
}

/**
 * Validate an ordered compare list. Duplicate source-aware keys reject the
 * whole payload: silently dropping one side would make `BTCUSDT@binance` and
 * `BTCUSDT@bybit` order/identity ambiguous.
 */
export function normalizeCompareSeriesEntries(
  input: unknown,
  maxEntries = MAX_COMPARE_SERIES,
): CompareSeriesEntry[] | null {
  if (!Array.isArray(input) || input.length > maxEntries) return null;
  const output: CompareSeriesEntry[] = [];
  const seen = new Set<string>();
  for (const candidate of input) {
    const entry = normalizeCompareSeriesEntry(candidate);
    if (!entry) return null;
    const key = compareSeriesKey(entry.ticker, entry.source);
    if (!key || seen.has(key)) return null;
    seen.add(key);
    output.push(entry);
  }
  return output;
}

/** Validate a complete context-bound compare snapshot without copying unknown keys. */
export function normalizeCompareSeriesSnapshot(input: unknown): CompareSeriesSnapshot | null {
  if (!isRecord(input) || !hasOnlyKeys(input, ["version", "symbol", "period", "series"])) {
    return null;
  }
  if (input.version !== COMPARE_STATE_VERSION) return null;
  const symbol = normalizeContextSymbol(input.symbol);
  const period = normalizeContextPeriod(input.period);
  const series = normalizeCompareSeriesEntries(input.series);
  if (!symbol || !period || !series) return null;
  return { version: COMPARE_STATE_VERSION, symbol, period, series };
}

/** Build the canonical context-bound snapshot written to storage/layouts. */
export function createCompareSeriesSnapshot(
  symbol: { ticker?: unknown; source?: unknown } | null | undefined,
  period: TerminalPeriod | null | undefined,
  series: readonly CompareSeriesEntry[],
): CompareSeriesSnapshot | null {
  return normalizeCompareSeriesSnapshot({
    version: COMPARE_STATE_VERSION,
    symbol: {
      ticker: symbol?.ticker,
      ...(typeof symbol?.source === "string" ? { source: symbol.source } : {}),
    },
    period: period
      ? { span: period.span, type: period.type, label: period.label }
      : null,
    series,
  });
}

/** Whether a snapshot belongs to the active main symbol/period. */
export function compareSeriesSnapshotMatches(
  snapshot: CompareSeriesSnapshot,
  symbol: { ticker?: unknown; source?: unknown } | null | undefined,
  period: TerminalPeriod | null | undefined,
): boolean {
  const currentSymbol = normalizeContextSymbol({
    ticker: symbol?.ticker,
    ...(typeof symbol?.source === "string" ? { source: symbol.source } : {}),
  });
  const currentPeriod = normalizeContextPeriod(
    period ? { span: period.span, type: period.type, label: period.label } : null,
  );
  if (!currentSymbol || !currentPeriod) return false;
  return (
    snapshot.symbol.ticker === currentSymbol.ticker &&
    snapshot.symbol.source === currentSymbol.source &&
    snapshot.period.span === currentPeriod.span &&
    snapshot.period.type === currentPeriod.type &&
    snapshot.period.label === currentPeriod.label
  );
}

/** Strip runtime fields (key/base price) from the public compare list for persistence. */
export function compareSeriesEntriesFromSymbols(
  symbols: readonly {
    ticker: string;
    source?: string;
    color: string;
    visible: boolean;
  }[],
): CompareSeriesEntry[] {
  return symbols.map((symbol) => ({
    ticker: symbol.ticker,
    ...(symbol.source ? { source: symbol.source } : {}),
    color: symbol.color,
    visible: symbol.visible,
  }));
}
