import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { isSameChartSymbol } from "@/features/chart/utils/chart-symbol-url";
import { CoinIcon } from "@/lib/market-icons";
import { cn, formatCompact, formatPercent, formatPrice } from "@/lib/utils";
import { useElementSize } from "../use-element-size";
import type {
  ScreenerSort,
  ScreenerSortKey,
  ScreenerTicker,
} from "../types";

const ROW_HEIGHT = 28;
const OVERSCAN = 8;
const COLUMN_COUNT = 6;

type Translate = (key: string, params?: Record<string, string | number>) => string;

const COLUMNS: Array<{
  key: ScreenerSortKey;
  labelKey: string;
  align: "left" | "right";
}> = [
  { key: "symbol", labelKey: "screener.col.symbol", align: "left" },
  { key: "price", labelKey: "screener.col.price", align: "right" },
  { key: "change", labelKey: "screener.col.change", align: "right" },
  { key: "volume", labelKey: "screener.col.volume", align: "right" },
  { key: "high", labelKey: "screener.col.high", align: "right" },
  { key: "low", labelKey: "screener.col.low", align: "right" },
];

export function ScreenerTable({
  rows,
  activeSymbol,
  sort,
  onSortChange,
  onSelect,
  t,
}: {
  rows: ScreenerTicker[];
  activeSymbol: PartialSymbolInfo | null;
  sort: ScreenerSort;
  onSortChange: (sort: ScreenerSort) => void;
  onSelect: (row: ScreenerTicker) => void;
  t: Translate;
}) {
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const [scrollTop, setScrollTop] = useState(0);
  const [focusIndex, setFocusIndex] = useState(0);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const pendingFocusRef = useRef<number | null>(null);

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

  const handleRowKeyDown = (
    event: React.KeyboardEvent<HTMLTableRowElement>,
    index: number,
    row: ScreenerTicker,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(row);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRow(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusRow(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusRow(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusRow(rows.length - 1);
    }
  };

  return (
    <div
      ref={viewportRef}
      className="min-h-0 flex-1 overflow-auto outline-none"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <table className="w-full min-w-[35rem] table-fixed border-separate border-spacing-0 text-xs">
        <caption className="sr-only">{t("screener.title")}</caption>
        <colgroup>
          <col className="w-[28%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col className="w-[15%]" />
          <col className="w-[15%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="shadow-[inset_0_-1px_0_var(--border)]">
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              const direction = active ? sort.direction : undefined;
              return (
                <th
                  key={column.key}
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
              <td colSpan={COLUMN_COUNT} style={{ height: topSpacer }} className="p-0" />
            </tr>
          )}
          {visibleRows.map((row, offset) => {
            const index = startIndex + offset;
            const active = isSameChartSymbol(activeSymbol, row);
            const up = row.changePercent >= 0;
            return (
              <tr
                key={row.id}
                ref={(node) => {
                  if (node) rowRefs.current.set(row.id, node);
                  else rowRefs.current.delete(row.id);
                }}
                tabIndex={index === boundedFocusIndex ? 0 : -1}
                aria-current={active ? "true" : undefined}
                aria-label={t("screener.select", {
                  ticker: row.ticker,
                  exchange: row.exchange,
                })}
                className={cn(
                  "h-7 cursor-pointer transition-colors outline-none hover:bg-accent/70 focus-visible:bg-accent focus-visible:shadow-[inset_2px_0_0_var(--ring)]",
                  active && "bg-primary/10 hover:bg-primary/15",
                )}
                onClick={() => {
                  setFocusIndex(index);
                  onSelect(row);
                }}
                onFocus={() => setFocusIndex(index)}
                onKeyDown={(event) => handleRowKeyDown(event, index, row)}
              >
                <td className="border-b border-border/45 px-2 py-0">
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
                </td>
                <td className="border-b border-border/45 px-2 py-0 text-right font-mono tabular-nums">
                  {formatPrice(row.price)}
                </td>
                <td
                  className={cn(
                    "border-b border-border/45 px-2 py-0 text-right font-mono tabular-nums",
                    up ? "text-bull" : "text-bear",
                  )}
                >
                  {formatPercent(row.changePercent)}
                </td>
                <td className="border-b border-border/45 px-2 py-0 text-right font-mono tabular-nums text-muted-foreground">
                  {formatCompact(row.volume)}
                </td>
                <td className="border-b border-border/45 px-2 py-0 text-right font-mono tabular-nums text-muted-foreground">
                  {formatPrice(row.high)}
                </td>
                <td className="border-b border-border/45 px-2 py-0 text-right font-mono tabular-nums text-muted-foreground">
                  {formatPrice(row.low)}
                </td>
              </tr>
            );
          })}
          {bottomSpacer > 0 && (
            <tr aria-hidden="true">
              <td colSpan={COLUMN_COUNT} style={{ height: bottomSpacer }} className="p-0" />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
