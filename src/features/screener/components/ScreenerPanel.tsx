import { useCallback, useMemo, useState } from "react";
import {
  ChevronDown,
  FlaskConical,
  LayoutGrid,
  RefreshCw,
  Search,
  Table2,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import { useKlinechartsUI, useSymbolSearch } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip";
import { cn } from "@/lib/utils";
import { LIVE_SOURCE_META } from "../market-data";
import { filterScreenerRows, sortScreenerRows } from "../screener-utils";
import { useMarketScreener } from "../use-market-screener";
import type {
  ScreenerSort,
  ScreenerSymbolSelection,
  ScreenerTicker,
} from "../types";
import { ScreenerHeatmap } from "./ScreenerHeatmap";
import { ScreenerTable } from "./ScreenerTable";

const DEFAULT_SORT: ScreenerSort = { key: "volume", direction: "desc" };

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
  const { snapshot, isLoading, isRefreshing, fatalError, reload } = useMarketScreener();

  const [query, setQuery] = useState("");
  const [source, setSource] = usePersistentState("screener.source", "all");
  const [storedView, setStoredView] = usePersistentState("screener.view", "table");
  const [sort, setSort] = useState<ScreenerSort>(DEFAULT_SORT);

  const rows = useMemo(() => snapshot?.rows ?? [], [snapshot]);
  const view = storedView === "heatmap" ? "heatmap" : "table";
  const syntheticAvailable = rows.some((row) => row.source === "synthetic");
  const effectiveSource =
    source === "all" ||
    LIVE_SOURCE_META.some((item) => item.id === source) ||
    (syntheticAvailable && source === "synthetic")
      ? source
      : "all";

  const filteredRows = useMemo(
    () => filterScreenerRows(rows, query, effectiveSource),
    [rows, query, effectiveSource],
  );
  const sortedRows = useMemo(
    () => sortScreenerRows(filteredRows, sort),
    [filteredRows, sort],
  );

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

  return (
    <aside className="flex h-full w-full flex-col bg-card" aria-label={t("screener.title")}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("screener.title")}
        </span>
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
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t("screener.source")}</span>
            <select
              value={effectiveSource}
              onChange={(event) => setSource(event.target.value)}
              className="h-7 w-full appearance-none rounded-md border border-input bg-transparent pl-2 pr-7 text-xs text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="all">{t("screener.allSources")}</option>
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
          body={query ? t("screener.emptyHint") : undefined}
        />
      ) : view === "heatmap" ? (
        <ScreenerHeatmap
          rows={filteredRows}
          activeSymbol={state.symbol}
          onSelect={selectRow}
          t={t}
        />
      ) : (
        <ScreenerTable
          rows={sortedRows}
          activeSymbol={state.symbol}
          sort={sort}
          onSortChange={setSort}
          onSelect={selectRow}
          t={t}
        />
      )}

      <div className="flex h-7 shrink-0 items-center justify-between border-t border-border px-3 text-[10px] text-muted-foreground">
        <span>{t("screener.rows", { count: filteredRows.length })}</span>
        <span className="tabular-nums">
          {updatedTime ? t("screener.updated", { time: updatedTime }) : ""}
        </span>
      </div>
    </aside>
  );
}
