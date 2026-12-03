import { useEffect, useId, useRef, useState } from "react";
import { Copy, FileDown } from "lucide-react";
import type { KLineData } from "klinecharts";
import { isChartTypeRendererIndicator, useCrosshair, useKlinechartsUI, validPricePrecision } from "@/core/headless";
import {
  buildChartDataExport,
  buildDataWindowIndicatorSeries,
  calculateBarChange,
  chartExportFilename,
  downloadTextFile,
  findDataIndexByTimestamp,
  formatDisplayTimestamp,
  mimeTypeForExportFormat,
  normalizeVisibleRangeBounds,
  serializeChartDataExport,
  type ExportFormat,
  type PreparedChartDataExport,
} from "@/core/headless/utils/chartDataExport";
import { Button } from "@/components/ui/button";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { cn, formatCompact } from "@/lib/utils";

const EMPTY_BARS: KLineData[] = [];
const EXPORT_FORMATS: ExportFormat[] = ["csv", "tsv", "json"];

type ValueRow = {
  type: "value";
  key: string;
  label: string;
  display: string;
  ariaValue: string;
  color?: string;
  hidden?: boolean;
  tone?: string;
};

type SectionRow = { type: "section"; key: string; label: string };
type DataWindowRow = ValueRow | SectionRow;

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the DOM fallback.
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

function formatNumber(value: number | null, precision: number): string {
  if (value == null) return "—";
  return value.toLocaleString("en-US", {
    maximumFractionDigits: Math.min(Math.max(Math.floor(precision), 0), 12),
  });
}

function formatSigned(value: number | null, precision: number, percent = false): string {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatNumber(value, precision)}${percent ? "%" : ""}`;
}

function normalizeFormat(value: string): ExportFormat {
  return EXPORT_FORMATS.includes(value as ExportFormat) ? (value as ExportFormat) : "csv";
}

/** Persistent, keyboard-navigable chart data readout with bar/visible-range export actions. */
export function DataWindowPanel() {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { barData } = useCrosshair();
  const titleId = useId();
  const formatLabelId = useId();
  const tableRef = useRef<HTMLTableElement>(null);
  const [storedFormat, setStoredFormat] = usePersistentState<string>("dataWindow.format", "csv");
  const format = normalizeFormat(storedFormat);
  const [feedback, setFeedback] = useState("");
  const [focusRow, setFocusRow] = useState(0);
  const [, setRefreshTick] = useState(0);

  const chart = state.chart;
  useEffect(() => {
    if (!chart) return;
    const refresh = () => setRefreshTick((tick) => tick + 1);
    chart.subscribeAction("onVisibleRangeChange", refresh);
    chart.subscribeAction("onScroll", refresh);
    chart.subscribeAction("onZoom", refresh);
    const id = window.setInterval(refresh, 1000);
    return () => {
      window.clearInterval(id);
      chart.unsubscribeAction("onVisibleRangeChange", refresh);
      chart.unsubscribeAction("onScroll", refresh);
      chart.unsubscribeAction("onZoom", refresh);
    };
  }, [chart]);

  const dataList = chart?.getDataList() ?? EMPTY_BARS;
  const crosshairIndex = barData ? findDataIndexByTimestamp(dataList, barData.timestamp) : null;
  const dataIndex = crosshairIndex ?? (dataList.length > 0 ? dataList.length - 1 : null);
  const bar = dataIndex == null ? null : dataList[dataIndex] ?? null;
  const indicators = (chart?.getIndicators() ?? []).filter(
    (indicator) => !isChartTypeRendererIndicator(indicator),
  );
  const series = dataIndex == null ? [] : buildDataWindowIndicatorSeries(indicators, dataIndex);
  const standardSeries = series.filter((item) => !item.isCompare);
  const compareSeries = series.filter((item) => item.isCompare);
  const pricePrecision = validPricePrecision(state.symbol?.pricePrecision) ?? 2;
  const change = bar ? calculateBarChange(bar) : { change: null, changePercent: null };
  const displayTime = bar ? formatDisplayTimestamp(bar.timestamp, state.timezone) : null;
  const visibleBounds = chart
    ? normalizeVisibleRangeBounds(dataList.length, chart.getVisibleRange())
    : { from: 0, to: 0, count: 0 };

  const rows: DataWindowRow[] = [];
  if (bar) {
    rows.push({ type: "section", key: "section-bar", label: t("dw.bar") });
    const barRows: ValueRow[] = [
      {
        type: "value",
        key: "time",
        label: t("dw.time"),
        display: displayTime ?? "—",
        ariaValue: displayTime ?? t("dw.noValue"),
      },
      {
        type: "value",
        key: "open",
        label: t("dw.open"),
        display: formatNumber(bar.open, pricePrecision),
        ariaValue: formatNumber(bar.open, pricePrecision),
      },
      {
        type: "value",
        key: "high",
        label: t("dw.high"),
        display: formatNumber(bar.high, pricePrecision),
        ariaValue: formatNumber(bar.high, pricePrecision),
      },
      {
        type: "value",
        key: "low",
        label: t("dw.low"),
        display: formatNumber(bar.low, pricePrecision),
        ariaValue: formatNumber(bar.low, pricePrecision),
      },
      {
        type: "value",
        key: "close",
        label: t("dw.close"),
        display: formatNumber(bar.close, pricePrecision),
        ariaValue: formatNumber(bar.close, pricePrecision),
      },
      {
        type: "value",
        key: "volume",
        label: t("dw.volume"),
        display: formatCompact(bar.volume),
        ariaValue: formatCompact(bar.volume),
      },
      {
        type: "value",
        key: "change",
        label: t("dw.change"),
        display: `${formatSigned(change.change, pricePrecision)} / ${formatSigned(change.changePercent, 2, true)}`,
        ariaValue: `${formatSigned(change.change, pricePrecision)} / ${formatSigned(change.changePercent, 2, true)}`,
        tone: change.change == null ? undefined : change.change >= 0 ? "text-bull" : "text-bear",
      },
    ];
    rows.push(...barRows);
  }

  const pushSeriesRows = (items: typeof series) => {
    for (const item of items) {
      for (const value of item.values) {
        // Compare series carry two real values: the raw compare close (series
        // precision) and the percent change from the anchor baseline (2dp,
        // %-suffixed). Only the percent row gets the suffix.
        const isComparePct = item.isCompare && value.key === "pct";
        const formatted = value.value == null ? "—" : formatNumber(value.value, isComparePct ? 2 : item.precision);
        const display = isComparePct && value.value != null ? `${formatted}%` : formatted;
        const label = `${item.title}${item.paramText} · ${value.label}`;
        rows.push({
          type: "value",
          key: `${item.id}:${value.key}`,
          label,
          display,
          ariaValue: value.value == null ? t("dw.noValue") : display,
          color: value.color,
          hidden: !item.visible,
        });
      }
    }
  };

  if (standardSeries.length > 0) {
    rows.push({ type: "section", key: "section-indicators", label: t("dw.indicators") });
    pushSeriesRows(standardSeries);
  }
  if (compareSeries.length > 0) {
    rows.push({ type: "section", key: "section-compare", label: t("dw.compare") });
    pushSeriesRows(compareSeries);
  }

  const valueRowCount = rows.filter((row) => row.type === "value").length;
  useEffect(() => {
    if (focusRow >= valueRowCount) setFocusRow(Math.max(0, valueRowCount - 1));
  }, [focusRow, valueRowCount]);
  const activeFocusRow = Math.min(focusRow, Math.max(0, valueRowCount - 1));

  const prepareExport = (scope: "bar" | "visible"): PreparedChartDataExport | null => {
    if (!chart || dataList.length === 0) return null;
    if (scope === "bar") {
      if (!bar || dataIndex == null) return null;
      return buildChartDataExport({
        dataList: [bar],
        indicators,
        timezone: state.timezone,
        startIndex: dataIndex,
      });
    }
    return buildChartDataExport({
      dataList,
      indicators,
      timezone: state.timezone,
      range: chart.getVisibleRange(),
    });
  };

  const serializedExport = (scope: "bar" | "visible"): string | null => {
    const prepared = prepareExport(scope);
    if (!prepared || prepared.rows.length === 0) return null;
    return serializeChartDataExport(prepared, format);
  };

  const copyScope = async (scope: "bar" | "visible") => {
    const content = serializedExport(scope);
    if (!content) {
      setFeedback(t("dw.noData"));
      return;
    }
    const ok = await copyText(content);
    setFeedback(ok ? t("dw.copied") : t("dw.copyFailed"));
  };

  const downloadScope = (scope: "bar" | "visible") => {
    const content = serializedExport(scope);
    if (!content) {
      setFeedback(t("dw.noData"));
      return;
    }
    const ok = downloadTextFile(
      chartExportFilename(state.symbol?.ticker, format, scope),
      content,
      mimeTypeForExportFormat(format),
    );
    setFeedback(ok ? t("dw.downloaded") : t("dw.downloadFailed"));
  };

  const moveFocus = (key: "ArrowDown" | "ArrowUp" | "Home" | "End") => {
    const nodes = Array.from(
      tableRef.current?.querySelectorAll<HTMLElement>("[data-dw-value-row='true']") ?? [],
    );
    if (nodes.length === 0) return;
    const activeIndex = nodes.indexOf(document.activeElement as HTMLElement);
    const current = activeIndex >= 0 ? activeIndex : activeFocusRow;
    const next =
      key === "Home"
        ? 0
        : key === "End"
          ? nodes.length - 1
          : key === "ArrowDown"
            ? Math.min(nodes.length - 1, current + 1)
            : Math.max(0, current - 1);
    setFocusRow(next);
    nodes[next]?.focus();
  };

  let valuePosition = -1;

  return (
    <section aria-labelledby={titleId} className="flex h-full min-h-0 flex-col bg-card text-xs">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-2 py-1.5">
        <div className="min-w-0">
          <h2 id={titleId} className="truncate text-xs font-semibold text-foreground">
            {t("dw.title")}
          </h2>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {bar
              ? `${crosshairIndex == null ? t("dw.latest") : t("dw.crosshair")} · ${displayTime ?? "—"}`
              : t("dw.empty")}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <label id={formatLabelId} className="sr-only" htmlFor={`${titleId}-format`}>
            {t("dw.format")}
          </label>
          <select
            id={`${titleId}-format`}
            aria-labelledby={formatLabelId}
            value={format}
            onChange={(event) => setStoredFormat(event.target.value)}
            className="h-6 rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {EXPORT_FORMATS.map((item) => (
              <option key={item} value={item}>
                {item.toUpperCase()}
              </option>
            ))}
          </select>
          <span className="text-[10px] text-muted-foreground/80">
            {t("dw.rows", { count: visibleBounds.count })}
          </span>
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-border px-2 py-1.5">
        <Button type="button" variant="outline" size="xs" disabled={!bar} onClick={() => void copyScope("bar")}>
          <Copy className="size-3" /> {t("dw.copyBar")}
        </Button>
        <Button type="button" variant="outline" size="xs" disabled={!bar} onClick={() => void copyScope("visible")}>
          <Copy className="size-3" /> {t("dw.copyVisible")}
        </Button>
        <Button type="button" variant="ghost" size="xs" disabled={!bar} onClick={() => downloadScope("bar")}>
          <FileDown className="size-3" /> {t("dw.downloadBar")}
        </Button>
        <Button type="button" variant="ghost" size="xs" disabled={!bar} onClick={() => downloadScope("visible")}>
          <FileDown className="size-3" /> {t("dw.downloadVisible")}
        </Button>
      </div>
      <div aria-live="polite" className="sr-only">
        {feedback}
      </div>
      {feedback && (
        <div className="shrink-0 border-b border-border px-2 py-1 text-[11px] text-muted-foreground">
          {feedback}
        </div>
      )}

      {!bar ? (
        <div role="status" className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-muted-foreground">
          {t("dw.empty")}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table
            ref={tableRef}
            aria-label={t("dw.tableLabel")}
            className="w-full border-collapse text-left text-xs"
            onKeyDown={(event) => {
              if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "Home" ||
                event.key === "End"
              ) {
                event.preventDefault();
                moveFocus(event.key);
              }
            }}
          >
            <caption className="sr-only">{t("dw.tableLabel")}</caption>
            <thead>
              <tr className="sticky top-0 z-10 bg-card">
                <th scope="col" className="border-b border-border px-2 py-1 font-medium text-muted-foreground">
                  {t("dw.field")}
                </th>
                <th scope="col" className="border-b border-border px-2 py-1 text-right font-medium text-muted-foreground">
                  {t("dw.value")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                if (row.type === "section") {
                  return (
                    <tr key={row.key} className="bg-muted/35">
                      <th scope="rowgroup" colSpan={2} className="px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                        {row.label}
                      </th>
                    </tr>
                  );
                }

                valuePosition += 1;
                const position = valuePosition;
                return (
                  <tr
                    key={row.key}
                    data-dw-value-row="true"
                    tabIndex={position === activeFocusRow ? 0 : -1}
                    aria-label={`${row.label}: ${row.ariaValue}${row.hidden ? `, ${t("dw.hidden")}` : ""}`}
                    onFocus={() => setFocusRow(position)}
                    className="border-b border-border/45 outline-none focus-visible:bg-accent/35"
                  >
                    <th scope="row" className="w-[58%] px-2 py-1 font-normal text-muted-foreground">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {row.color && (
                          <span
                            aria-hidden="true"
                            className="inline-block size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                        )}
                        <span className={cn("min-w-0 break-words", row.hidden && "line-through opacity-70")}>
                          {row.label}
                        </span>
                        {row.hidden && <span className="shrink-0 text-[10px] opacity-75">({t("dw.hidden")})</span>}
                      </span>
                    </th>
                    <td className={cn("px-2 py-1 text-right font-medium break-words tabular-nums", row.tone)}>
                      {row.display}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
