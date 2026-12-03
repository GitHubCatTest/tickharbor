import { DEFAULT_PERIODS, normalizeTerminalPeriod } from "../../core/headless/data/periods";
import type { ChartCell } from "../../core/headless/workspace/types";

export type WorkspaceLayoutId =
  | "1x1"
  | "2x1"
  | "1x2"
  | "2x2"
  | "3x1"
  | "1x3"
  | "3x2"
  | "2x3"
  | "4x2"
  | "2x4"
  | "4x4";
export type WorkspaceNavigationDirection = "left" | "right" | "up" | "down";

export interface WorkspaceLayoutDefinition {
  id: WorkspaceLayoutId;
  label: string;
  shortLabel: string;
  description: string;
  rows: number;
  columns: number;
  cellIds: readonly string[];
}


function chartCellIds(count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => `chart-${index + 1}`);
}

export const WORKSPACE_LAYOUTS: readonly WorkspaceLayoutDefinition[] = [
  {
    id: "1x1",
    label: "Single chart",
    shortLabel: "1 × 1",
    description: "One full-size chart",
    rows: 1,
    columns: 1,
    cellIds: ["chart-1"],
  },
  {
    id: "2x1",
    label: "2 × 1 split",
    shortLabel: "2 × 1",
    description: "Two charts side by side",
    rows: 1,
    columns: 2,
    cellIds: ["chart-1", "chart-2"],
  },
  {
    id: "1x2",
    label: "1 × 2 stack",
    shortLabel: "1 × 2",
    description: "Two charts stacked vertically",
    rows: 2,
    columns: 1,
    cellIds: ["chart-1", "chart-2"],
  },
  {
    id: "2x2",
    label: "2 × 2 grid",
    shortLabel: "2 × 2",
    description: "Four independent charts",
    rows: 2,
    columns: 2,
    cellIds: ["chart-1", "chart-2", "chart-3", "chart-4"],
  },
  {
    id: "3x1",
    label: "3 × 1 split",
    shortLabel: "3 × 1",
    description: "Three charts side by side",
    rows: 1,
    columns: 3,
    cellIds: ["chart-1", "chart-2", "chart-3"],
  },
  {
    id: "1x3",
    label: "1 × 3 stack",
    shortLabel: "1 × 3",
    description: "Three charts stacked vertically",
    rows: 3,
    columns: 1,
    cellIds: ["chart-1", "chart-2", "chart-3"],
  },
  {
    id: "3x2",
    label: "3 × 2 grid",
    shortLabel: "3 × 2",
    description: "Six charts in a wide grid",
    rows: 2,
    columns: 3,
    cellIds: [
      "chart-1",
      "chart-2",
      "chart-3",
      "chart-4",
      "chart-5",
      "chart-6",
    ],
  },
  {
    id: "2x3",
    label: "2 × 3 grid",
    shortLabel: "2 × 3",
    description: "Six charts in a tall grid",
    rows: 3,
    columns: 2,
    cellIds: [
      "chart-1",
      "chart-2",
      "chart-3",
      "chart-4",
      "chart-5",
      "chart-6",
    ],
  },
  {
    id: "4x2",
    label: "4 × 2 grid",
    shortLabel: "4 × 2",
    description: "Eight charts in a wide grid",
    rows: 2,
    columns: 4,
    cellIds: chartCellIds(8),
  },
  {
    id: "2x4",
    label: "2 × 4 grid",
    shortLabel: "2 × 4",
    description: "Eight charts in a tall grid",
    rows: 4,
    columns: 2,
    cellIds: chartCellIds(8),
  },
  {
    id: "4x4",
    label: "4 × 4 grid",
    shortLabel: "4 × 4",
    description: "Sixteen charts in a professional grid",
    rows: 4,
    columns: 4,
    cellIds: chartCellIds(16),
  },
];

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayoutId = "1x1";

export function normalizeWorkspaceLayoutId(value: unknown): WorkspaceLayoutId {
  return typeof value === "string" &&
    WORKSPACE_LAYOUTS.some((layout) => layout.id === value)
    ? (value as WorkspaceLayoutId)
    : DEFAULT_WORKSPACE_LAYOUT;
}

export function getWorkspaceLayout(id: WorkspaceLayoutId): WorkspaceLayoutDefinition {
  return (
    WORKSPACE_LAYOUTS.find((layout) => layout.id === id) ??
    WORKSPACE_LAYOUTS[0]
  );
}

export interface WorkspaceCellSeed {
  symbol: ChartCell["symbol"];
  period: ChartCell["period"];
  periods?: readonly ChartCell["period"][];
}

const PREFERRED_CELL_PERIOD_LABELS = ["15m", "1H", "4H", "D", "1m", "W"] as const;

function samePeriod(a: ChartCell["period"], b: ChartCell["period"]): boolean {
  return a.span === b.span && a.type === b.type;
}

function periodForNewCell(
  seed: WorkspaceCellSeed,
  index: number,
  usedPeriods: ChartCell["period"][],
): ChartCell["period"] {
  if (index === 0) return seed.period;

  const available = seed.periods ?? [];
  const preferredLabel = PREFERRED_CELL_PERIOD_LABELS[index];
  const preferred = available.find((period) => period.label === preferredLabel);
  if (preferred && !usedPeriods.some((used) => samePeriod(used, preferred))) {
    return preferred;
  }

  return (
    available.find(
      (period) => !usedPeriods.some((used) => samePeriod(used, period)),
    ) ?? seed.period
  );
}

/**
 * Build the cells required by a layout while preserving any existing cell
 * objects by id. Preserving object identity lets the workspace reducer treat
 * unchanged layout reconciliations as no-ops and keeps unmounted chart state
 * eligible for restoration when a larger layout is selected again.
 */
export function createWorkspaceCells(
  layoutId: WorkspaceLayoutId,
  existingCells: readonly ChartCell[],
  seed: WorkspaceCellSeed,
): ChartCell[] {
  const layout = getWorkspaceLayout(layoutId);
  const existingById = new Map(existingCells.map((cell) => [cell.id, cell]));
  const usedPeriods: ChartCell["period"][] = [];

  return layout.cellIds.map((id, index) => {
    const existing = existingById.get(id);
    if (existing) {
      usedPeriods.push(existing.period);
      return existing;
    }

    const period = periodForNewCell(seed, index, usedPeriods);
    usedPeriods.push(period);
    return {
      id,
      symbol: { ...seed.symbol },
      period: { ...period },
    };
  });
}

/** Row-major keyboard navigation inside a logical workspace grid. */
export function getAdjacentWorkspaceCellId(
  layoutId: WorkspaceLayoutId,
  cellId: string,
  direction: WorkspaceNavigationDirection,
): string | null {
  const layout = getWorkspaceLayout(layoutId);
  const index = layout.cellIds.indexOf(cellId);
  if (index === -1) return null;

  const row = Math.floor(index / layout.columns);
  const column = index % layout.columns;
  let nextRow = row;
  let nextColumn = column;

  if (direction === "left") nextColumn -= 1;
  if (direction === "right") nextColumn += 1;
  if (direction === "up") nextRow -= 1;
  if (direction === "down") nextRow += 1;

  if (
    nextRow < 0 ||
    nextRow >= layout.rows ||
    nextColumn < 0 ||
    nextColumn >= layout.columns
  ) {
    return null;
  }

  return layout.cellIds[nextRow * layout.columns + nextColumn] ?? null;
}

export const MIN_WORKSPACE_TRACK_RATIO = 0.12;
export const WORKSPACE_RESIZE_KEYBOARD_STEP = 0.05;

export interface WorkspaceGridRatios {
  columns: number[];
  rows: number[];
}

export type WorkspaceRatiosSnapshot = Partial<
  Record<WorkspaceLayoutId, WorkspaceGridRatios>
>;

const RATIO_EPSILON = 1e-9;

function sumRatios(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function createEqualWorkspaceTrackRatios(count: number): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  return Array.from({ length: count }, () => 1 / count);
}

function enforceMinimumTrackRatios(
  weights: readonly number[],
  minimumRatio: number,
): number[] {
  const result = Array.from({ length: weights.length }, () => 0);
  let remainingRatio = 1;
  let remaining = weights.map((weight, index) => ({ weight, index }));

  while (remaining.length > 0) {
    const weightSum = remaining.reduce((total, item) => total + item.weight, 0);
    if (weightSum <= RATIO_EPSILON) {
      const share = remainingRatio / remaining.length;
      remaining.forEach((item) => {
        result[item.index] = share;
      });
      break;
    }

    const constrained = remaining.filter(
      (item) =>
        (item.weight / weightSum) * remainingRatio <
        minimumRatio - RATIO_EPSILON,
    );
    if (constrained.length === 0) {
      remaining.forEach((item) => {
        result[item.index] = (item.weight / weightSum) * remainingRatio;
      });
      break;
    }

    const constrainedIndexes = new Set<number>();
    constrained.forEach((item) => {
      constrainedIndexes.add(item.index);
      result[item.index] = minimumRatio;
    });
    remainingRatio = Math.max(
      0,
      remainingRatio - minimumRatio * constrained.length,
    );
    remaining = remaining.filter((item) => !constrainedIndexes.has(item.index));
  }

  const total = sumRatios(result);
  if (total > RATIO_EPSILON && Math.abs(total - 1) > RATIO_EPSILON) {
    let largestIndex = 0;
    result.forEach((value, index) => {
      if (value > result[largestIndex]) largestIndex = index;
    });
    result[largestIndex] += 1 - total;
  }
  return result;
}

export function normalizeWorkspaceTrackRatios(
  value: unknown,
  count: number,
  minimumRatio = MIN_WORKSPACE_TRACK_RATIO,
): number[] {
  const fallback = createEqualWorkspaceTrackRatios(count);
  if (!Number.isInteger(count) || count <= 0) return [];
  if (!Array.isArray(value) || value.length !== count) return fallback;
  if (
    value.some(
      (entry) =>
        typeof entry !== "number" || !Number.isFinite(entry) || entry <= 0,
    )
  ) {
    return fallback;
  }

  const total = sumRatios(value);
  if (!Number.isFinite(total) || total <= 0) return fallback;
  const weights = value.map((entry) => entry / total);
  if (minimumRatio <= 0 || minimumRatio * count >= 1) return weights;
  return enforceMinimumTrackRatios(weights, minimumRatio);
}

export function workspaceTrackRatiosEqual(
  a: readonly number[],
  b: readonly number[],
): boolean {
  return (
    a.length === b.length &&
    a.every((value, index) => Math.abs(value - b[index]) < RATIO_EPSILON)
  );
}

export function adjustWorkspaceTrackRatios(
  ratios: readonly number[],
  separatorIndex: number,
  delta: number,
  minimumRatio = MIN_WORKSPACE_TRACK_RATIO,
): number[] {
  const normalized = normalizeWorkspaceTrackRatios(
    ratios,
    ratios.length,
    minimumRatio,
  );
  if (
    !Number.isFinite(delta) ||
    separatorIndex < 0 ||
    separatorIndex >= normalized.length - 1
  ) {
    return normalized;
  }

  const before = normalized[separatorIndex];
  const after = normalized[separatorIndex + 1];
  const effectiveDelta = Math.min(
    Math.max(delta, minimumRatio - before),
    after - minimumRatio,
  );
  if (Math.abs(effectiveDelta) < RATIO_EPSILON) return normalized;

  const next = [...normalized];
  next[separatorIndex] = before + effectiveDelta;
  next[separatorIndex + 1] = after - effectiveDelta;
  return next;
}

export function buildWorkspaceGridTemplate(
  ratios: readonly number[],
  separatorSizePx: number,
): string {
  if (ratios.length === 0) return "";
  const normalized = normalizeWorkspaceTrackRatios(ratios, ratios.length);
  const separatorSize = Math.max(0, separatorSizePx);
  const tracks: string[] = [];
  normalized.forEach((ratio, index) => {
    tracks.push(`minmax(0, ${Number(ratio.toFixed(6))}fr)`);
    if (index < normalized.length - 1) tracks.push(`${separatorSize}px`);
  });
  return tracks.join(" ");
}

export function normalizeWorkspaceRatiosSnapshot(
  value: unknown,
): WorkspaceRatiosSnapshot {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const snapshot: WorkspaceRatiosSnapshot = {};

  WORKSPACE_LAYOUTS.forEach((layout) => {
    const entry = record[layout.id];
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return;
    const ratios = entry as Record<string, unknown>;
    snapshot[layout.id] = {
      columns: normalizeWorkspaceTrackRatios(ratios.columns, layout.columns),
      rows: normalizeWorkspaceTrackRatios(ratios.rows, layout.rows),
    };
  });
  return snapshot;
}

export function resolveWorkspaceLayoutRatios(
  snapshot: WorkspaceRatiosSnapshot | null | undefined,
  layoutId: WorkspaceLayoutId,
): WorkspaceGridRatios {
  const layout = getWorkspaceLayout(layoutId);
  const entry = snapshot?.[layout.id];
  return {
    columns: normalizeWorkspaceTrackRatios(entry?.columns, layout.columns),
    rows: normalizeWorkspaceTrackRatios(entry?.rows, layout.rows),
  };
}

const WORKSPACE_CELL_IDS = new Set(
  WORKSPACE_LAYOUTS.flatMap((layout) => layout.cellIds),
);
const MAX_WORKSPACE_CELLS = Math.max(
  ...WORKSPACE_LAYOUTS.map((layout) => layout.cellIds.length),
);

function normalizedPersistedSymbol(value: unknown): ChartCell["symbol"] | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 32);
  const symbol: Record<string, unknown> = {};
  for (const [key, entryValue] of entries) {
    if (key === "__proto__" || key === "prototype" || key === "constructor") continue;
    if (
      typeof entryValue === "string" ||
      typeof entryValue === "number" ||
      typeof entryValue === "boolean" ||
      entryValue === null
    ) {
      symbol[key] = entryValue;
    }
  }
  if (typeof symbol.ticker !== "string" || symbol.ticker.trim().length === 0) {
    return null;
  }
  return symbol as ChartCell["symbol"];
}

function normalizedPersistedPeriod(value: unknown): ChartCell["period"] | null {
  return normalizeTerminalPeriod(value);
}

/**
 * Validate a persisted workspace-cell snapshot. Only known grid cell ids and
 * canonical app periods are restored; symbol metadata is limited to scalar
 * JSON values so hostile or corrupt localStorage cannot inject object graphs.
 */
export function normalizeWorkspaceCellSnapshot(value: unknown): ChartCell[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const cells: ChartCell[] = [];
  for (const entry of value) {
    if (cells.length >= MAX_WORKSPACE_CELLS) break;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== "string" || !WORKSPACE_CELL_IDS.has(record.id)) continue;
    if (seen.has(record.id)) continue;
    const symbol = normalizedPersistedSymbol(record.symbol);
    const period = normalizedPersistedPeriod(record.period);
    if (!symbol || !period) continue;
    seen.add(record.id);
    cells.push({ id: record.id, symbol, period });
  }
  return cells;
}

export interface WorkspaceSyncSettings {
  crosshair: boolean;
  range: boolean;
  zoom: boolean;
  symbol: boolean;
  interval: boolean;
}

export const DEFAULT_WORKSPACE_SYNC_SETTINGS: WorkspaceSyncSettings = {
  crosshair: true,
  range: false,
  zoom: false,
  symbol: false,
  interval: false,
};

export function normalizeWorkspaceSyncSettings(value: unknown): WorkspaceSyncSettings {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};

  return {
    crosshair:
      typeof record.crosshair === "boolean"
        ? record.crosshair
        : DEFAULT_WORKSPACE_SYNC_SETTINGS.crosshair,
    range:
      typeof record.range === "boolean"
        ? record.range
        : DEFAULT_WORKSPACE_SYNC_SETTINGS.range,
    zoom:
      typeof record.zoom === "boolean"
        ? record.zoom
        : DEFAULT_WORKSPACE_SYNC_SETTINGS.zoom,
    symbol:
      typeof record.symbol === "boolean"
        ? record.symbol
        : DEFAULT_WORKSPACE_SYNC_SETTINGS.symbol,
    interval:
      typeof record.interval === "boolean"
        ? record.interval
        : DEFAULT_WORKSPACE_SYNC_SETTINGS.interval,
  };
}
