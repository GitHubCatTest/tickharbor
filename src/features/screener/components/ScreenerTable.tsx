import { useEffect, useMemo, useRef, useState, useId } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Star } from "lucide-react";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { isSameChartSymbol, watchlistEntryKey } from "@/features/chart/utils/chart-symbol-url";
import { CoinIcon } from "@/lib/market-icons";
import { cn, formatCompact, formatPercent, formatPrice } from "@/lib/utils";
import { deriveScreenerValues } from "../screener-derived";
import {
  SCREENER_COLUMNS,
  rangeScreenerRowSelection,
  toggleScreenerRowSelection,
} from "../screener-utils";
import { useElementSize } from "../use-element-size";
import type {
  ScreenerSort,
  ScreenerSortKey,
  ScreenerTicker,
} from "../types";

const ROW_HEIGHT = 28;
const OVERSCAN = 8;

type Translate = (key: string, params?: Record<string, string | number>) => string;

export function ScreenerTable({
  rows,
  activeSymbol,
  sort,
  visibleColumns,
  selectedRowIds,
  watchlistKeys,
  onSortChange,
  onSelect,
  onSelectionChange,
  onToggleWatchlist,
  t,
}: {
  rows: ScreenerTicker[];
  activeSymbol: PartialSymbolInfo | null;
  sort: ScreenerSort;
  visibleColumns: readonly ScreenerSortKey[];
  selectedRowIds: readonly string[];
  watchlistKeys?: ReadonlySet<string>;
  onSortChange: (sort: ScreenerSort) => void;
  onSelect: (row: ScreenerTicker) => void;
  onSelectionChange: (rowIds: string[]) => void;
  onToggleWatchlist?: (row: ScreenerTicker) => void;
  t: Translate;
}) {
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const [scrollTop, setScrollTop] = useState(0);
  const [focusIndex, setFocusIndex] = useState(0);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const pendingFocusRef = useRef<number | null>(null);
  const selectionAnchorRef = useRef<string | null>(null);
  const selectionHelpId = useId();

  const viewportHeight = viewportSize.height || 260;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    rows.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN,
  );
  const visibleRows = useMemo(
    () => rows.slice(startIndex, endIndex),
    [rows, startIndex, endIndex],
  );
  const visibleColumnDefs = useMemo(() => {
    const visible = new Set(visibleColumns);
    return SCREENER_COLUMNS.filter((column) => visible.has(column.key));
  }, [visibleColumns]);
  const selectedIdSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);
  const totalColumnWidth = visibleColumnDefs.reduce(
    (total, column) => total + column.width,
    0,
  );
  const hasWatchlistActions = onToggleWatchlist != null;
  const topSpacer = startIndex * ROW_HEIGHT;
  const bottomSpacer = Math.max(0, (rows.length - endIndex) * ROW_HEIGHT);
  const boundedFocusIndex = rows.length === 0 ? 0 : Math.min(focusIndex, rows.length - 1);

  useEffect(() => {
    const maxTop = Math.max(0, rows.length * ROW_HEIGHT - viewportHeight);
    if (scrollTop > maxTop) {
      viewportRef.current?.scrollTo({ top: maxTop });
      setScrollTop(maxTop);
    }
  }, [rows.length, scrollTop, viewportHeight, viewportRef]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending == null) return;
    const row = rows[pending];
    const element = row ? rowRefs.current.get(row.id) : undefined;
    if (element) {
      element.focus();
      pendingFocusRef.current = null;
    }
  });

  const focusRow = (index: number) => {
    if (rows.length === 0) return;
    const target = Math.max(0, Math.min(index, rows.length - 1));
    setFocusIndex(target);
    const row = rows[target];
    const element = rowRefs.current.get(row.id);
    if (element) {
      element.focus();
      element.scrollIntoView({ block: "nearest" });
    } else {
      pendingFocusRef.current = target;
      viewportRef.current?.scrollTo({ top: target * ROW_HEIGHT });
    }
  };

  const toggleSort = (key: ScreenerSortKey) => {
    if (sort.key === key) {
      onSortChange({ key, direction: sort.direction === "asc" ? "desc" : "asc" });
    } else {
      onSortChange({ key, direction: key === "symbol" ? "asc" : "desc" });
    }
  };

  const toggleRowSelection = (row: ScreenerTicker) => {
    onSelectionChange(toggleScreenerRowSelection(selectedRowIds, row.id));
    selectionAnchorRef.current = row.id;
  };

  const selectRangeToRow = (row: ScreenerTicker) => {
    const anchorId =
      selectionAnchorRef.current ?? rows[boundedFocusIndex]?.id ?? row.id;
    if (!selectionAnchorRef.current) selectionAnchorRef.current = anchorId;
    const range = rangeScreenerRowSelection(rows, anchorId, row.id);
    onSelectionChange(range.length > 0 ? range : [row.id]);
    if (range.length === 0) selectionAnchorRef.current = row.id;
  };

  const activateRow = (row: ScreenerTicker) => {
    selectionAnchorRef.current = row.id;
    if (selectedRowIds.length > 0) onSelectionChange([]);
    onSelect(row);
  };

  const moveRowFocus = (index: number, extendSelection: boolean) => {
    if (rows.length === 0) return;
    const target = Math.max(0, Math.min(index, rows.length - 1));
    focusRow(target);
    if (extendSelection) selectRangeToRow(rows[target]);
  };

  const handleRowClick = (
    event: React.MouseEvent<HTMLTableRowElement>,
    index: number,
    row: ScreenerTicker,
  ) => {
    setFocusIndex(index);
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      toggleRowSelection(row);
    } else if (event.shiftKey) {
      event.preventDefault();
      selectRangeToRow(row);
    } else {
      activateRow(row);
    }
  };

  const handleRowKeyDown = (
    event: React.KeyboardEvent<HTMLTableRowElement>,
    index: number,
    row: ScreenerTicker,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.metaKey || event.ctrlKey) {
        toggleRowSelection(row);
      } else if (event.shiftKey && event.key === " ") {
        selectRangeToRow(row);
      } else {
        activateRow(row);
      }
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveRowFocus(index + 1, event.shiftKey);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveRowFocus(index - 1, event.shiftKey);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveRowFocus(0, event.shiftKey);
    } else if (event.key === "End") {
      event.preventDefault();
      moveRowFocus(rows.length - 1, event.shiftKey);
    }
  };

  const formatUnsignedPercent = (value: number | null) =>
    value == null ? "—" : `${value.toFixed(2)}%`;
  const formatSignedPrice = (value: number | null) =>
    value == null ? "—" : `${value > 0 ? "+" : ""}${formatPrice(value)}`;

  const renderCell = (
    row: ScreenerTicker,
    key: ScreenerSortKey,
    derived: ReturnType<typeof deriveScreenerValues>,
  ) => {
    switch (key) {
      case "symbol":
        return (
          <div className="flex min-w-0 items-center gap-2">
            <CoinIcon ticker={row.ticker} className="size-4" />
            <div className="min-w-0 leading-tight">
              <div className="truncate font-medium text-foreground">
                {row.ticker}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                {row.exchange}
              </div>
            </div>
          </div>
        );
      case "price":
        return formatPrice(row.price);
      case "change":
        return formatPercent(row.changePercent);
      case "changeAbs":
        return formatSignedPrice(derived.changeAbs);
      case "volume":
        return formatCompact(row.volume);
      case "volumeValue":
        return formatCompact(derived.volumeValue);
      case "high":
        return formatPrice(row.high);
      case "low":
        return formatPrice(row.low);
      case "rangePercent":
        return formatUnsignedPercent(derived.rangePercent);
      case "distanceFromHigh":
        return formatPercent(derived.distanceFromHigh);
      case "distanceFromLow":
        return formatPercent(derived.distanceFromLow);
      case "volatilityProxy":
        return formatUnsignedPercent(derived.volatilityProxy);
      case "source":
        return row.source;
      case "exchange":
        return row.exchange;
    }
  };

  return (
    <div
      ref={viewportRef}
      className="min-h-0 flex-1 overflow-auto outline-none"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <span id={selectionHelpId} className="sr-only">
        {t("screener.selectionHelp")}
      </span>
      <table
        role="grid"
        aria-multiselectable="true"
        aria-describedby={selectionHelpId}
        className="w-full table-fixed border-separate border-spacing-0 text-xs"
        style={{
          minWidth: `${visibleColumnDefs.reduce(
            (total, column) => total + (column.key === "symbol" ? 11 : 5),
            hasWatchlistActions ? 2 : 0,
          )}rem`,
        }}
      >
        <caption className="sr-only">{t("screener.title")}</caption>
        <colgroup>
          {hasWatchlistActions && <col style={{ width: "2rem" }} />}
          {visibleColumnDefs.map((column) => (
            <col
              key={column.key}
              style={{ width: `${(column.width / totalColumnWidth) * 100}%` }}
            />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-card">
          <tr role="row" className="shadow-[inset_0_-1px_0_var(--border)]">
            {hasWatchlistActions && (
              <th scope="col" className="h-8 w-8 px-1 text-center">
                <span className="sr-only">{t("screener.watchlistActions")}</span>
              </th>
            )}
            {visibleColumnDefs.map((column) => {
              const active = sort.key === column.key;
              const direction = active ? sort.direction : undefined;
              return (
                <th
                  key={column.key}
                  role="columnheader"
                  scope="col"
                  aria-sort={
                    direction === "asc"
                      ? "ascending"
                      : direction === "desc"
                        ? "descending"
                        : undefined
                  }
                  className={cn(
                    "h-8 whitespace-nowrap px-2 font-medium text-muted-foreground",
                    column.align === "right" ? "text-right" : "text-left",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(column.key)}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded px-1 text-[11px] uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      column.align === "right" && "flex-row-reverse",
                      active && "text-foreground",
                    )}
                    aria-label={t("screener.sortBy", {
                      column: t(column.labelKey),
                    })}
                  >
                    <span>{t(column.labelKey)}</span>
                    {active ? (
                      direction === "asc" ? (
                        <ArrowUp className="size-3" aria-hidden />
                      ) : (
                        <ArrowDown className="size-3" aria-hidden />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 opacity-45" aria-hidden />
                    )}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {topSpacer > 0 && (
            <tr aria-hidden="true">
              <td colSpan={visibleColumnDefs.length + (hasWatchlistActions ? 1 : 0)} style={{ height: topSpacer }} className="p-0" />
            </tr>
          )}
          {visibleRows.map((row, offset) => {
            const index = startIndex + offset;
            const active = isSameChartSymbol(activeSymbol, row);
            const selected = selectedIdSet.has(row.id);
            const up = row.changePercent >= 0;
            const derived = deriveScreenerValues(row);
            return (
              <tr
                key={row.id}
                role="row"
                ref={(node) => {
                  if (node) rowRefs.current.set(row.id, node);
                  else rowRefs.current.delete(row.id);
                }}
                tabIndex={index === boundedFocusIndex ? 0 : -1}
                aria-current={active ? "true" : undefined}
                aria-selected={selected}
                aria-label={t("screener.select", {
                  ticker: row.ticker,
                  exchange: row.exchange,
                })}
                className={cn(
                  "h-7 cursor-pointer select-none transition-colors outline-none hover:bg-accent/70 focus-visible:bg-accent focus-visible:shadow-[inset_2px_0_0_var(--ring)]",
                  active && selected
                    ? "bg-primary/20 hover:bg-primary/25"
                    : active
                      ? "bg-primary/10 hover:bg-primary/15"
                      : selected
                        ? "bg-accent/80 hover:bg-accent"
                        : undefined,
                )}
                onClick={(event) => handleRowClick(event, index, row)}
                onFocus={() => setFocusIndex(index)}
                onKeyDown={(event) => handleRowKeyDown(event, index, row)}
              >
                {hasWatchlistActions && (
                  <td role="gridcell" className="border-b border-border/45 px-1 py-0 text-center">
                    {(() => {
                      const key = watchlistEntryKey(row);
                      const inWatchlist = watchlistKeys?.has(key) ?? false;
                      return (
                        <button
                          type="button"
                          aria-pressed={inWatchlist}
                          aria-label={t(
                            inWatchlist
                              ? "screener.removeFromWatchlist"
                              : "screener.addToWatchlist",
                            { ticker: row.ticker },
                          )}
                          title={t(
                            inWatchlist
                              ? "screener.removeFromWatchlist"
                              : "screener.addToWatchlist",
                            { ticker: row.ticker },
                          )}
                          className={cn(
                            "inline-flex size-5 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
                            inWatchlist && "text-warning",
                          )}
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleWatchlist(row);
                          }}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          <Star
                            className="size-3"
                            fill={inWatchlist ? "currentColor" : "none"}
                            aria-hidden
                          />
                        </button>
                      );
                    })()}
                  </td>
                )}
                {visibleColumnDefs.map((column) => (
                  <td
                    key={column.key}
                    role="gridcell"
                    className={cn(
                      "border-b border-border/45 px-2 py-0",
                      column.align === "right" && "text-right font-mono tabular-nums",
                      (column.key === "change" || column.key === "changeAbs") &&
                        (up ? "text-bull" : "text-bear"),
                      (column.key === "volume" ||
                        column.key === "volumeValue" ||
                        column.key === "high" ||
                        column.key === "low" ||
                        column.key === "rangePercent" ||
                        column.key === "distanceFromHigh" ||
                        column.key === "distanceFromLow" ||
                        column.key === "volatilityProxy" ||
                        column.key === "source" ||
                        column.key === "exchange") &&
                        "text-muted-foreground",
                    )}
                  >
                    {renderCell(row, column.key, derived)}
                  </td>
                ))}
              </tr>
            );
          })}
          {bottomSpacer > 0 && (
            <tr aria-hidden="true">
              <td colSpan={visibleColumnDefs.length + (hasWatchlistActions ? 1 : 0)} style={{ height: bottomSpacer }} className="p-0" />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
