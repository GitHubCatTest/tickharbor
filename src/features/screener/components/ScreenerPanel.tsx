import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Columns3,
  FileDown,
  Filter,
  FlaskConical,
  LayoutGrid,
  RefreshCw,
  Search,
  Settings2,
  Table2,
  Timer,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import { useKlinechartsUI, useSymbolSearch } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { watchlistEntryKey } from "@/features/chart/utils/chart-symbol-url";
import { activeWatchlist } from "@/features/watchlist/watchlist-utils";
import { useWatchlists } from "@/features/watchlist/use-watchlists";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip";
import { cn } from "@/lib/utils";
import { LIVE_SOURCE_META } from "../market-data";
import {
  applyAdvancedScreenerFilters,
  countActiveAdvancedScreenerFilters,
  createDefaultScreenerAdvancedFilters,
  normalizeScreenerAdvancedFilters,
  normalizeScreenerFilterPresets,
  serializeScreenerFilterState,
} from "../screener-filters";
import {
  DEFAULT_SCREENER_SORT,
  SCREENER_EXPORT_COLUMNS,
  SCREENER_REFRESH_OPTIONS_MS,
  buildScreenerCsv,
  createDefaultScreenerColumnLayout,
  filterScreenerRows,
  normalizeScreenerColumnLayout,
  normalizeScreenerRefreshMs,
  normalizeScreenerSort,
  orderedScreenerColumns,
  pruneScreenerRowSelection,
  screenerCsvFilename,
  sortScreenerRows,
  toggleScreenerColumnLayout,
  visibleScreenerColumns,
} from "../screener-utils";
import {
  SCREENER_HEATMAP_COLOR_METRICS,
  SCREENER_HEATMAP_SIZE_METRICS,
  createDefaultScreenerHeatmapSettings,
  normalizeScreenerHeatmapSettings,
} from "../screener-heatmap";
import { useMarketScreener } from "../use-market-screener";
import type {
  ScreenerAdvancedFilterState,
  ScreenerColumnLayout,
  ScreenerFilterPreset,
  ScreenerFilterState,
  ScreenerHeatmapSettings,
  ScreenerSort,
  ScreenerSymbolSelection,
  ScreenerTicker,
} from "../types";
import { ScreenerFilterBuilder } from "./ScreenerFilterBuilder";
import { ScreenerHeatmap } from "./ScreenerHeatmap";
import { ScreenerTable } from "./ScreenerTable";

function makePresetId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `preset-${crypto.randomUUID()}`;
  }
  return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex-1 space-y-1 overflow-hidden p-2" role="status" aria-label={label}>
      {Array.from({ length: 10 }).map((_, index) => (
        <div key={index} className="flex items-center gap-2">
          <Skeleton className="size-4 rounded-full" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  );
}

function CenteredState({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center" role="status">
      <div className="text-muted-foreground">{icon}</div>
      <div className="text-xs font-medium text-foreground">{title}</div>
      {body && <div className="max-w-52 text-xs text-muted-foreground">{body}</div>}
      {action}
    </div>
  );
}

function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([`\uFEFF${csv}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Market screener integration seam: inside TickHarbor the default path uses
 * the existing terminal provider (`useSymbolSearch().selectSymbol`) to switch
 * the chart symbol. A host embedding this panel can pass `onSelectSymbol` to
 * route the same `{ ticker, source, name }` selection through its own shell.
 */
export function ScreenerPanel({
  onSelectSymbol,
}: {
  onSelectSymbol?: (symbol: ScreenerSymbolSelection) => void;
}) {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { selectSymbol } = useSymbolSearch();
  const {
    state: watchlistsState,
    addEntry: addWatchlistEntry,
    removeEntry: removeWatchlistEntry,
  } = useWatchlists();
  const [storedRefreshMs, setStoredRefreshMs] = usePersistentState(
    "screener.refreshMs",
    15_000,
  );
  const refreshMs = normalizeScreenerRefreshMs(storedRefreshMs);
  const { snapshot, isLoading, isRefreshing, fatalError, reload } =
    useMarketScreener(refreshMs);

  const [query, setQuery] = useState("");
  const [source, setSource] = usePersistentState("screener.source", "all");
  const [storedAdvancedFilters, setStoredAdvancedFilters] =
    usePersistentState<ScreenerAdvancedFilterState>(
      "screener.advancedFilters",
      createDefaultScreenerAdvancedFilters(),
    );
  const [storedFilterPresets, setStoredFilterPresets] = usePersistentState<
    ScreenerFilterPreset[]
  >("screener.filterPresets", []);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [storedView, setStoredView] = usePersistentState("screener.view", "table");
  const [storedColumnLayout, setStoredColumnLayout] =
    usePersistentState<ScreenerColumnLayout>(
      "screener.columns",
      createDefaultScreenerColumnLayout(),
    );
  const [storedHeatmapSettings, setStoredHeatmapSettings] =
    usePersistentState<ScreenerHeatmapSettings>(
      "screener.heatmap",
      createDefaultScreenerHeatmapSettings(),
    );
  const [storedSort, setStoredSort] = usePersistentState<ScreenerSort>(
    "screener.sort",
    DEFAULT_SCREENER_SORT,
  );
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const rows = useMemo(() => snapshot?.rows ?? [], [snapshot]);
  const view = storedView === "heatmap" ? "heatmap" : "table";
  const columnLayout = useMemo(
    () => normalizeScreenerColumnLayout(storedColumnLayout),
    [storedColumnLayout],
  );
  const orderedColumnDefs = useMemo(
    () => orderedScreenerColumns(columnLayout),
    [columnLayout],
  );
  const visibleColumnKeys = useMemo(
    () => new Set(visibleScreenerColumns(columnLayout).map((column) => column.key)),
    [columnLayout],
  );
  const heatmapSettings = useMemo(
    () => normalizeScreenerHeatmapSettings(storedHeatmapSettings),
    [storedHeatmapSettings],
  );
  const sort = useMemo(() => normalizeScreenerSort(storedSort), [storedSort]);
  const syntheticAvailable = rows.some((row) => row.source === "synthetic");
  const effectiveSource =
    source === "all" ||
    source === "asset:crypto" ||
    source === "asset:traditional" ||
    LIVE_SOURCE_META.some((item) => item.id === source) ||
    (syntheticAvailable && source === "synthetic")
      ? source
      : "all";

  const normalizedAdvancedFilters = useMemo(
    () => normalizeScreenerAdvancedFilters(storedAdvancedFilters),
    [storedAdvancedFilters],
  );
  const filterPresets = useMemo(
    () => normalizeScreenerFilterPresets(storedFilterPresets),
    [storedFilterPresets],
  );
  const activeFilterCount = useMemo(
    () => countActiveAdvancedScreenerFilters(normalizedAdvancedFilters),
    [normalizedAdvancedFilters],
  );
  const baseFilteredRows = useMemo(
    () => filterScreenerRows(rows, query, effectiveSource),
    [rows, query, effectiveSource],
  );
  const filteredRows = useMemo(
    () => applyAdvancedScreenerFilters(baseFilteredRows, normalizedAdvancedFilters),
    [baseFilteredRows, normalizedAdvancedFilters],
  );
  const sortedRows = useMemo(
    () => sortScreenerRows(filteredRows, sort),
    [filteredRows, sort],
  );

  useEffect(() => {
    setSelectedRowIds((current) => {
      const next = pruneScreenerRowSelection(current, sortedRows);
      const unchanged =
        next.length === current.length &&
        next.every((id) => current.includes(id));
      return unchanged ? current : next;
    });
  }, [sortedRows]);

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const selectedRows = useMemo(() => {
    const selected = new Set(selectedRowIds);
    return sortedRows.filter((row) => selected.has(row.id));
  }, [sortedRows, selectedRowIds]);

  const selectRow = useCallback(
    (row: ScreenerTicker) => {
      const selection: ScreenerSymbolSelection = {
        ticker: row.ticker,
        source: row.source,
        name: row.name,
      };
      if (onSelectSymbol) onSelectSymbol(selection);
      else selectSymbol(selection);
    },
    [onSelectSymbol, selectSymbol],
  );

  const activeList = useMemo(() => activeWatchlist(watchlistsState), [watchlistsState]);
  const activeWatchlistKeys = useMemo(
    () => new Set(activeList.entries.map((entry) => watchlistEntryKey(entry))),
    [activeList],
  );

  const toggleWatchlistRow = useCallback(
    (row: ScreenerTicker) => {
      const key = watchlistEntryKey(row);
      if (activeWatchlistKeys.has(key)) {
        removeWatchlistEntry(key, activeList.id);
        setExportNotice(
          t("screener.removedFromWatchlist", {
            ticker: row.ticker,
            list: activeList.name,
          }),
        );
      } else {
        const added = addWatchlistEntry(
          { source: row.source, ticker: row.ticker },
          activeList.id,
        );
        setExportNotice(
          t(added ? "screener.addedToWatchlist" : "screener.watchlistDuplicate", {
            ticker: row.ticker,
            list: activeList.name,
          }),
        );
      }
    },
    [
      activeList.id,
      activeList.name,
      activeWatchlistKeys,
      addWatchlistEntry,
      removeWatchlistEntry,
      t,
    ],
  );

  const currentFilterState = useMemo<ScreenerFilterState>(
    () => ({
      query,
      source: effectiveSource,
      advanced: normalizedAdvancedFilters,
    }),
    [query, effectiveSource, normalizedAdvancedFilters],
  );
  const serializedFilterState = useMemo(
    () => serializeScreenerFilterState(currentFilterState),
    [currentFilterState],
  );

  const applyFilterState = useCallback(
    (nextState: ScreenerFilterState) => {
      setQuery(nextState.query);
      setSource(nextState.source);
      setStoredAdvancedFilters(nextState.advanced);
    },
    [setSource, setStoredAdvancedFilters],
  );

  const saveFilterPreset = useCallback(
    (name: string) => {
      const cleanName = name.trim().replace(/\s+/g, " ").slice(0, 48);
      if (!cleanName) return false;
      const existingIndex = filterPresets.findIndex(
        (preset) => preset.name.toLowerCase() === cleanName.toLowerCase(),
      );
      const existing = existingIndex >= 0 ? filterPresets[existingIndex] : null;
      const preset: ScreenerFilterPreset = {
        id: existing?.id ?? makePresetId(),
        name: existing?.name ?? cleanName,
        state: currentFilterState,
        updatedAt: Date.now(),
      };
      const next = [...filterPresets];
      if (existingIndex >= 0) next[existingIndex] = preset;
      else next.push(preset);
      setStoredFilterPresets(next);
      return true;
    },
    [currentFilterState, filterPresets, setStoredFilterPresets],
  );

  const applyFilterPreset = useCallback(
    (preset: ScreenerFilterPreset) => applyFilterState(preset.state),
    [applyFilterState],
  );

  const deleteFilterPreset = useCallback(
    (presetId: string) => {
      setStoredFilterPresets(filterPresets.filter((preset) => preset.id !== presetId));
    },
    [filterPresets, setStoredFilterPresets],
  );

  const exportRows = useCallback(
    (rowsToExport: readonly ScreenerTicker[], selectedOnly: boolean) => {
      if (rowsToExport.length === 0) return;
      const columns = SCREENER_EXPORT_COLUMNS.map((column) => ({
        key: column.key,
        label: t(column.labelKey),
      }));
      downloadCsvFile(
        screenerCsvFilename(),
        buildScreenerCsv(rowsToExport, columns),
      );
      setExportNotice(
        t(selectedOnly ? "screener.exportedSelected" : "screener.exported", {
          count: rowsToExport.length,
        }),
      );
    },
    [t],
  );

  const failedSources = LIVE_SOURCE_META.filter((item) => snapshot?.errors[item.id]).map(
    (item) => item.label,
  );
  const updatedTime = snapshot
    ? new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(snapshot.fetchedAt)
    : null;

  const showInitialLoading = isLoading && rows.length === 0;
  const showFatalError = !showInitialLoading && fatalError != null && rows.length === 0;
  const rowSummary =
    selectedRows.length > 0
      ? t("screener.rowsSelected", {
          selected: selectedRows.length,
          total: filteredRows.length,
        })
      : t("screener.rows", { count: filteredRows.length });

  return (
    <aside className="flex h-full w-full flex-col bg-card" aria-label={t("screener.title")}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("screener.title")}
        </span>
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("screener.exportCsv")}
                title={t("screener.exportCsv")}
                disabled={sortedRows.length === 0}
              >
                <FileDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                className="text-xs"
                onSelect={() => exportRows(sortedRows, false)}
              >
                {t("screener.exportFiltered")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-xs"
                disabled={selectedRows.length === 0}
                onSelect={() => exportRows(selectedRows, true)}
              >
                {t("screener.exportSelected", { count: selectedRows.length })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {view === "heatmap" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("screener.heatmapSettings")}
                  title={t("screener.heatmapSettings")}
                >
                  <Settings2 className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>{t("screener.heatmapSize")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={heatmapSettings.sizeMetric}
                  onValueChange={(value) =>
                    setStoredHeatmapSettings({
                      ...heatmapSettings,
                      sizeMetric: value as ScreenerHeatmapSettings["sizeMetric"],
                    })
                  }
                >
                  {SCREENER_HEATMAP_SIZE_METRICS.map((metric) => (
                    <DropdownMenuRadioItem
                      key={metric}
                      value={metric}
                      className="text-xs"
                    >
                      {t(`screener.col.${metric}`)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("screener.heatmapColor")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={heatmapSettings.colorMetric}
                  onValueChange={(value) =>
                    setStoredHeatmapSettings({
                      ...heatmapSettings,
                      colorMetric: value as ScreenerHeatmapSettings["colorMetric"],
                    })
                  }
                >
                  {SCREENER_HEATMAP_COLOR_METRICS.map((metric) => (
                    <DropdownMenuRadioItem
                      key={metric}
                      value={metric}
                      className="text-xs"
                    >
                      {t(`screener.col.${metric}`)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("screener.columns")}
                title={t("screener.columns")}
              >
                <Columns3 className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
              <DropdownMenuLabel>{t("screener.columns")}</DropdownMenuLabel>
              <div className="px-2 pb-1 text-[10px] leading-4 text-muted-foreground">
                {t("screener.columnsHint")}
              </div>
              {orderedColumnDefs.map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.key}
                  className="text-xs"
                  checked={visibleColumnKeys.has(column.key)}
                  disabled={column.key === "symbol"}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={() =>
                    setStoredColumnLayout(
                      toggleScreenerColumnLayout(columnLayout, column.key),
                    )
                  }
                >
                  {t(column.labelKey)}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-xs"
                onSelect={() => setStoredColumnLayout(createDefaultScreenerColumnLayout())}
              >
                {t("screener.resetColumns")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Tooltip content={t("screener.refresh")} side="left">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("screener.refresh")}
              onClick={reload}
            >
              <RefreshCw className={cn("size-3.5", isRefreshing && "animate-spin")} />
            </Button>
          </Tooltip>
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-b border-border p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("screener.searchPh")}
            aria-label={t("screener.searchPh")}
            className="h-7 rounded-md pl-7 text-xs"
          />
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <Button
            type="button"
            variant={activeFilterCount > 0 ? "secondary" : "outline"}
            size="xs"
            className="h-7 shrink-0 px-1.5 text-[11px]"
            aria-expanded={filtersOpen}
            aria-label={t("screener.filters.toggle")}
            title={t("screener.filters.toggle")}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <Filter className="size-3" />
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-primary px-1 text-[9px] font-semibold leading-3 text-primary-foreground">
                {activeFilterCount}
              </span>
            )}
          </Button>
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t("screener.source")}</span>
            <select
              value={effectiveSource}
              onChange={(event) => setSource(event.target.value)}
              className="h-7 w-full appearance-none rounded-md border border-input bg-transparent pl-2 pr-7 text-xs text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="all">{t("screener.allSources")}</option>
              <option value="asset:crypto">{t("screener.cryptoMarkets")}</option>
              <option value="asset:traditional">{t("screener.traditionalMarkets")}</option>
              {LIVE_SOURCE_META.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              {syntheticAvailable && (
                <option value="synthetic">{t("screener.synthetic")}</option>
              )}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          </label>

          <label className="relative w-[4.9rem] shrink-0">
            <span className="sr-only">{t("screener.autoRefresh")}</span>
            <Timer className="pointer-events-none absolute left-1.5 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
            <select
              value={refreshMs}
              onChange={(event) => setStoredRefreshMs(Number(event.target.value))}
              aria-label={t("screener.autoRefresh")}
              className="h-7 w-full appearance-none rounded-md border border-input bg-transparent pl-5 pr-5 text-xs text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              {SCREENER_REFRESH_OPTIONS_MS.map((milliseconds) => (
                <option key={milliseconds} value={milliseconds}>
                  {milliseconds === 0
                    ? t("screener.refreshOff")
                    : milliseconds < 60_000
                      ? t("screener.refreshSeconds", {
                          seconds: milliseconds / 1_000,
                        })
                      : t("screener.refreshMinute")}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
          </label>

          <div className="flex shrink-0 overflow-hidden rounded-md border border-border" role="group" aria-label={t("screener.view")}>
            <button
              type="button"
              aria-label={t("screener.table")}
              aria-pressed={view === "table"}
              className={cn(
                "flex size-7 items-center justify-center text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
                view === "table" && "bg-secondary text-foreground",
              )}
              onClick={() => setStoredView("table")}
            >
              <Table2 className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={t("screener.heatmap")}
              aria-pressed={view === "heatmap"}
              className={cn(
                "flex size-7 items-center justify-center border-l border-border text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
                view === "heatmap" && "bg-secondary text-foreground",
              )}
              onClick={() => setStoredView("heatmap")}
            >
              <LayoutGrid className="size-3.5" />
            </button>
          </div>
        </div>
        {filtersOpen && (
          <ScreenerFilterBuilder
            value={storedAdvancedFilters}
            serializedState={serializedFilterState}
            presets={filterPresets}
            syntheticAvailable={syntheticAvailable}
            onChange={setStoredAdvancedFilters}
            onApplyState={applyFilterState}
            onSavePreset={saveFilterPreset}
            onApplyPreset={applyFilterPreset}
            onDeletePreset={deleteFilterPreset}
          />
        )}
      </div>

      {snapshot?.isFallback ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warning/10 px-3 py-1.5 text-[11px] text-foreground" role="status">
          <FlaskConical className="size-3.5 shrink-0 text-warning" />
          <span className="min-w-0 truncate">{t("screener.fallback")}</span>
        </div>
      ) : failedSources.length > 0 ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warning/10 px-3 py-1.5 text-[11px] text-foreground" role="status">
          <TriangleAlert className="size-3.5 shrink-0 text-warning" />
          <span className="min-w-0 truncate">
            {t("screener.partial", { sources: failedSources.join(", ") })}
          </span>
        </div>
      ) : null}

      {showInitialLoading ? (
        <LoadingState label={t("screener.loading")} />
      ) : showFatalError ? (
        <CenteredState
          icon={<WifiOff className="size-6" />}
          title={t("screener.error")}
          body={fatalError ?? undefined}
          action={
            <Button type="button" size="xs" variant="secondary" onClick={reload}>
              {t("screener.retry")}
            </Button>
          }
        />
      ) : sortedRows.length === 0 ? (
        <CenteredState
          icon={<Search className="size-6" />}
          title={t("screener.empty")}
          body={query || activeFilterCount > 0 ? t("screener.emptyHint") : undefined}
        />
      ) : view === "heatmap" ? (
        <ScreenerHeatmap
          rows={filteredRows}
          activeSymbol={state.symbol}
          settings={heatmapSettings}
          onSelect={selectRow}
          t={t}
        />
      ) : (
        <ScreenerTable
          rows={sortedRows}
          activeSymbol={state.symbol}
          sort={sort}
          columnLayout={columnLayout}
          selectedRowIds={selectedRowIds}
          watchlistKeys={activeWatchlistKeys}
          onSortChange={setStoredSort}
          onColumnLayoutChange={setStoredColumnLayout}
          onSelect={selectRow}
          onSelectionChange={setSelectedRowIds}
          onToggleWatchlist={toggleWatchlistRow}
          t={t}
        />
      )}

      <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-t border-border px-3 text-[10px] text-muted-foreground">
        <span className="sr-only" aria-live="polite">
          {exportNotice}
        </span>
        <span className="min-w-0 truncate">{exportNotice ?? rowSummary}</span>
        <span className="shrink-0 tabular-nums">
          {updatedTime ? t("screener.updated", { time: updatedTime }) : ""}
        </span>
      </div>
    </aside>
  );
}
