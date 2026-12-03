import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  type RefObject,
} from "react";
import { registerIndicator } from "klinecharts";
import type {
  Chart,
  KLineData,
  IndicatorCreateTooltipDataSourceParams,
  IndicatorTooltipData,
} from "klinecharts";
import {
  buildCompareSeriesResults,
  compareDisplayName,
  compareSeriesKey,
  COMPARE_INDICATOR_PREFIX,
  findCompareAnchor,
  isSelfComparison,
  normalizeCompareSource,
  normalizeCompareTicker,
  type CompareAnchor,
} from "../utils/compareSeries";
import {
  compareSeriesEntriesFromSymbols,
  compareSeriesSnapshotMatches,
  createCompareSeriesSnapshot,
  normalizeCompareSeriesEntries,
  normalizeCompareSeriesSnapshot,
  type CompareSeriesEntry,
  type CompareSeriesSnapshot,
} from "../utils/compareState";
import { createSharedState } from "./sharedState";
import { releaseCompareSeriesRuntimeRecord } from "./compareRuntimeRelease";
import type {
  AddCompareSymbolOptions,
  CompareSymbol,
  Datafeed,
  KlinechartsUIState,
  SharedState,
} from "./types";
import type { TerminalPeriod } from "../data/periods";
import type { ResolvedStorage } from "../storage";

const DEFAULT_COLORS = [
  "#2196f3",
  "#ff9800",
  "#4caf50",
  "#e91e63",
  "#9c27b0",
  "#00bcd4",
  "#ff5722",
  "#8bc34a",
];

/** Minimum interval between forced realtime recalculations. */
const REALTIME_RECALC_MS = 300;

interface CompareSeriesRecord {
  key: string;
  ticker: string;
  source?: string;
  color: string;
  pricePrecision: number;
  indicatorName: string;
  compareMap: Map<number, number>;
  anchor: CompareAnchor;
  symbolInfo: {
    ticker: string;
    pricePrecision: number;
    volumePrecision: number;
    source?: string;
  };
  period: TerminalPeriod;
  feed: Datafeed;
  chart: Chart;
  subscribed: boolean;
  recalcNonce: number;
}


export interface CompareRuntimeApi {
  compareStore: SharedState<CompareSymbol[]>;
  addCompareSymbol: (
    ticker: string,
    colorOrOptions?: string | AddCompareSymbolOptions,
  ) => Promise<boolean>;
  removeCompareSymbol: (key: string) => void;
  toggleCompareSymbol: (key: string) => void;
  moveCompareSymbol: (key: string, direction: "up" | "down") => void;
  clearCompareSeries: () => void;
  replaceCompareSeries: (entries: CompareSeriesEntry[]) => void;
  getCompareSeriesSnapshot: () => CompareSeriesSnapshot | null;
}

interface UseCompareRuntimeParams {
  /** Reactive state for effect scheduling. */
  state: KlinechartsUIState;
  /** Provider-fresh state for async continuations (enhancedDispatch keeps it current). */
  stateRef: RefObject<KlinechartsUIState>;
  datafeed: Datafeed;
  storage: ResolvedStorage | null;
}

interface InternalAddOptions {
  visible?: boolean;
  persist?: boolean;
  restorationGen?: number;
}

function samePeriod(
  a: Pick<TerminalPeriod, "span" | "type" | "label"> | null | undefined,
  b: Pick<TerminalPeriod, "span" | "type" | "label"> | null | undefined,
): boolean {
  return (
    !!a &&
    !!b &&
    a.span === b.span &&
    a.type === b.type &&
    (a.label ?? "") === (b.label ?? "")
  );
}

function sameSymbolContext(
  a: { ticker?: unknown; source?: unknown } | null | undefined,
  b: { ticker?: unknown; source?: unknown } | null | undefined,
): boolean {
  return (
    normalizeCompareTicker(typeof a?.ticker === "string" ? a.ticker : "") ===
      normalizeCompareTicker(typeof b?.ticker === "string" ? b.ticker : "") &&
    normalizeCompareSource(typeof a?.source === "string" ? a.source : undefined) ===
      normalizeCompareSource(typeof b?.source === "string" ? b.source : undefined)
  );
}

function contextKey(
  symbol: { ticker?: unknown; source?: unknown } | null | undefined,
  period: Pick<TerminalPeriod, "span" | "type" | "label"> | null | undefined,
): string {
  const ticker = normalizeCompareTicker(typeof symbol?.ticker === "string" ? symbol.ticker : "");
  if (!ticker || !period) return "";
  const source = normalizeCompareSource(typeof symbol?.source === "string" ? symbol.source : undefined) ?? "";
  return `${ticker}|${source}|${period.span}|${period.type}|${period.label ?? ""}`;
}

/**
 * Provider-owned compare runtime.
 *
 * This is intentionally not hook-local state: comparisons create indicators,
 * fetch history and hold realtime subscriptions, so two mounted useCompare()
 * consumers must never become two independent owners. The provider creates one
 * runtime and every public hook instance shares it. The runtime also owns the
 * durable declarative snapshot (identity/color/visibility/order only); tapes,
 * anchors, projections and subscriptions are rebuilt live after every restore.
 */
export function useCompareRuntime({
  state,
  stateRef,
  datafeed,
  storage,
}: UseCompareRuntimeParams): CompareRuntimeApi {
  const compareStore = useMemo(
    () => createSharedState<CompareSymbol[]>([]),
    [],
  );
  const seriesRef = useRef<Map<string, CompareSeriesRecord>>(new Map());
  const pendingRef = useRef<Map<string, number>>(new Map());
  const pendingGenRef = useRef(0);
  const recalcTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const datafeedRef = useRef(datafeed);
  const chartRef = useRef<Chart | null>(state.chart);
  const restorationGenRef = useRef(0);
  const attemptedRestoreKeysRef = useRef<Set<string>>(new Set());
  const instanceSalt = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    datafeedRef.current = datafeed;
  }, [datafeed]);

  useEffect(() => {
    chartRef.current = state.chart;
  }, [state.chart]);

  const invalidateRestorations = useCallback(() => {
    restorationGenRef.current += 1;
  }, []);

  const clearPersistedCompare = useCallback(() => {
    if (!storage || !storage.persists("compare")) return;
    try {
      storage.adapter.removeItem(storage.key("compare"));
    } catch {
      // adapter failure is non-fatal
    }
  }, [storage]);

  const persistEntries = useCallback(
    (entries: CompareSeriesEntry[]) => {
      if (!storage || !storage.persists("compare")) return;
      if (entries.length === 0) {
        clearPersistedCompare();
        return;
      }
      const current = stateRef.current;
      const snapshot = createCompareSeriesSnapshot(current.symbol, current.period, entries);
      if (!snapshot) {
        clearPersistedCompare();
        return;
      }
      try {
        storage.adapter.setItem(storage.key("compare"), JSON.stringify(snapshot));
      } catch {
        // quota/private-mode/backend failure must not break series management
      }
    },
    [storage, stateRef, clearPersistedCompare],
  );

  const persistCurrentStore = useCallback(() => {
    persistEntries(compareSeriesEntriesFromSymbols(compareStore.get()));
  }, [compareStore, persistEntries]);

  const releaseSeries = useCallback((record: CompareSeriesRecord) => {
    releaseCompareSeriesRuntimeRecord(record, recalcTimersRef.current);
  }, []);

  const releaseAllSeries = useCallback(() => {
    pendingRef.current.clear();
    seriesRef.current.forEach((record) => releaseSeries(record));
    seriesRef.current.clear();
  }, [releaseSeries]);

  const addSeriesInternal = useCallback(
    async (
      rawTicker: string,
      colorOrOptions?: string | AddCompareSymbolOptions,
      internal: InternalAddOptions = {},
    ): Promise<boolean> => {
      const currentAtStart = stateRef.current;
      const chart = currentAtStart.chart;
      const feed = datafeedRef.current;
      if (!chart || !feed) return false;
      const options: AddCompareSymbolOptions =
        typeof colorOrOptions === "string"
          ? { color: colorOrOptions }
          : (colorOrOptions ?? {});
      const ticker = normalizeCompareTicker(rawTicker);
      if (!ticker) return false;

      const mainDataList = chart.getDataList();
      if (!mainDataList || mainDataList.length === 0) return false;

      // Resolve the venue: an explicit source wins; otherwise an exact-match
      // symbol search pins the series to the venue that actually lists the
      // ticker (and yields its real price precision). The resolved source is
      // what gets persisted, making the durable entry deterministic.
      let source = normalizeCompareSource(options.source);
      let pricePrecision = currentAtStart.symbol?.pricePrecision ?? 2;
      let volumePrecision = currentAtStart.symbol?.volumePrecision ?? 8;
      if (!source && typeof feed.searchSymbols === "function") {
        try {
          const matches = await feed.searchSymbols(ticker);
          const exact = matches.find(
            (item) => normalizeCompareTicker(item.ticker) === ticker,
          );
          if (exact) {
            source = normalizeCompareSource(exact.source as string | undefined);
            if (
              typeof exact.pricePrecision === "number" &&
              Number.isFinite(exact.pricePrecision)
            ) {
              pricePrecision = exact.pricePrecision;
            }
            if (
              typeof exact.volumePrecision === "number" &&
              Number.isFinite(exact.volumePrecision)
            ) {
              volumePrecision = exact.volumePrecision;
            }
          }
        } catch {
          // search is best-effort — the bare-ticker fallback still works
        }
      }

      const key = compareSeriesKey(ticker, source);
      if (!key) return false;
      if (seriesRef.current.has(key) || pendingRef.current.has(key)) return false;

      if (
        isSelfComparison(
          ticker,
          source,
          currentAtStart.symbol?.ticker,
          currentAtStart.symbol?.source as string | undefined,
        )
      ) {
        return false;
      }

      const usedColors = new Set(compareStore.get().map((s) => s.color));
      const assignedColor =
        options.color ??
        DEFAULT_COLORS.find((color) => !usedColors.has(color)) ??
        DEFAULT_COLORS[compareStore.get().length % DEFAULT_COLORS.length];

      const from = mainDataList[0].timestamp;
      // `to` is EXCLUSIVE in the datafeed contract — extending it one
      // millisecond past the last main bar includes the currently-forming
      // compare candle.
      const to = mainDataList[mainDataList.length - 1].timestamp + 1;
      const period = currentAtStart.period;
      const symbolInfo = {
        ticker,
        pricePrecision,
        volumePrecision,
        ...(source ? { source } : {}),
      };

      const pendingGen = ++pendingGenRef.current;
      pendingRef.current.set(key, pendingGen);
      let compareData: Awaited<ReturnType<Datafeed["getHistoryKLineData"]>>;
      try {
        compareData = await feed.getHistoryKLineData(
          symbolInfo as never,
          period,
          from,
          to,
        );
      } catch {
        if (pendingRef.current.get(key) === pendingGen) pendingRef.current.delete(key);
        return false;
      }

      const stalePending = pendingRef.current.get(key) !== pendingGen;
      if (stalePending) return false;
      const now = stateRef.current;
      const sameContext =
        now.chart === chart &&
        samePeriod(now.period, period) &&
        sameSymbolContext(now.symbol, currentAtStart.symbol) &&
        datafeedRef.current === feed;
      const restorationCancelled =
        internal.restorationGen !== undefined &&
        internal.restorationGen !== restorationGenRef.current;
      pendingRef.current.delete(key);
      if (!sameContext || restorationCancelled) return false;

      if (!compareData || compareData.length === 0) return false;

      const compareMap = new Map<number, number>();
      for (const bar of compareData) {
        if (
          typeof bar?.timestamp === "number" &&
          Number.isFinite(bar.timestamp) &&
          typeof bar?.close === "number" &&
          Number.isFinite(bar.close)
        ) {
          compareMap.set(bar.timestamp, bar.close);
        }
      }

      // Every restore is a fresh validated add: the baseline is the first bar
      // where BOTH the active main chart and the compare tape have valid closes.
      const anchor = findCompareAnchor(chart.getDataList(), compareMap);
      if (!anchor) return false;

      const display = compareDisplayName(ticker, source);
      const indicatorName = `${COMPARE_INDICATOR_PREFIX}${instanceSalt}_${key}`;
      const visible = internal.visible ?? true;

      const record: CompareSeriesRecord = {
        key,
        ticker,
        ...(source ? { source } : {}),
        color: assignedColor,
        pricePrecision,
        indicatorName,
        compareMap,
        anchor,
        symbolInfo,
        period,
        feed,
        chart,
        subscribed: false,
        recalcNonce: 0,
      };

      registerIndicator({
        name: indicatorName,
        shortName: display,
        series: "price",
        figures: [
          {
            key: "value",
            title: `${display}: `,
            type: "line",
            styles: () => ({ color: assignedColor }),
          },
        ] as never,
        calc: (dataList: KLineData[]) =>
          buildCompareSeriesResults(dataList, compareMap, anchor),
        // The drawn `value` is an artificial projection in the main symbol's
        // domain. Tooltip surfaces expose only raw compare close + percent change.
        createTooltipDataSource: (
          params: IndicatorCreateTooltipDataSourceParams<{
            value: number | null;
            pct: number | null;
            close: number | null;
          }>,
        ): IndicatorTooltipData => {
          const { indicator, crosshair } = params;
          const data =
            indicator.result[crosshair.dataIndex ?? -1] ??
            ({} as { value: number | null; pct: number | null; close: number | null });
          const close = data.close;
          const pct = data.pct;
          const closeText =
            close == null || !Number.isFinite(close)
              ? "n/a"
              : close.toFixed(pricePrecision);
          const pctText =
            pct == null || !Number.isFinite(pct)
              ? "n/a"
              : `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`;
          return {
            name: display,
            calcParamsText: "",
            features: [],
            legends: [
              {
                title: { text: `${display}: `, color: assignedColor },
                value: { text: closeText, color: assignedColor },
              },
              {
                title: { text: `${display} %: `, color: assignedColor },
                value: { text: pctText, color: assignedColor },
              },
            ],
          };
        },
      });

      try {
        chart.createIndicator(
          {
            name: indicatorName,
            paneId: "candle_pane",
            zLevel: compareStore.get().length,
            visible,
          } as never,
          true,
        );
      } catch {
        return false;
      }

      seriesRef.current.set(key, record);

      // One realtime subscription per live compare series. It is released by
      // remove/clear/chart replacement/provider unmount, never by hook consumers.
      try {
        feed.subscribe(symbolInfo as never, period, (bar: KLineData) => {
          if (!seriesRef.current.has(key)) return;
          if (
            typeof bar?.timestamp !== "number" ||
            !Number.isFinite(bar.timestamp) ||
            typeof bar?.close !== "number" ||
            !Number.isFinite(bar.close)
          ) {
            return;
          }
          compareMap.set(bar.timestamp, bar.close);
          if (recalcTimersRef.current.has(key)) return;
          const timer = setTimeout(() => {
            recalcTimersRef.current.delete(key);
            const current = seriesRef.current.get(key);
            const liveChart = chartRef.current;
            if (!current || !liveChart || liveChart !== current.chart) return;
            current.recalcNonce += 1;
            try {
              liveChart.overrideIndicator({
                name: current.indicatorName,
                calcParams: [current.recalcNonce],
              } as never);
            } catch {
              // indicator may have been removed concurrently
            }
          }, REALTIME_RECALC_MS);
          recalcTimersRef.current.set(key, timer);
        });
        record.subscribed = true;
      } catch {
        // A feed without realtime support still gets the historical overlay.
      }

      const nextSymbols = [
        ...compareStore.get(),
        {
          key,
          ticker,
          ...(source ? { source } : {}),
          basePrice: anchor.compareBase,
          color: assignedColor,
          visible,
        },
      ];
      compareStore.set(nextSymbols);
      if (internal.persist !== false) {
        persistEntries(compareSeriesEntriesFromSymbols(nextSymbols));
      }
      return true;
    },
    [compareStore, instanceSalt, persistEntries, stateRef],
  );

  const addCompareSymbol = useCallback(
    (ticker: string, colorOrOptions?: string | AddCompareSymbolOptions) => {
      // A user mutation supersedes any layout/boot restoration still in flight.
      invalidateRestorations();
      return addSeriesInternal(ticker, colorOrOptions);
    },
    [addSeriesInternal, invalidateRestorations],
  );

  const resolveKey = useCallback(
    (input: string): string | null => {
      const exact = input.trim();
      if (seriesRef.current.has(exact) || pendingRef.current.has(exact)) return exact;
      const ticker = normalizeCompareTicker(input);
      if (!ticker) return null;
      const matches = compareStore.get().filter((symbol) => symbol.ticker === ticker);
      return matches.length === 1 ? matches[0].key : null;
    },
    [compareStore],
  );

  const removeCompareSymbol = useCallback(
    (input: string) => {
      invalidateRestorations();
      const key = resolveKey(input) ?? input.trim();
      pendingRef.current.delete(key);
      const record = seriesRef.current.get(key);
      if (record) {
        releaseSeries(record);
        seriesRef.current.delete(key);
      }
      compareStore.set(compareStore.get().filter((symbol) => symbol.key !== key));
      persistCurrentStore();
    },
    [compareStore, invalidateRestorations, persistCurrentStore, releaseSeries, resolveKey],
  );

  const toggleCompareSymbol = useCallback(
    (input: string) => {
      invalidateRestorations();
      const key = resolveKey(input);
      if (!key) return;
      const record = seriesRef.current.get(key);
      if (!record) return;
      const symbol = compareStore.get().find((entry) => entry.key === key);
      if (!symbol) return;
      const nextVisible = !symbol.visible;
      try {
        record.chart.overrideIndicator({
          name: record.indicatorName,
          visible: nextVisible,
        } as never);
      } catch {
        // still flip the declarative state; restore rebuilds the indicator later
      }
      compareStore.set(
        compareStore.get().map((entry) =>
          entry.key === key ? { ...entry, visible: nextVisible } : entry,
        ),
      );
      persistCurrentStore();
    },
    [compareStore, invalidateRestorations, persistCurrentStore, resolveKey],
  );

  const moveCompareSymbol = useCallback(
    (input: string, direction: "up" | "down") => {
      invalidateRestorations();
      const key = resolveKey(input);
      if (!key) return;
      const list = compareStore.get();
      const index = list.findIndex((symbol) => symbol.key === key);
      if (index < 0) return;
      const target = direction === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= list.length) return;

      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      // Ascending z-levels keep pane stacking, crosshair legend order, export
      // column order and persisted array order identical.
      next.forEach((entry, position) => {
        const record = seriesRef.current.get(entry.key);
        if (!record) return;
        try {
          record.chart.overrideIndicator({
            name: record.indicatorName,
            zLevel: position,
          } as never);
        } catch {
          // indicator may already be removed
        }
      });
      compareStore.set(next);
      persistCurrentStore();
    },
    [compareStore, invalidateRestorations, persistCurrentStore, resolveKey],
  );

  const clearRuntimeSeries = useCallback(
    (clearDesired: boolean) => {
      releaseAllSeries();
      if (clearDesired) compareStore.set([]);
    },
    [compareStore, releaseAllSeries],
  );

  const clearCompareSeries = useCallback(() => {
    invalidateRestorations();
    clearRuntimeSeries(true);
    clearPersistedCompare();
  }, [clearRuntimeSeries, clearPersistedCompare, invalidateRestorations]);

  const restoreEntries = useCallback(
    (entries: CompareSeriesEntry[]) => {
      const restorationGen = ++restorationGenRef.current;
      clearRuntimeSeries(true);
      if (entries.length === 0) {
        clearPersistedCompare();
        return;
      }
      void (async () => {
        for (const entry of entries) {
          if (restorationGen !== restorationGenRef.current) return;
          await addSeriesInternal(
            entry.ticker,
            {
              color: entry.color,
              ...(entry.source ? { source: entry.source } : {}),
            },
            {
              visible: entry.visible,
              persist: false,
              restorationGen,
            },
          );
        }
        if (restorationGen !== restorationGenRef.current) return;
        // The persisted mirror is honest live state: entries whose tapes could
        // not be fetched/re-anchored during this restore are not written back
        // as if they were active.
        persistCurrentStore();
      })();
    },
    [addSeriesInternal, clearPersistedCompare, clearRuntimeSeries, persistCurrentStore],
  );

  const replaceCompareSeries = useCallback(
    (entries: CompareSeriesEntry[]) => {
      // Context validation belongs to the caller (layouts carry their own
      // symbol/period context); runtime input is nevertheless shape-validated
      // because layout/storage data crosses the boundary as unknown objects.
      const normalized = normalizeCompareSeriesEntries(entries);
      if (!normalized) return;
      restoreEntries(normalized);
    },
    [restoreEntries],
  );

  const getCompareSeriesSnapshot = useCallback(() => {
    const current = stateRef.current;
    return createCompareSeriesSnapshot(
      current.symbol,
      current.period,
      compareSeriesEntriesFromSymbols(compareStore.get()),
    );
  }, [compareStore, stateRef]);

  // Symbol/period changes intentionally invalidate comparisons. The anchor and
  // projection are specific to the old main tape; keeping or re-anchoring them
  // silently would violate the compare semantics. This effect skips the initial
  // mount so it cannot race the boot restore effect below.
  const activeContextKey = contextKey(state.symbol, state.period);
  const previousContextKeyRef = useRef(activeContextKey);
  useEffect(() => {
    if (previousContextKeyRef.current === activeContextKey) return;
    previousContextKeyRef.current = activeContextKey;
    invalidateRestorations();
    clearRuntimeSeries(true);
    clearPersistedCompare();
  }, [activeContextKey, clearRuntimeSeries, clearPersistedCompare, invalidateRestorations]);

  // A chart-instance replacement invalidates every indicator instance and every
  // pending fetch, but NOT the declarative desired list: when the replacement
  // chart finishes loading, the same live list is rebuilt below. This is the
  // key anti-zombie ordering — runtime objects never migrate across charts.
  const previousChartRef = useRef<Chart | null>(state.chart);
  useEffect(() => {
    if (previousChartRef.current === state.chart) return;
    previousChartRef.current = state.chart;
    invalidateRestorations();
    pendingRef.current.clear();
    seriesRef.current.forEach((record) => releaseSeries(record));
    seriesRef.current.clear();
    attemptedRestoreKeysRef.current.clear();
  }, [state.chart, invalidateRestorations, releaseSeries]);

  // Boot/reload restoration. The runtime is provider-owned, so restoration does
  // not depend on the Compare dialog ever being mounted. It waits for the main
  // series to finish loading because a compare anchor cannot be computed before
  // the shared bars exist.
  useEffect(() => {
    const chart = state.chart;
    if (!chart || state.isLoading) return;
    let mainLength = 0;
    try {
      mainLength = chart.getDataList().length;
    } catch {
      return;
    }
    if (mainLength === 0) return;

    const desired = compareSeriesEntriesFromSymbols(compareStore.get());
    if (desired.length > 0) {
      // Chart replacement path: rebuild the exact live declarative list. The
      // pending guard makes a loading-state re-entry idempotent.
      if (seriesRef.current.size === 0 && pendingRef.current.size === 0) {
        restoreEntries(desired);
      }
      return;
    }

    if (!storage || !storage.persists("compare")) return;
    const key = contextKey(state.symbol, state.period);
    if (!key || attemptedRestoreKeysRef.current.has(key)) return;
    attemptedRestoreKeysRef.current.add(key);

    let parsed: unknown;
    try {
      const raw = storage.adapter.getItem(storage.key("compare"));
      if (!raw) return;
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const snapshot = normalizeCompareSeriesSnapshot(parsed);
    // Malformed or context-mismatched state is inert. It is never partially
    // instantiated, so a hand-edited/corrupt key cannot strand zombie overlays.
    if (!snapshot || !compareSeriesSnapshotMatches(snapshot, state.symbol, state.period)) {
      return;
    }
    if (snapshot.series.length > 0) restoreEntries(snapshot.series);
  }, [
    state.chart,
    state.isLoading,
    state.symbol,
    state.period,
    compareStore,
    storage,
    restoreEntries,
  ]);

  // Release every realtime subscription when the provider itself unmounts.
  // The declarative persisted snapshot deliberately survives navigation/reload.
  useEffect(() => {
    const series = seriesRef.current;
    const pending = pendingRef.current;
    const timers = recalcTimersRef.current;
    return () => {
      restorationGenRef.current += 1;
      pending.clear();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      series.forEach((record) => releaseSeries(record));
      series.clear();
    };
  }, [releaseSeries]);

  return {
    compareStore,
    addCompareSymbol,
    removeCompareSymbol,
    toggleCompareSymbol,
    moveCompareSymbol,
    clearCompareSeries,
    replaceCompareSeries,
    getCompareSeriesSnapshot,
  };
}
