import { deriveScreenerValues, screenerMetricValue } from "./screener-derived";
import type {
  ScreenerColumnLayout,
  ScreenerExportColumnKey,
  ScreenerSort,
  ScreenerSortKey,
  ScreenerTicker,
} from "./types";

const collator = new Intl.Collator("en", { sensitivity: "base" });

export interface ScreenerColumnDefinition {
  key: ScreenerSortKey;
  labelKey: string;
  align: "left" | "right";
  /** Default rendered width in CSS pixels at the terminal's dense density. */
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
}

export const SCREENER_COLUMNS: readonly ScreenerColumnDefinition[] = [
  { key: "symbol", labelKey: "screener.col.symbol", align: "left", defaultWidth: 168, minWidth: 112, maxWidth: 320 },
  { key: "price", labelKey: "screener.col.price", align: "right", defaultWidth: 86, minWidth: 64, maxWidth: 180 },
  { key: "change", labelKey: "screener.col.change", align: "right", defaultWidth: 76, minWidth: 60, maxWidth: 160 },
  { key: "changeAbs", labelKey: "screener.col.changeAbs", align: "right", defaultWidth: 82, minWidth: 64, maxWidth: 170 },
  { key: "volume", labelKey: "screener.col.volume", align: "right", defaultWidth: 88, minWidth: 68, maxWidth: 180 },
  { key: "volumeValue", labelKey: "screener.col.volumeValue", align: "right", defaultWidth: 96, minWidth: 72, maxWidth: 190 },
  { key: "high", labelKey: "screener.col.high", align: "right", defaultWidth: 86, minWidth: 64, maxWidth: 180 },
  { key: "low", labelKey: "screener.col.low", align: "right", defaultWidth: 86, minWidth: 64, maxWidth: 180 },
  { key: "rangePercent", labelKey: "screener.col.rangePercent", align: "right", defaultWidth: 78, minWidth: 64, maxWidth: 160 },
  { key: "distanceFromHigh", labelKey: "screener.col.distanceFromHigh", align: "right", defaultWidth: 82, minWidth: 64, maxWidth: 170 },
  { key: "distanceFromLow", labelKey: "screener.col.distanceFromLow", align: "right", defaultWidth: 82, minWidth: 64, maxWidth: 170 },
  { key: "volatilityProxy", labelKey: "screener.col.volatilityProxy", align: "right", defaultWidth: 84, minWidth: 66, maxWidth: 170 },
  { key: "source", labelKey: "screener.col.source", align: "left", defaultWidth: 78, minWidth: 62, maxWidth: 150 },
  { key: "exchange", labelKey: "screener.col.exchange", align: "left", defaultWidth: 94, minWidth: 72, maxWidth: 180 },
];

const SCREENER_COLUMN_BY_KEY = new Map(
  SCREENER_COLUMNS.map((column) => [column.key, column]),
);

export const DEFAULT_VISIBLE_SCREENER_COLUMNS: ScreenerSortKey[] = [
  "symbol",
  "price",
  "change",
  "volumeValue",
  "high",
  "low",
];

export const DEFAULT_SCREENER_SORT: ScreenerSort = {
  key: "volumeValue",
  direction: "desc",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validScreenerColumnKey(value: unknown): value is ScreenerSortKey {
  return typeof value === "string" && SCREENER_COLUMN_BY_KEY.has(value as ScreenerSortKey);
}

function uniqueValidColumnKeys(value: unknown): ScreenerSortKey[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<ScreenerSortKey>();
  const output: ScreenerSortKey[] = [];
  for (const item of value) {
    if (!validScreenerColumnKey(item) || seen.has(item)) continue;
    seen.add(item);
    output.push(item);
  }
  return output;
}

function completeColumnOrder(keys: readonly ScreenerSortKey[]): ScreenerSortKey[] {
  const order = [...keys];
  if (!order.includes("symbol")) order.unshift("symbol");
  const seen = new Set(order);
  for (const column of SCREENER_COLUMNS) {
    if (!seen.has(column.key)) order.push(column.key);
  }
  return order;
}

export function createDefaultScreenerColumnLayout(): ScreenerColumnLayout {
  const visible = new Set(DEFAULT_VISIBLE_SCREENER_COLUMNS);
  return {
    order: SCREENER_COLUMNS.map((column) => column.key),
    hidden: SCREENER_COLUMNS.filter((column) => !visible.has(column.key)).map(
      (column) => column.key,
    ),
    widths: {},
  };
}

export function normalizeScreenerColumnLayout(input: unknown): ScreenerColumnLayout {
  // `screener.columns` originally persisted only the visible column array.
  // Treat that array as ordered visible keys and append hidden columns in
  // canonical order, preserving existing browser-local preferences.
  if (Array.isArray(input)) {
    const visibleKeys = uniqueValidColumnKeys(input);
    const effectiveVisible =
      visibleKeys.length > 0 ? visibleKeys : [...DEFAULT_VISIBLE_SCREENER_COLUMNS];
    if (!effectiveVisible.includes("symbol")) effectiveVisible.unshift("symbol");
    const visible = new Set(effectiveVisible);
    const canonicalVisible = SCREENER_COLUMNS.filter((column) =>
      visible.has(column.key),
    ).map((column) => column.key);
    const isCanonicalVisibleOrder =
      effectiveVisible.length === canonicalVisible.length &&
      effectiveVisible.every((key, index) => key === canonicalVisible[index]);
    return {
      order: isCanonicalVisibleOrder
        ? SCREENER_COLUMNS.map((column) => column.key)
        : completeColumnOrder(effectiveVisible),
      hidden: SCREENER_COLUMNS.filter((column) => !visible.has(column.key)).map(
        (column) => column.key,
      ),
      widths: {},
    };
  }

  if (!isRecord(input)) return createDefaultScreenerColumnLayout();
  const order = completeColumnOrder(uniqueValidColumnKeys(input.order));

  let hidden: ScreenerSortKey[] = uniqueValidColumnKeys(input.hidden).filter(
    (key) => key !== "symbol",
  );
  if (!Array.isArray(input.hidden)) {
    if (Array.isArray(input.visible)) {
      const visible = new Set(uniqueValidColumnKeys(input.visible));
      visible.add("symbol");
      hidden = SCREENER_COLUMNS.filter((column) => !visible.has(column.key)).map(
        (column) => column.key,
      );
    } else {
      hidden = createDefaultScreenerColumnLayout().hidden;
    }
  }

  const widths: ScreenerColumnLayout["widths"] = {};
  if (isRecord(input.widths)) {
    for (const column of SCREENER_COLUMNS) {
      const width = input.widths[column.key];
      if (typeof width === "number" && Number.isFinite(width)) {
        widths[column.key] = clampScreenerColumnWidth(column.key, width);
      }
    }
  }

  return { order, hidden, widths };
}

export function orderedScreenerColumns(
  layoutInput: unknown,
): ScreenerColumnDefinition[] {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  return layout.order
    .map((key) => SCREENER_COLUMN_BY_KEY.get(key))
    .filter((column): column is ScreenerColumnDefinition => column != null);
}

export function visibleScreenerColumns(
  layoutInput: unknown,
): ScreenerColumnDefinition[] {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  const hidden = new Set(layout.hidden);
  return orderedScreenerColumns(layout).filter((column) => !hidden.has(column.key));
}

export function clampScreenerColumnWidth(
  key: ScreenerSortKey,
  width: number,
): number {
  const column = SCREENER_COLUMN_BY_KEY.get(key);
  if (!column || !Number.isFinite(width)) return column?.defaultWidth ?? 88;
  return Math.round(Math.min(column.maxWidth, Math.max(column.minWidth, width)));
}

export function screenerColumnWidth(
  layoutInput: unknown,
  key: ScreenerSortKey,
): number {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  const stored = layout.widths[key];
  return typeof stored === "number"
    ? clampScreenerColumnWidth(key, stored)
    : (SCREENER_COLUMN_BY_KEY.get(key)?.defaultWidth ?? 88);
}

export function toggleScreenerColumnLayout(
  layoutInput: unknown,
  key: ScreenerSortKey,
): ScreenerColumnLayout {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  if (key === "symbol") return layout;
  const hidden = layout.hidden.includes(key)
    ? layout.hidden.filter((column) => column !== key)
    : [...layout.hidden, key];
  return { ...layout, hidden };
}

export function moveScreenerColumn(
  layoutInput: unknown,
  key: ScreenerSortKey,
  offset: number,
): ScreenerColumnLayout {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  const from = layout.order.indexOf(key);
  if (from < 0 || !Number.isFinite(offset) || offset === 0) return layout;

  // Header keyboard reordering acts on the user's visible column sequence.
  // Hidden columns may exist between two visible columns in the full canonical
  // order; crossing one of those invisible entries must not consume a keypress.
  if (!layout.hidden.includes(key)) {
    const hidden = new Set(layout.hidden);
    const visibleOrder = layout.order.filter((column) => !hidden.has(column));
    const visibleFrom = visibleOrder.indexOf(key);
    const visibleTo = Math.max(
      0,
      Math.min(visibleOrder.length - 1, visibleFrom + Math.trunc(offset)),
    );
    if (visibleTo !== visibleFrom) {
      const targetKey = visibleOrder[visibleTo];
      return reorderScreenerColumn(
        layout,
        key,
        targetKey,
        offset > 0 ? "after" : "before",
      );
    }
    return layout;
  }

  const to = Math.max(0, Math.min(layout.order.length - 1, from + Math.trunc(offset)));
  if (to === from) return layout;
  const order = [...layout.order];
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  return { ...layout, order };
}

export function reorderScreenerColumn(
  layoutInput: unknown,
  sourceKey: ScreenerSortKey,
  targetKey: ScreenerSortKey,
  position: "before" | "after" = "before",
): ScreenerColumnLayout {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  if (sourceKey === targetKey) return layout;
  if (!layout.order.includes(sourceKey) || !layout.order.includes(targetKey)) {
    return layout;
  }
  const order = layout.order.filter((key) => key !== sourceKey);
  const targetIndex = order.indexOf(targetKey);
  order.splice(position === "after" ? targetIndex + 1 : targetIndex, 0, sourceKey);
  return { ...layout, order };
}

export function resizeScreenerColumn(
  layoutInput: unknown,
  key: ScreenerSortKey,
  width: number,
): ScreenerColumnLayout {
  const layout = normalizeScreenerColumnLayout(layoutInput);
  return {
    ...layout,
    widths: {
      ...layout.widths,
      [key]: clampScreenerColumnWidth(key, width),
    },
  };
}

export function normalizeVisibleScreenerColumns(value: unknown): ScreenerSortKey[] {
  const requested = new Set(
    Array.isArray(value)
      ? value.filter(
          (key): key is ScreenerSortKey =>
            typeof key === "string" &&
            SCREENER_COLUMNS.some((column) => column.key === key),
        )
      : DEFAULT_VISIBLE_SCREENER_COLUMNS,
  );
  if (requested.size === 0) return [...DEFAULT_VISIBLE_SCREENER_COLUMNS];
  requested.add("symbol");
  return SCREENER_COLUMNS.filter((column) => requested.has(column.key)).map(
    (column) => column.key,
  );
}

export function toggleScreenerColumn(
  visibleColumns: readonly ScreenerSortKey[],
  key: ScreenerSortKey,
): ScreenerSortKey[] {
  if (key === "symbol") return normalizeVisibleScreenerColumns(visibleColumns);
  const next = visibleColumns.includes(key)
    ? visibleColumns.filter((column) => column !== key)
    : [...visibleColumns, key];
  return normalizeVisibleScreenerColumns(next);
}

export function normalizeScreenerSort(value: unknown): ScreenerSort {
  if (
    !isRecord(value) ||
    !validScreenerColumnKey(value.key) ||
    (value.direction !== "asc" && value.direction !== "desc")
  ) {
    return { ...DEFAULT_SCREENER_SORT };
  }
  return {
    key: value.key,
    direction: value.direction,
  };
}

export function nextScreenerSort(
  current: ScreenerSort,
  key: ScreenerSortKey,
): ScreenerSort {
  if (current.key === key) {
    return { key, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  const textColumn = key === "symbol" || key === "source" || key === "exchange";
  return { key, direction: textColumn ? "asc" : "desc" };
}

export const SCREENER_REFRESH_OPTIONS_MS = [0, 5_000, 15_000, 30_000, 60_000] as const;

export function normalizeScreenerRefreshMs(value: unknown): number {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return (SCREENER_REFRESH_OPTIONS_MS as readonly number[]).includes(numeric)
    ? numeric
    : 15_000;
}

export const SCREENER_EXPORT_COLUMNS: ReadonlyArray<{
  key: ScreenerExportColumnKey;
  labelKey: string;
}> = [
  { key: "symbol", labelKey: "screener.col.symbol" },
  { key: "name", labelKey: "screener.col.name" },
  { key: "source", labelKey: "screener.col.source" },
  { key: "exchange", labelKey: "screener.col.exchange" },
  { key: "price", labelKey: "screener.col.price" },
  { key: "change", labelKey: "screener.col.change" },
  { key: "changeAbs", labelKey: "screener.col.changeAbs" },
  { key: "volume", labelKey: "screener.col.volume" },
  { key: "volumeValue", labelKey: "screener.col.volumeValue" },
  { key: "high", labelKey: "screener.col.high" },
  { key: "low", labelKey: "screener.col.low" },
  { key: "rangePercent", labelKey: "screener.col.rangePercent" },
  { key: "distanceFromHigh", labelKey: "screener.col.distanceFromHigh" },
  { key: "distanceFromLow", labelKey: "screener.col.distanceFromLow" },
  { key: "volatilityProxy", labelKey: "screener.col.volatilityProxy" },
  { key: "updatedAt", labelKey: "screener.col.updatedAt" },
];

function trimDecimalZeros(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function formatCsvNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Object.is(value, -0)) return "0";
  const raw = String(value);
  if (!raw.includes("e")) return trimDecimalZeros(raw);

  const [coefficient, exponentText] = raw.split("e");
  const exponent = Number(exponentText);
  const negative = coefficient.startsWith("-");
  const unsigned = negative ? coefficient.slice(1) : coefficient;
  const fractionDigits = unsigned.split(".")[1]?.length ?? 0;
  const digits = unsigned.replace(".", "");
  const point = digits.length + exponent - fractionDigits;
  let expanded: string;
  if (point <= 0) {
    expanded = `0.${"0".repeat(-point)}${digits}`;
  } else if (point >= digits.length) {
    expanded = `${digits}${"0".repeat(point - digits.length)}`;
  } else {
    expanded = `${digits.slice(0, point)}.${digits.slice(point)}`;
  }
  return `${negative ? "-" : ""}${trimDecimalZeros(expanded)}`;
}

export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value) || /^\s/.test(value) || /\s$/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvValue(row: ScreenerTicker, key: ScreenerExportColumnKey): string {
  switch (key) {
    case "symbol":
      return row.ticker;
    case "name":
      return row.name;
    case "source":
      return row.source;
    case "exchange":
      return row.exchange;
    case "price":
      return formatCsvNumber(row.price);
    case "change":
      return formatCsvNumber(row.changePercent);
    case "changeAbs":
      return formatCsvNumber(deriveScreenerValues(row).changeAbs ?? Number.NaN);
    case "volume":
      return formatCsvNumber(row.volume);
    case "volumeValue":
      return formatCsvNumber(deriveScreenerValues(row).volumeValue ?? Number.NaN);
    case "high":
      return formatCsvNumber(row.high);
    case "low":
      return formatCsvNumber(row.low);
    case "rangePercent":
      return formatCsvNumber(deriveScreenerValues(row).rangePercent ?? Number.NaN);
    case "distanceFromHigh":
      return formatCsvNumber(deriveScreenerValues(row).distanceFromHigh ?? Number.NaN);
    case "distanceFromLow":
      return formatCsvNumber(deriveScreenerValues(row).distanceFromLow ?? Number.NaN);
    case "volatilityProxy":
      return formatCsvNumber(deriveScreenerValues(row).volatilityProxy ?? Number.NaN);
    case "updatedAt": {
      if (!Number.isFinite(row.updatedAt)) return "";
      const date = new Date(row.updatedAt);
      return Number.isNaN(date.getTime()) ? "" : date.toISOString();
    }
  }
}

export interface ScreenerCsvColumn {
  key: ScreenerExportColumnKey;
  label: string;
}

export function buildScreenerCsv(
  rows: readonly ScreenerTicker[],
  columns: readonly ScreenerCsvColumn[],
): string {
  if (columns.length === 0) return "";
  const lines = [columns.map((column) => escapeCsvCell(column.label)).join(",")];
  for (const row of rows) {
    lines.push(
      columns.map((column) => escapeCsvCell(csvValue(row, column.key))).join(","),
    );
  }
  return lines.join("\r\n");
}

export function screenerCsvFilename(date = new Date()): string {
  const iso = date.toISOString();
  return `tickharbor-screener-${iso.slice(0, 10)}-${iso
    .slice(11, 19)
    .replaceAll(":", "")}.csv`;
}

export function toggleScreenerRowSelection(
  selectedIds: readonly string[],
  rowId: string,
): string[] {
  return selectedIds.includes(rowId)
    ? selectedIds.filter((id) => id !== rowId)
    : [...selectedIds, rowId];
}

export function rangeScreenerRowSelection(
  rows: readonly ScreenerTicker[],
  anchorId: string,
  targetId: string,
): string[] {
  const anchorIndex = rows.findIndex((row) => row.id === anchorId);
  const targetIndex = rows.findIndex((row) => row.id === targetId);
  if (anchorIndex < 0 || targetIndex < 0) return [];
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return rows.slice(start, end + 1).map((row) => row.id);
}

export function pruneScreenerRowSelection(
  selectedIds: readonly string[],
  rows: readonly ScreenerTicker[],
): string[] {
  const selected = new Set(selectedIds);
  return rows.filter((row) => selected.has(row.id)).map((row) => row.id);
}

type NumericScreenerSortKey = Exclude<ScreenerSortKey, "symbol" | "source" | "exchange">;

function numericValue(row: ScreenerTicker, key: NumericScreenerSortKey): number {
  return screenerMetricValue(row, key) ?? Number.NaN;
}

function compareTextValues(a: string, b: string): number {
  return collator.compare(a, b);
}

function compareScreenerIdentity(a: ScreenerTicker, b: ScreenerTicker): number {
  return (
    compareTextValues(a.ticker, b.ticker) ||
    compareTextValues(a.source, b.source) ||
    compareTextValues(a.exchange, b.exchange) ||
    compareTextValues(a.id, b.id)
  );
}

export function sortScreenerRows(
  rows: readonly ScreenerTicker[],
  sort: ScreenerSort,
): ScreenerTicker[] {
  const direction = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    let result: number;
    if (sort.key === "symbol") {
      result = compareTextValues(a.ticker, b.ticker);
    } else if (sort.key === "source" || sort.key === "exchange") {
      result = compareTextValues(a[sort.key], b[sort.key]);
    } else {
      const aValue = numericValue(a, sort.key);
      const bValue = numericValue(b, sort.key);
      const aMissing = !Number.isFinite(aValue);
      const bMissing = !Number.isFinite(bValue);
      if (aMissing || bMissing) {
        if (!aMissing || !bMissing) {
          // Missing derived values stay at the bottom in both directions.
          return aMissing ? 1 : -1;
        }
        result = 0;
      } else {
        result = aValue - bValue;
      }
    }
    // Ties are always broken in ascending source-aware identity order, even
    // when the primary direction is descending. This keeps identical tickers
    // on different venues distinct and deterministic instead of depending on
    // response ordering.
    return result * direction || compareScreenerIdentity(a, b);
  });
}

export type ScreenerAssetClassFilter = "asset:crypto" | "asset:traditional";

/** Coarse browser-local market universe used by the screener asset-class tabs. */
export function screenerRowAssetClass(row: ScreenerTicker): "crypto" | "traditional" | "synthetic" {
  if (row.source === "synthetic") return "synthetic";
  return row.source === "yahoo" ? "traditional" : "crypto";
}

export function filterScreenerRows(
  rows: readonly ScreenerTicker[],
  query: string,
  source: string,
): ScreenerTicker[] {
  const q = query.trim().toLowerCase();
  const compactQuery = q.replace(/[-_/\s]/g, "");
  return rows.filter((row) => {
    if (source === "asset:crypto" || source === "asset:traditional") {
      if (screenerRowAssetClass(row) !== source.slice("asset:".length)) return false;
    } else if (source !== "all" && row.source !== source) {
      return false;
    }
    if (!q) return true;
    const ticker = row.ticker.toLowerCase();
    const compactTicker = ticker.replace(/[-_/\s]/g, "");
    return (
      ticker.includes(q) ||
      compactTicker.includes(compactQuery) ||
      row.name.toLowerCase().includes(q) ||
      row.exchange.toLowerCase().includes(q)
    );
  });
}

export function topRowsByVolume(
  rows: readonly ScreenerTicker[],
  count: number,
): ScreenerTicker[] {
  const turnover = (row: ScreenerTicker) => {
    const value = deriveScreenerValues(row).volumeValue ?? row.volume;
    return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
  };
  return [...rows].sort((a, b) => turnover(b) - turnover(a)).slice(0, count);
}

export interface TreemapRect {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface WeightedItem {
  index: number;
  weight: number;
}

function worstAspect(row: readonly WeightedItem[], side: number): number {
  const sum = row.reduce((acc, item) => acc + item.weight, 0);
  const min = Math.min(...row.map((item) => item.weight));
  const max = Math.max(...row.map((item) => item.weight));
  if (sum <= 0 || side <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(
    (side * side * max) / (sum * sum),
    (sum * sum) / (side * side * min),
  );
}

export function squarifiedTreemap(
  weights: readonly number[],
  width: number,
  height: number,
): TreemapRect[] {
  if (width <= 0 || height <= 0 || weights.length === 0) return [];

  const clean = weights.map((weight, index) => ({
    index,
    weight: Number.isFinite(weight) && weight > 0 ? weight : 0,
  }));
  const totalWeight = clean.reduce((acc, item) => acc + item.weight, 0);
  const weighted =
    totalWeight <= 0
      ? clean.map((item) => ({ ...item, weight: 1 }))
      : clean;
  const effectiveTotal = weighted.reduce((acc, item) => acc + item.weight, 0);

  const scale = (width * height) / effectiveTotal;
  const remaining = weighted
    .filter((item) => item.weight > 0)
    .map((item) => ({ ...item, weight: item.weight * scale }))
    .sort((a, b) => b.weight - a.weight);

  const rects: TreemapRect[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let row: WeightedItem[] = [];

  const layoutRow = () => {
    if (row.length === 0) return;
    const rowArea = row.reduce((acc, item) => acc + item.weight, 0);
    if (rowArea <= 0) {
      row = [];
      return;
    }

    if (w >= h) {
      const stripWidth = Math.min(w, rowArea / h);
      let offsetY = y;
      row.forEach((item, rowIndex) => {
        const itemHeight =
          rowIndex === row.length - 1
            ? y + h - offsetY
            : item.weight / stripWidth;
        rects.push({
          index: item.index,
          x,
          y: offsetY,
          width: stripWidth,
          height: Math.max(0, itemHeight),
        });
        offsetY += itemHeight;
      });
      x += stripWidth;
      w = Math.max(0, w - stripWidth);
    } else {
      const stripHeight = Math.min(h, rowArea / w);
      let offsetX = x;
      row.forEach((item, rowIndex) => {
        const itemWidth =
          rowIndex === row.length - 1
            ? x + w - offsetX
            : item.weight / stripHeight;
        rects.push({
          index: item.index,
          x: offsetX,
          y,
          width: Math.max(0, itemWidth),
          height: stripHeight,
        });
        offsetX += itemWidth;
      });
      y += stripHeight;
      h = Math.max(0, h - stripHeight);
    }
    row = [];
  };

  while (remaining.length > 0) {
    const next = remaining[0];
    const side = Math.min(w, h);
    if (
      row.length === 0 ||
      worstAspect([...row, next], side) <= worstAspect(row, side)
    ) {
      row.push(next);
      remaining.shift();
    } else {
      layoutRow();
    }
  }
  layoutRow();

  return rects.sort((a, b) => a.index - b.index);
}
