import type { KLineData } from "klinecharts";

/** Prefix of the internal indicator template names backing compare series. */
export const COMPARE_INDICATOR_PREFIX = "__cmp_";

/**
 * Whether an indicator name belongs to a compare-series overlay. Compare
 * indicators are internal display plumbing owned by the compare feature —
 * like the chart-type renderer, they must not be treated as user indicators
 * by layout serialization, exports-as-user-data, or pane controls.
 */
export function isCompareIndicatorName(name: unknown): boolean {
  return typeof name === "string" && name.startsWith(COMPARE_INDICATOR_PREFIX);
}

/**
 * Pure compare-series math and identity helpers.
 *
 * A compare series overlays another symbol on the main chart by normalizing
 * both series to a shared anchor bar — the first bar where BOTH the main
 * chart and the compare symbol have a valid close. Everything user-visible
 * (drawn projection, tooltip percent, Data Window values, export columns)
 * derives from this one anchor, so all surfaces stay consistent:
 *
 *   projected value = mainBase * (compareClose / compareBase)  (drawing only)
 *   percent change  = (compareClose - compareBase) / compareBase * 100
 *
 * The projected value is an internal drawing device expressed in the MAIN
 * symbol's price domain so the overlay shares the candle y-axis. It must
 * never be exported or shown as data — use the percent change and the raw
 * compare close instead.
 */

export interface CompareAnchor {
  /** Timestamp of the shared anchor bar. */
  timestamp: number;
  /** Compare-symbol close at the anchor bar (the percent-scale baseline). */
  compareBase: number;
  /** Main-symbol close at the anchor bar (projection baseline). */
  mainBase: number;
}

export interface CompareBarResult {
  /** Internal projected drawing price — never export or display as data. */
  value: number | null;
  /** Percent change of the compare close from the anchor baseline. */
  pct: number | null;
  /** Raw compare-symbol close (real market data, safe to export/display). */
  close: number | null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Canonical compare ticker: trimmed, upper-cased. */
export function normalizeCompareTicker(ticker: string | null | undefined): string {
  return typeof ticker === "string" ? ticker.trim().toUpperCase() : "";
}

/** Canonical compare source tag: trimmed, lower-cased, `undefined` when absent. */
export function normalizeCompareSource(
  source: string | null | undefined,
): string | undefined {
  if (typeof source !== "string") return undefined;
  const trimmed = source.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Source-aware series identity. Two comparisons of the same ticker on
 * different venues (e.g. `BTCUSDT@binance` vs `BTCUSDT@bybit`) are distinct
 * series, while a bare ticker stays backwards compatible with the pre-source
 * identity (the key IS the normalized ticker when no source is given).
 */
export function compareSeriesKey(
  ticker: string | null | undefined,
  source?: string | null,
): string {
  const normalizedTicker = normalizeCompareTicker(ticker);
  if (!normalizedTicker) return "";
  const normalizedSource = normalizeCompareSource(source);
  return normalizedSource ? `${normalizedTicker}@${normalizedSource}` : normalizedTicker;
}

/** Split a series key back into its ticker/source parts. */
export function parseCompareSeriesKey(key: string): {
  ticker: string;
  source?: string;
} {
  const at = key.indexOf("@");
  if (at < 0) return { ticker: key };
  return { ticker: key.slice(0, at), source: key.slice(at + 1) || undefined };
}

/**
 * Parse free-form user input into a ticker/source pair. Accepts `TICKER`,
 * `TICKER@source` and `source:TICKER` spellings; unrecognized separators are
 * left in the ticker so the datafeed sees exactly what the user typed.
 */
export function parseCompareInput(input: string): {
  ticker: string;
  source?: string;
} {
  const trimmed = typeof input === "string" ? input.trim() : "";
  if (!trimmed) return { ticker: "" };
  const at = trimmed.indexOf("@");
  if (at > 0) {
    return {
      ticker: normalizeCompareTicker(trimmed.slice(0, at)),
      source: normalizeCompareSource(trimmed.slice(at + 1)),
    };
  }
  const colon = trimmed.indexOf(":");
  if (colon > 0) {
    return {
      ticker: normalizeCompareTicker(trimmed.slice(colon + 1)),
      source: normalizeCompareSource(trimmed.slice(0, colon)),
    };
  }
  return { ticker: normalizeCompareTicker(trimmed) };
}

/** Display label: bare ticker, or `TICKER@source` when source-aware. */
export function compareDisplayName(
  ticker: string,
  source?: string | null,
): string {
  const normalizedSource = normalizeCompareSource(source);
  return normalizedSource
    ? `${normalizeCompareTicker(ticker)}@${normalizedSource}`
    : normalizeCompareTicker(ticker);
}

/**
 * Whether adding `ticker`/`source` would compare the main chart symbol with
 * itself. Self-comparison is a flat zero line at best and a misleading
 * duplicate at worst, so it is rejected — EXCEPT across venues: comparing
 * `BTCUSDT@binance` with the main `BTCUSDT@bybit` chart is a real cross-venue
 * comparison. Because the datafeed registry routes untagged symbols to its
 * first source, a same-ticker pair where EITHER side lacks a source tag
 * would almost certainly resolve to the same venue and is treated as
 * self-comparison too.
 */
export function isSelfComparison(
  ticker: string | null | undefined,
  source: string | null | undefined,
  mainTicker: string | null | undefined,
  mainSource?: string | null,
): boolean {
  const normalizedTicker = normalizeCompareTicker(ticker);
  const normalizedMain = normalizeCompareTicker(mainTicker);
  if (!normalizedTicker || !normalizedMain || normalizedTicker !== normalizedMain) {
    return false;
  }
  const compareSource = normalizeCompareSource(source);
  const primarySource = normalizeCompareSource(mainSource);
  if (compareSource && primarySource) {
    return compareSource === primarySource;
  }
  return true;
}

/**
 * Find the shared anchor bar: the first main-series bar whose timestamp has a
 * valid compare close. Both closes must be finite and the compare close must
 * be non-zero (it becomes the percent-scale divisor). Bars with malformed
 * compare data (missing, NaN, zero close) are skipped rather than aborting
 * the whole comparison — one bad print must not poison the series.
 */
export function findCompareAnchor(
  mainDataList: readonly Pick<KLineData, "timestamp" | "close">[],
  compareMap: ReadonlyMap<number, number>,
): CompareAnchor | null {
  for (const bar of mainDataList) {
    if (!isFiniteNumber(bar?.timestamp) || !isFiniteNumber(bar.close)) continue;
    const close = compareMap.get(bar.timestamp);
    if (!isFiniteNumber(close) || close === 0) continue;
    return { timestamp: bar.timestamp, compareBase: close, mainBase: bar.close };
  }
  return null;
}

/** Percent change of `close` from the anchor baseline, null for malformed input. */
export function comparePercentChange(
  close: number | null | undefined,
  base: number | null | undefined,
): number | null {
  if (!isFiniteNumber(close) || !isFiniteNumber(base) || base === 0) return null;
  return ((close - base) / base) * 100;
}

/**
 * Project a compare close onto the main symbol's price scale relative to the
 * anchor. INTERNAL drawing device only — the result is a synthetic price in
 * the main symbol's domain and must not be exported or displayed as data.
 */
export function projectCompareClose(
  close: number | null | undefined,
  compareBase: number | null | undefined,
  mainBase: number | null | undefined,
): number | null {
  if (
    !isFiniteNumber(close) ||
    !isFiniteNumber(compareBase) ||
    compareBase === 0 ||
    !isFiniteNumber(mainBase)
  ) {
    return null;
  }
  return mainBase * (close / compareBase);
}

/**
 * Compute the per-bar compare series over the main chart's bars.
 *
 * Carry-forward semantics mirror the registered indicator's `calc`:
 * - bars before the first compare coverage yield nulls (no fabricated data),
 * - bars inside/after coverage repeat the last known values when the compare
 *   tape has no print at that exact timestamp, so the overlay line does not
 *   visually break on the realtime right edge.
 *
 * The percent baseline never moves: every bar is measured against the anchor
 * captured when the series was added, no matter how far the chart is
 * scrolled or extended afterwards.
 */
export function buildCompareSeriesResults(
  dataList: readonly Pick<KLineData, "timestamp">[],
  compareMap: ReadonlyMap<number, number>,
  anchor: CompareAnchor,
): CompareBarResult[] {
  const { compareBase, mainBase } = anchor;
  let lastValue: number | null = null;
  let lastPct: number | null = null;
  let lastClose: number | null = null;
  return dataList.map((bar) => {
    const raw = isFiniteNumber(bar?.timestamp)
      ? compareMap.get(bar.timestamp)
      : undefined;
    if (isFiniteNumber(raw)) {
      lastValue = projectCompareClose(raw, compareBase, mainBase);
      lastPct = comparePercentChange(raw, compareBase);
      lastClose = raw;
    }
    return { value: lastValue, pct: lastPct, close: lastClose };
  });
}
