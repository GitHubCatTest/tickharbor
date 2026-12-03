import { useEffect, useMemo, useRef, useState, useId } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Star } from "lucide-react";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { isSameChartSymbol, watchlistEntryKey } from "@/features/chart/utils/chart-symbol-url";
import { CoinIcon } from "@/lib/market-icons";
import { cn, formatCompact, formatPercent, formatPrice } from "@/lib/utils";
import { deriveScreenerValues } from "../screener-derived";
import {
  clampScreenerColumnWidth,
  moveScreenerColumn,
  nextScreenerSort,
  normalizeScreenerColumnLayout,
  rangeScreenerRowSelection,
  reorderScreenerColumn,
  resizeScreenerColumn,
  screenerColumnWidth,
  toggleScreenerRowSelection,
  visibleScreenerColumns,
} from "../screener-utils";
import { useElementSize } from "../use-element-size";
import type {
  ScreenerColumnLayout,
  ScreenerSort,
  ScreenerSortKey,
  ScreenerTicker,
} from "../types";

const ROW_HEIGHT = 28;
const OVERSCAN = 8;
const WATCHLIST_COLUMN_WIDTH = 32;

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface ResizePreview {
  key: ScreenerSortKey;
  width: number;
}

interface DropTarget {
  key: ScreenerSortKey;
  position: "before" | "after";
}

export function ScreenerTable({
  rows,
  activeSymbol,
  sort,
  columnLayout,
  selectedRowIds,
  watchlistKeys,
  onSortChange,
  onColumnLayoutChange,
  onSelect,
  onSelectionChange,
  onToggleWatchlist,
  t,
}: {
  rows: ScreenerTicker[];
  activeSymbol: PartialSymbolInfo | null;
  sort: ScreenerSort;
  columnLayout: ScreenerColumnLayout;
  selectedRowIds: readonly string[];
  watchlistKeys?: ReadonlySet<string>;
  onSortChange: (sort: ScreenerSort) => void;
  onColumnLayoutChange: (layout: ScreenerColumnLayout) => void;
  onSelect: (row: ScreenerTicker) => void;
  onSelectionChange: (rowIds: string[]) => void;
  onToggleWatchlist?: (row: ScreenerTicker) => void;
  t: Translate;
}) {
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const [scrollTop, setScrollTop] = useState(0);
  const [focusIndex, setFocusIndex] = useState(0);
  const [resizePreview, setResizePreview] = useState<ResizePreview | null>(null);
  const [draggedColumnKey, setDraggedColumnKey] = useState<ScreenerSortKey | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const pendingFocusRef = useRef<number | null>(null);
  const selectionAnchorRef = useRef<string | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const selectionHelpId = useId();

  const normalizedColumnLayout = useMemo(
    () => normalizeScreenerColumnLayout(columnLayout),
    [columnLayout],
  );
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
  const visibleColumnDefs = useMemo(
    () => visibleScreenerColumns(normalizedColumnLayout),
    [normalizedColumnLayout],
  );
  const columnWidths = useMemo(
    () =>
      visibleColumnDefs.map((column) => ({
        key: column.key,
        width:
          resizePreview?.key === column.key
            ? resizePreview.width
            : screenerColumnWidth(normalizedColumnLayout, column.key),
      })),
    [normalizedColumnLayout, resizePreview, visibleColumnDefs],
  );
  const selectedIdSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);
  const totalColumnWidth = columnWidths.reduce((total, column) => total + column.width, 0);
  const tableWidth =
    totalColumnWidth + (onToggleWatchlist ? WATCHLIST_COLUMN_WIDTH : 0);
  const hasWatchlistActions = onToggleWatchlist != null;
  const topSpacer = startIndex * ROW_HEIGHT;
  const bottomSpacer = Math.max(0, (rows.length - endIndex) * ROW_HEIGHT);
  const boundedFocusIndex = rows.length === 0 ? 0 : Math.min(focusIndex, rows.length - 1);

  useEffect(() => {
    return () => resizeCleanupRef.current?.();
  }, []);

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
    onSortChange(nextScreenerSort(sort, key));
  };

  const commitColumnMove = (key: ScreenerSortKey, offset: number) => {
    onColumnLayoutChange(moveScreenerColumn(normalizedColumnLayout, key, offset));
  };

  const clearColumnDrag = () => {
    setDraggedColumnKey(null);
    setDropTarget(null);
  };

  const handleColumnDragStart = (
    event: React.DragEvent<HTMLTableCellElement>,
    key: ScreenerSortKey,
  ) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", key);
    setDraggedColumnKey(key);
    setDropTarget(null);
  };

  const handleColumnDragOver = (
    event: React.DragEvent<HTMLTableCellElement>,
    key: ScreenerSortKey,
  ) => {
    if (draggedColumnKey == null || draggedColumnKey === key) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const position =
      event.clientX > rect.left + rect.width / 2 ? "after" : "before";
    setDropTarget((current) =>
      current?.key === key && current.position === position
        ? current
        : { key, position },
    );
  };

  const handleColumnDrop = (
    event: React.DragEvent<HTMLTableCellElement>,
    key: ScreenerSortKey,
  ) => {
    if (draggedColumnKey == null || draggedColumnKey === key) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position =
      event.clientX > rect.left + rect.width / 2 ? "after" : "before";
    onColumnLayoutChange(
      reorderScreenerColumn(normalizedColumnLayout, draggedColumnKey, key, position),
    );
    clearColumnDrag();
  };

  const beginColumnResize = (
    event: React.PointerEvent<HTMLSpanElement>,
    key: ScreenerSortKey,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizeCleanupRef.current?.();

    const startX = event.clientX;
    const startWidth = screenerColumnWidth(normalizedColumnLayout, key);
    let latestWidth = startWidth;

    const handlePointerMove = (nativeEvent: PointerEvent) => {
      latestWidth = clampScreenerColumnWidth(
        key,
        startWidth + nativeEvent.clientX - startX,
      );
      setResizePreview({ key, width: latestWidth });
    };
    const removeListeners = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
    const handlePointerUp = () => {
      removeListeners();
      resizeCleanupRef.current = null;
      setResizePreview(null);
      if (latestWidth !== startWidth) {
        onColumnLayoutChange(
          resizeScreenerColumn(normalizedColumnLayout, key, latestWidth),
        );
      }
    };
    const handlePointerCancel = () => {
      removeListeners();
      resizeCleanupRef.current = null;
      setResizePreview(null);
    };

    resizeCleanupRef.current = removeListeners;
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
    window.addEventListener("pointercancel", handlePointerCancel, { once: true });
  };

  const resetColumnWidth = (key: ScreenerSortKey) => {
    const defaultWidth =
      visibleColumnDefs.find((column) => column.key === key)?.defaultWidth ??
      screenerColumnWidth(normalizedColumnLayout, key);
    onColumnLayoutChange(
      resizeScreenerColumn(normalizedColumnLayout, key, defaultWidth),
    );
  };

  const handleResizeKeyDown = (
    event: React.KeyboardEvent<HTMLSpanElement>,
    key: ScreenerSortKey,
  ) => {
    const step = event.shiftKey ? 24 : 8;
    const currentWidth = screenerColumnWidth(normalizedColumnLayout, key);
    let nextWidth: number | null = null;
    if (event.key === "ArrowLeft") nextWidth = currentWidth - step;
    else if (event.key === "ArrowRight") nextWidth = currentWidth + step;
    else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      resetColumnWidth(key);
      return;
    }
    if (nextWidth == null) return;
    event.preventDefault();
    event.stopPropagation();
    onColumnLayoutChange(
      resizeScreenerColumn(normalizedColumnLayout, key, nextWidth),
    );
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
            <CoinIcon ticker={row.ticker} className="size-4 shrink-0" />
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
        return (
          <span className="rounded-sm bg-muted/60 px-1 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
            {row.source}
          </span>
        );
      case "exchange":
        return <span className="block truncate">{row.exchange}</span>;
    }
  };

  return (
    <div
      ref={viewportRef}
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto bg-card outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
          width: "100%",
          minWidth: tableWidth,
        }}
      >
        <caption className="sr-only">{t("screener.title")}</caption>
        <colgroup>
          {hasWatchlistActions && <col style={{ width: WATCHLIST_COLUMN_WIDTH }} />}
          {columnWidths.map((column) => (
            <col key={column.key} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-20 bg-card">
          <tr role="row" className="shadow-[inset_0_-1px_0_var(--border)]">
            {hasWatchlistActions && (
              <th
                scope="col"
                className="h-8 w-8 border-b border-border px-1 text-center"
              >
                <span className="sr-only">{t("screener.watchlistActions")}</span>
              </th>
            )}
            {visibleColumnDefs.map((column) => {
              const active = sort.key === column.key;
              const direction = active ? sort.direction : undefined;
              const isDropTarget = dropTarget?.key === column.key;
              return (
                <th
                  key={column.key}
                  role="columnheader"
                  scope="col"
                  draggable
                  aria-sort={
                    direction === "asc"
                      ? "ascending"
                      : direction === "desc"
                        ? "descending"
                        : undefined
                  }
                  className={cn(
                    "relative h-8 whitespace-nowrap border-b border-border px-1.5 font-medium text-muted-foreground",
                    column.align === "right" ? "text-right" : "text-left",
                    draggedColumnKey === column.key && "opacity-45",
                    isDropTarget &&
                      (dropTarget.position === "before"
                        ? "shadow-[inset_2px_0_0_var(--primary)]"
                        : "shadow-[inset_-2px_0_0_var(--primary)]"),
                  )}
                  onDragStart={(event) => handleColumnDragStart(event, column.key)}
                  onDragOver={(event) => handleColumnDragOver(event, column.key)}
                  onDrop={(event) => handleColumnDrop(event, column.key)}
                  onDragEnd={clearColumnDrag}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(column.key)}
                    onKeyDown={(event) => {
                      if (!event.altKey) return;
                      if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        event.stopPropagation();
                        commitColumnMove(column.key, -1);
                      } else if (event.key === "ArrowRight") {
                        event.preventDefault();
                        event.stopPropagation();
                        commitColumnMove(column.key, 1);
                      }
                    }}
                    className={cn(
                      "inline-flex h-6 w-full min-w-0 items-center gap-1 rounded px-1 text-[11px] uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      column.align === "right"
                        ? "flex-row-reverse justify-end"
                        : "justify-start",
                      active && "text-foreground",
                    )}
                    aria-label={t("screener.sortBy", {
                      column: t(column.labelKey),
                    })}
                    aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                    title={t("screener.columnReorderHint")}
                  >
                    <span className="truncate">{t(column.labelKey)}</span>
                    {active ? (
                      direction === "asc" ? (
                        <ArrowUp className="size-3 shrink-0" aria-hidden />
                      ) : (
                        <ArrowDown className="size-3 shrink-0" aria-hidden />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 shrink-0 opacity-45" aria-hidden />
                    )}
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t("screener.resizeColumn", {
                      column: t(column.labelKey),
                    })}
                    title={t("screener.resizeColumnHint")}
                    tabIndex={0}
                    className="absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize rounded-sm outline-none transition-colors hover:bg-primary/25 focus-visible:bg-primary/30 focus-visible:ring-1 focus-visible:ring-ring"
                    onPointerDown={(event) => beginColumnResize(event, column.key)}
                    onKeyDown={(event) => handleResizeKeyDown(event, column.key)}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      resetColumnWidth(column.key);
                    }}
                    onDragStart={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                  />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {topSpacer > 0 && (
            <tr aria-hidden="true">
              <td
                colSpan={visibleColumnDefs.length + (hasWatchlistActions ? 1 : 0)}
                style={{ height: topSpacer }}
                className="p-0"
              />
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
                  index % 2 === 1 && "bg-muted/[0.16]",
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
                  <td
                    role="gridcell"
                    className="border-b border-r border-border/45 px-1 py-0 text-center"
                  >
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
                            "inline-flex size-6 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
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
                      "overflow-hidden text-ellipsis whitespace-nowrap border-b border-r border-border/35 px-2 py-0 last:border-r-0",
                      column.align === "right" && "text-right font-mono tabular-nums",
                      column.key === "price" && "font-medium text-foreground",
                      (column.key === "change" || column.key === "changeAbs") &&
                        (up ? "text-bull" : "text-bear"),
                      column.key === "change" && "font-semibold",
                      (column.key === "volume" ||
                        column.key === "volumeValue" ||
                        column.key === "high" ||
                        column.key === "low" ||
                        column.key === "rangePercent" ||
                        column.key === "distanceFromHigh" ||
                        column.key === "distanceFromLow" ||
                        column.key === "volatilityProxy" ||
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
              <td
                colSpan={visibleColumnDefs.length + (hasWatchlistActions ? 1 : 0)}
                style={{ height: bottomSpacer }}
                className="p-0"
              />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
