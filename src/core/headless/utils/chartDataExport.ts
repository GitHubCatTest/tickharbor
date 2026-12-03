import type { KLineData } from "klinecharts";
import { isCompareIndicatorName } from "./compareSeries";

export type ExportFormat = "csv" | "tsv" | "json";
export type ChartExportScalar = string | number | null;

export interface ChartExportColumn {
  key: string;
  label: string;
}

export interface ChartDataExportRow {
  date: string | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  displayDate: string | null;
  timezone: string;
  [key: string]: ChartExportScalar;
}

export interface ExportIndicatorFigure {
  key?: string;
  title?: string;
  type?: string;
  styles?: unknown;
}

export interface ExportIndicator {
  id?: string;
  paneId?: string;
  name?: string;
  shortName?: string;
  precision?: number;
  calcParams?: readonly unknown[];
  visible?: boolean;
  series?: string;
  figures?: readonly ExportIndicatorFigure[];
  result?: readonly unknown[];
  styles?: unknown;
}

export interface IndicatorColumnDescriptor {
  columnName: string;
  figureKey: string;
  indicator: ExportIndicator;
  isCompare: boolean;
}

export interface PreparedChartDataExport {
  columns: ChartExportColumn[];
  rows: ChartDataExportRow[];
}

export interface BuildChartDataExportOptions {
  dataList: readonly KLineData[];
  indicators?: readonly ExportIndicator[];
  timezone?: string | null;
  /** Visible range in klinecharts coordinates (`to`/`realTo` is exclusive). */
  range?: ExportVisibleRange | null;
  /** Index of dataList[0] in the original chart series; used when exporting one bar. */
  startIndex?: number;
}

export interface ExportVisibleRange {
  from?: number;
  to?: number;
  realFrom?: number;
  realTo?: number;
}

export interface DataWindowFigureValue {
  key: string;
  label: string;
  value: number | null;
  color: string;
}

export interface DataWindowIndicatorSeries {
  id: string;
  name: string;
  title: string;
  paramText: string;
  visible: boolean;
  isCompare: boolean;
  precision: number;
  values: DataWindowFigureValue[];
}

export const BASE_EXPORT_COLUMNS: ChartExportColumn[] = [
  { key: "date", label: "Date" },
  { key: "open", label: "Open" },
  { key: "high", label: "High" },
  { key: "low", label: "Low" },
  { key: "close", label: "Close" },
  { key: "volume", label: "Volume" },
  { key: "displayDate", label: "Display Date" },
  { key: "timezone", label: "Timezone" },
];

const DEFAULT_FIGURE_COLORS = ["#FF9600", "#935EBD", "#2563EB", "#E11D74", "#01C5C4"];
const COMPARE_COLORS = ["#2196f3", "#ff9800", "#4caf50", "#e91e63", "#9c27b0", "#00bcd4"];
const FALLBACK_TIMEZONE = "Etc/UTC";
const formatterCache = new Map<string, Intl.DateTimeFormat>();

export function resolveExportTimezone(timezone?: string | null): string {
  const candidate = typeof timezone === "string" && timezone.trim() ? timezone.trim() : FALLBACK_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}

function timezoneFormatter(timezone: string): Intl.DateTimeFormat {
  const resolved = resolveExportTimezone(timezone);
  const cached = formatterCache.get(resolved);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: resolved,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(resolved, formatter);
  return formatter;
}

/** Format a millisecond timestamp as `YYYY-MM-DD HH:mm:ss` in the chart display timezone. */
export function formatDisplayTimestamp(timestamp: number, timezone?: string | null): string | null {
  if (!Number.isFinite(timestamp)) return null;
  try {
    const parts = timezoneFormatter(resolveExportTimezone(timezone)).formatToParts(new Date(timestamp));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
  } catch {
    return null;
  }
}

export function formatUtcIsoTimestamp(timestamp: number): string | null {
  if (!Number.isFinite(timestamp)) return null;
  try {
    return new Date(timestamp).toISOString();
  } catch {
    return null;
  }
}

export function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Clamp klinecharts' exclusive visible-range coordinates to valid slice boundaries. */
export function normalizeVisibleRangeBounds(
  dataLength: number,
  range?: ExportVisibleRange | null,
): { from: number; to: number; count: number } {
  const length = Math.max(0, Math.floor(dataLength));
  if (!range) return { from: 0, to: length, count: length };

  const rawFrom = Number.isFinite(range.realFrom) ? range.realFrom : range.from;
  const rawTo = Number.isFinite(range.realTo) ? range.realTo : range.to;
  let from = Number.isFinite(rawFrom) ? Math.floor(rawFrom ?? 0) : 0;
  let to = Number.isFinite(rawTo) ? Math.ceil(rawTo ?? length) : length;
  from = Math.min(Math.max(from, 0), length);
  to = Math.min(Math.max(to, 0), length);
  if (to < from) to = from;
  return { from, to, count: to - from };
}

export function isCompareIndicator(indicator: ExportIndicator): boolean {
  return isCompareIndicatorName(indicator.name);
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

export function indicatorBaseName(indicator: ExportIndicator): string {
  return cleanText(indicator.shortName) || cleanText(indicator.name) || "Indicator";
}

export function indicatorParamsText(indicator: ExportIndicator): string {
  if (!Array.isArray(indicator.calcParams) || indicator.calcParams.length === 0) return "";
  const params = indicator.calcParams
    .map((value) => {
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
      if (typeof value === "string") return value.trim();
      if (typeof value === "boolean") return String(value);
      return "";
    })
    .filter(Boolean)
    .join(",");
  return params ? `(${params})` : "";
}

export function normalizeFigureLabel(figure: ExportIndicatorFigure): string {
  const title = cleanText(figure.title).replace(/:+$/, "").trim();
  return title || cleanText(figure.key) || "value";
}

function dedupeColumnName(columnName: string, used: Map<string, number>): string {
  const key = columnName.toLocaleLowerCase();
  const seen = used.get(key) ?? 0;
  used.set(key, seen + 1);
  return seen === 0 ? columnName : `${columnName} #${seen + 1}`;
}

/** Build deterministic, human-readable indicator columns and resolve name collisions. */
export function buildIndicatorColumnDescriptors(
  indicators: readonly ExportIndicator[],
  reservedColumnNames: readonly string[] = [],
): IndicatorColumnDescriptor[] {
  const used = new Map<string, number>();
  for (const reserved of [...BASE_EXPORT_COLUMNS.map((c) => c.key), ...BASE_EXPORT_COLUMNS.map((c) => c.label), ...reservedColumnNames]) {
    used.set(reserved.toLocaleLowerCase(), 1);
  }

  const descriptors: IndicatorColumnDescriptor[] = [];
  for (const indicator of indicators) {
    if (isCompareIndicator(indicator)) {
      // Compare series export their REAL market values: the raw compare close
      // and the percent change from the anchor baseline. The projected `value`
      // figure is an internal drawing device in the main symbol's price domain
      // and must never leak into exported data.
      const base = indicatorBaseName(indicator);
      descriptors.push({
        columnName: dedupeColumnName(`${base} close`, used),
        figureKey: "close",
        indicator,
        isCompare: true,
      });
      descriptors.push({
        columnName: dedupeColumnName(`${base} %`, used),
        figureKey: "pct",
        indicator,
        isCompare: true,
      });
      continue;
    }

    for (const figure of indicator.figures ?? []) {
      if (!figure.key || typeof figure.key !== "string") continue;
      const base = `${indicatorBaseName(indicator)}${indicatorParamsText(indicator)}.${normalizeFigureLabel(figure)}`;
      descriptors.push({
        columnName: dedupeColumnName(base, used),
        figureKey: figure.key,
        indicator,
        isCompare: false,
      });
    }
  }
  return descriptors;
}

function indicatorResultRow(indicator: ExportIndicator, dataIndex: number): Record<string, unknown> | null {
  if (!Array.isArray(indicator.result) || dataIndex < 0) return null;
  const row = indicator.result[dataIndex];
  return row && typeof row === "object" ? (row as Record<string, unknown>) : null;
}

export function indicatorValueAt(
  indicator: ExportIndicator,
  figureKey: string,
  dataIndex: number,
): number | null {
  return finiteNumber(indicatorResultRow(indicator, dataIndex)?.[figureKey]);
}

function styleArray(styles: unknown, key: "lines" | "circles" | "bars"): unknown[] {
  if (!styles || typeof styles !== "object") return [];
  const value = (styles as Record<string, unknown>)[key];
  return Array.isArray(value) ? value : [];
}

function hashText(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function dynamicFigureColor(
  indicator: ExportIndicator,
  figure: ExportIndicatorFigure,
  dataIndex: number,
): string | null {
  if (typeof figure.styles !== "function") return null;
  try {
    const result = Array.isArray(indicator.result) ? indicator.result : [];
    const dynamicStyles = (figure.styles as (params: unknown) => unknown)({
      data: {
        prev: result[dataIndex - 1],
        current: result[dataIndex],
        next: result[dataIndex + 1],
      },
      indicator,
      barSpace: {},
      defaultStyles: undefined,
    });
    if (!dynamicStyles || typeof dynamicStyles !== "object") return null;
    const style = dynamicStyles as { color?: unknown; upColor?: unknown };
    if (typeof style.color === "string") return style.color;
    if (typeof style.upColor === "string") return style.upColor;
  } catch {
    // Dynamic figure callbacks may need real chart geometry; fall back below.
  }
  return null;
}

/** Resolve the figure color when klinecharts exposes one; otherwise use a stable fallback. */
export function indicatorFigureColor(
  indicator: ExportIndicator,
  figure: ExportIndicatorFigure,
  figureIndex: number,
  dataIndex = 0,
): string {
  const dynamicColor = dynamicFigureColor(indicator, figure, dataIndex);
  if (dynamicColor) return dynamicColor;
  const styles = indicator.styles;
  if (figure.type === "circle") {
    const style = styleArray(styles, "circles")[figureIndex] as { upColor?: unknown } | undefined;
    if (typeof style?.upColor === "string") return style.upColor;
  } else if (figure.type === "bar") {
    const style = styleArray(styles, "bars")[figureIndex] as { upColor?: unknown } | undefined;
    if (typeof style?.upColor === "string") return style.upColor;
  } else {
    const style = styleArray(styles, "lines")[figureIndex] as { color?: unknown } | undefined;
    if (typeof style?.color === "string") return style.color;
  }

  if (isCompareIndicator(indicator)) {
    const seed = indicatorBaseName(indicator) || indicator.name || "compare";
    return COMPARE_COLORS[hashText(seed) % COMPARE_COLORS.length];
  }
  return DEFAULT_FIGURE_COLORS[figureIndex % DEFAULT_FIGURE_COLORS.length];
}

/** Extract per-figure values for the docked data window, preserving explicit nulls. */
export function buildDataWindowIndicatorSeries(
  indicators: readonly ExportIndicator[],
  dataIndex: number,
): DataWindowIndicatorSeries[] {
  return indicators.map((indicator, indicatorIndex) => {
    const compare = isCompareIndicator(indicator);
    // Compare series surface their real values — raw close and percent change
    // — never the internal projected drawing price. The color figure reuses
    // the indicator's real first figure so its dynamic style callback (which
    // carries the user's assigned series color) resolves correctly.
    const compareColorFigure: ExportIndicatorFigure =
      indicator.figures?.[0] ?? { key: "value", type: "line" };
    const figures: { key: string; label: string; figure: ExportIndicatorFigure }[] = compare
      ? [
          { key: "close", label: "close", figure: compareColorFigure },
          { key: "pct", label: "%", figure: compareColorFigure },
        ]
      : (indicator.figures ?? [])
          .filter((figure): figure is ExportIndicatorFigure & { key: string } => typeof figure.key === "string" && figure.key.length > 0)
          .map((figure) => ({ key: figure.key, label: normalizeFigureLabel(figure), figure }));

    return {
      id: indicator.id ?? `${indicator.name ?? "indicator"}-${indicatorIndex}`,
      name: indicator.name ?? indicatorBaseName(indicator),
      title: indicatorBaseName(indicator),
      // Compare calcParams carry no user meaning (they are an internal
      // realtime-recalc nonce) — never render them in the data window.
      paramText: compare ? "" : indicatorParamsText(indicator),
      visible: indicator.visible !== false,
      isCompare: compare,
      precision: typeof indicator.precision === "number" && Number.isFinite(indicator.precision) ? indicator.precision : 2,
      values: figures.map((item, figureIndex) => ({
        key: item.key,
        label: item.label,
        value: indicatorValueAt(indicator, item.key, dataIndex),
        color: indicatorFigureColor(indicator, item.figure, figureIndex, dataIndex),
      })),
    };
  });
}

/** Exact binary search for the chart row represented by a crosshair bar. */
export function findDataIndexByTimestamp(
  dataList: readonly KLineData[],
  timestamp: number,
): number | null {
  if (!Number.isFinite(timestamp)) return null;
  let low = 0;
  let high = dataList.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const value = dataList[middle]?.timestamp;
    if (value === timestamp) return middle;
    if (typeof value !== "number" || value < timestamp) low = middle + 1;
    else high = middle - 1;
  }
  return null;
}

export function calculateBarChange(bar: Pick<KLineData, "open" | "close">): {
  change: number | null;
  changePercent: number | null;
} {
  const open = finiteNumber(bar.open);
  const close = finiteNumber(bar.close);
  if (open == null || close == null) return { change: null, changePercent: null };
  const change = close - open;
  return {
    change,
    changePercent: open !== 0 ? (change / open) * 100 : null,
  };
}

/** Prepare rows once, retaining original chart indexes so visible slices align with indicator results. */
export function buildChartDataExport(options: BuildChartDataExportOptions): PreparedChartDataExport {
  const timezone = resolveExportTimezone(options.timezone);
  const indicators = options.indicators ?? [];
  const indicatorColumns = buildIndicatorColumnDescriptors(indicators);
  const bounds = normalizeVisibleRangeBounds(options.dataList.length, options.range);
  const startIndex = Number.isFinite(options.startIndex)
    ? Math.max(0, Math.floor(options.startIndex ?? 0))
    : 0;

  const rows: ChartDataExportRow[] = [];
  for (let localIndex = bounds.from; localIndex < bounds.to; localIndex += 1) {
    const bar = options.dataList[localIndex];
    const chartIndex = startIndex + localIndex;
    const timestamp = finiteNumber(bar?.timestamp);
    const row: ChartDataExportRow = {
      date: timestamp == null ? null : formatUtcIsoTimestamp(timestamp),
      open: finiteNumber(bar?.open),
      high: finiteNumber(bar?.high),
      low: finiteNumber(bar?.low),
      close: finiteNumber(bar?.close),
      volume: finiteNumber(bar?.volume),
      displayDate: timestamp == null ? null : formatDisplayTimestamp(timestamp, timezone),
      timezone,
    };

    for (const column of indicatorColumns) {
      row[column.columnName] = indicatorValueAt(column.indicator, column.figureKey, chartIndex);
    }
    rows.push(row);
  }

  const columns = [
    ...BASE_EXPORT_COLUMNS,
    ...indicatorColumns.map((column) => ({ key: column.columnName, label: column.columnName })),
  ];
  return { columns, rows };
}

function delimitedCell(value: ChartExportScalar, delimiter: string): string {
  if (value == null) return "";
  const text = String(value);
  if (
    text.includes("\"") ||
    text.includes("\n") ||
    text.includes("\r") ||
    text.includes(delimiter)
  ) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

export function serializeDelimitedExport(
  prepared: PreparedChartDataExport,
  delimiter: "," | "\t",
): string {
  const header = prepared.columns.map((column) => delimitedCell(column.label, delimiter)).join(delimiter);
  const lines = prepared.rows.map((row) =>
    prepared.columns.map((column) => delimitedCell(row[column.key] ?? null, delimiter)).join(delimiter),
  );
  return [header, ...lines].join("\n");
}

export function serializeChartDataExport(
  prepared: PreparedChartDataExport,
  format: ExportFormat,
): string {
  if (format === "json") return JSON.stringify(prepared.rows, null, 2);
  return serializeDelimitedExport(prepared, format === "csv" ? "," : "\t");
}

export function mimeTypeForExportFormat(format: ExportFormat): string {
  if (format === "json") return "application/json";
  if (format === "tsv") return "text/tab-separated-values";
  return "text/csv";
}

function sanitizeFilePart(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "chart";
}

export function chartExportFilename(
  ticker: string | undefined,
  format: ExportFormat,
  scope: "all" | "visible" | "bar" = "all",
): string {
  const date = new Date().toISOString().slice(0, 10);
  const prefix = sanitizeFilePart(ticker ?? "chart");
  const suffix = scope === "all" ? "" : `_${scope}`;
  return `${prefix}${suffix}_${date}.${format}`;
}

/** Browser download helper. Returns false outside a document environment. */
export function downloadTextFile(filename: string, content: string, mimeType: string): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}
