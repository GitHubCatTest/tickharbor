import type { ChartCell } from "../../core/headless/workspace/types";

export type WorkspaceLayoutId = "1x1" | "2x1" | "2x2";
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
    id: "2x2",
    label: "2 × 2 grid",
    shortLabel: "2 × 2",
    description: "Four independent charts",
    rows: 2,
    columns: 2,
    cellIds: ["chart-1", "chart-2", "chart-3", "chart-4"],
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

const PREFERRED_CELL_PERIOD_LABELS = ["15m", "1H", "4H", "D"] as const;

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
