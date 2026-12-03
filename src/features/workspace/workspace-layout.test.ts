import { test } from "vitest";
import assert from "node:assert/strict";
import { workspaceReducer } from "../../core/headless/workspace/reducer.ts";
import type { WorkspaceState } from "../../core/headless/workspace/types.ts";
import {
  MIN_WORKSPACE_TRACK_RATIO,
  WORKSPACE_LAYOUTS,
  adjustWorkspaceTrackRatios,
  buildWorkspaceGridTemplate,
  createEqualWorkspaceTrackRatios,
  createWorkspaceCells,
  getAdjacentWorkspaceCellId,
  getWorkspaceLayout,
  normalizeWorkspaceCellSnapshot,
  normalizeWorkspaceLayoutId,
  normalizeWorkspaceRatiosSnapshot,
  normalizeWorkspaceSyncSettings,
  normalizeWorkspaceTrackRatios,
  resolveWorkspaceLayoutRatios,
  workspaceTrackRatiosEqual,
} from "./workspace-layout.ts";

const periods = [
  { span: 1, type: "minute", label: "1m" },
  { span: 5, type: "minute", label: "5m" },
  { span: 15, type: "minute", label: "15m" },
  { span: 1, type: "hour", label: "1H" },
  { span: 4, type: "hour", label: "4H" },
  { span: 1, type: "day", label: "D" },
  { span: 1, type: "week", label: "W" },
] as const;

function symbol(ticker: string, source = "binance") {
  return {
    ticker,
    source,
    pricePrecision: 2,
    volumePrecision: 4,
  };
}

const seed = {
  symbol: symbol("BTCUSDT"),
  period: periods[2],
  periods,
};

function ratioSum(ratios: readonly number[]): number {
  return ratios.reduce((total, ratio) => total + ratio, 0);
}

function assertRatiosClose(actual: readonly number[], expected: readonly number[]) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => {
    assert.ok(Math.abs(value - expected[index]) < 1e-9, `ratio ${index}: expected ${expected[index]}, got ${value}`);
  });
}

function workspaceState(
  cells: WorkspaceState["cells"],
  activeCellId: string | null = cells[0]?.id ?? null,
  maximizedCellId: string | null = null,
): WorkspaceState {
  return { cells, activeCellId, maximizedCellId };
}

test("workspace layout definitions are rectangular unique and include expanded layouts", () => {
  assert.equal(new Set(WORKSPACE_LAYOUTS.map((layout) => layout.id)).size, WORKSPACE_LAYOUTS.length);

  WORKSPACE_LAYOUTS.forEach((layout) => {
    assert.ok(layout.rows > 0, `${layout.id} row count`);
    assert.ok(layout.columns > 0, `${layout.id} column count`);
    assert.equal(layout.cellIds.length, layout.rows * layout.columns, `${layout.id} cell count`);
    assert.equal(new Set(layout.cellIds).size, layout.cellIds.length, `${layout.id} duplicate cells`);
  });

  assert.deepEqual(
    WORKSPACE_LAYOUTS.map((layout) => layout.id),
    ["1x1", "2x1", "1x2", "2x2", "3x1", "1x3", "3x2", "2x3", "4x2", "2x4", "4x4"],
  );
  assert.equal(getWorkspaceLayout("3x1").columns, 3);
  assert.equal(getWorkspaceLayout("3x1").rows, 1);
  assert.equal(getWorkspaceLayout("1x3").columns, 1);
  assert.equal(getWorkspaceLayout("1x3").rows, 3);
  assert.equal(getWorkspaceLayout("3x2").cellIds.length, 6);
  assert.equal(getWorkspaceLayout("2x3").cellIds.length, 6);
  assert.equal(getWorkspaceLayout("4x2").cellIds.length, 8);
  assert.equal(getWorkspaceLayout("2x4").cellIds.length, 8);
  assert.equal(getWorkspaceLayout("4x4").cellIds.length, 16);
});

test("normalizeWorkspaceCellSnapshot restores valid cells with canonical periods", () => {
  const cells = normalizeWorkspaceCellSnapshot([
    {
      id: "chart-2",
      symbol: { ticker: "ETHUSDT", source: "hyperliquid", coin: "ETH", nested: { drop: true } },
      period: { span: 1, type: "hour", label: "1H" },
    },
  ]);

  assert.equal(cells.length, 1);
  assert.equal(cells[0].id, "chart-2");
  assert.equal(cells[0].symbol.ticker, "ETHUSDT");
  assert.equal(cells[0].symbol.coin, "ETH");
  assert.equal(cells[0].symbol.nested, undefined);
  assert.deepEqual(cells[0].period, { span: 1, type: "hour", label: "1H" });
});

test("normalizeWorkspaceCellSnapshot accepts expanded layout ids and rejects corrupt entries", () => {
  const valid = {
    id: "chart-1",
    symbol: { ticker: "BTCUSDT" },
    period: { label: "15m" },
  };
  const cells = normalizeWorkspaceCellSnapshot([
    valid,
    { ...valid, id: "chart-1" },
    { ...valid, id: "outside" },
    { ...valid, id: "chart-2", symbol: { source: "missing-ticker" } },
    { ...valid, id: "chart-3", period: { label: "3x" } },
    { ...valid, id: "chart-4", period: { label: "7m" } },
    { ...valid, id: "chart-5" },
    { ...valid, id: "chart-6" },
    { ...valid, id: "chart-8" },
    { ...valid, id: "chart-16" },
    "bad",
  ]);

  assert.deepEqual(
    cells.map((cell) => cell.id),
    ["chart-1", "chart-4", "chart-5", "chart-6", "chart-8", "chart-16"],
  );
  assert.equal(cells[0].period.label, "15m");
  assert.deepEqual(cells[1].period, { span: 7, type: "minute", label: "7m" });
  assert.equal(normalizeWorkspaceCellSnapshot(null).length, 0);
});

test("normalizeWorkspaceLayoutId accepts supported layouts and falls back to single chart", () => {
  WORKSPACE_LAYOUTS.forEach((layout) => {
    assert.equal(normalizeWorkspaceLayoutId(layout.id), layout.id);
  });
  assert.equal(normalizeWorkspaceLayoutId("3x3"), "1x1");
  assert.equal(normalizeWorkspaceLayoutId(null), "1x1");
  assert.equal(normalizeWorkspaceLayoutId({ id: "2x2" }), "1x1");
});

test("createWorkspaceCells creates stable chart ids with distinct default periods", () => {
  const cells = createWorkspaceCells("2x2", [], seed);

  assert.deepEqual(
    cells.map((cell) => cell.id),
    ["chart-1", "chart-2", "chart-3", "chart-4"],
  );
  assert.deepEqual(
    cells.map((cell) => cell.period.label),
    ["15m", "1H", "4H", "D"],
  );
  assert.ok(cells.every((cell) => cell.symbol.ticker === "BTCUSDT"));
});

test("createWorkspaceCells seeds useful distinct periods across six charts", () => {
  const cells = createWorkspaceCells("3x2", [], seed);

  assert.deepEqual(
    cells.map((cell) => cell.id),
    ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5", "chart-6"],
  );
  assert.deepEqual(
    cells.map((cell) => cell.period.label),
    ["15m", "1H", "4H", "D", "1m", "W"],
  );
});

test("createWorkspaceCells preserves existing cell objects by id", () => {
  const existing = {
    id: "chart-1",
    symbol: symbol("ETHUSDT", "bybit"),
    period: periods[5],
  };
  const cells = createWorkspaceCells("2x1", [existing], seed);

  assert.equal(cells[0], existing);
  assert.equal(cells[0].symbol.ticker, "ETHUSDT");
  assert.equal(cells[1].id, "chart-2");
});

test("getAdjacentWorkspaceCellId navigates row-major grids without wrapping", () => {
  assert.equal(getAdjacentWorkspaceCellId("2x1", "chart-1", "right"), "chart-2");
  assert.equal(getAdjacentWorkspaceCellId("2x1", "chart-2", "left"), "chart-1");
  assert.equal(getAdjacentWorkspaceCellId("2x2", "chart-1", "down"), "chart-3");
  assert.equal(getAdjacentWorkspaceCellId("2x2", "chart-3", "right"), "chart-4");
  assert.equal(getAdjacentWorkspaceCellId("2x2", "chart-4", "up"), "chart-2");
  assert.equal(getAdjacentWorkspaceCellId("2x2", "chart-1", "left"), null);
  assert.equal(getAdjacentWorkspaceCellId("2x2", "chart-4", "down"), null);
});

test("getAdjacentWorkspaceCellId follows horizontal vertical and six-chart geometries", () => {
  assert.equal(getAdjacentWorkspaceCellId("3x1", "chart-1", "right"), "chart-2");
  assert.equal(getAdjacentWorkspaceCellId("3x1", "chart-2", "down"), null);
  assert.equal(getAdjacentWorkspaceCellId("1x3", "chart-1", "down"), "chart-2");
  assert.equal(getAdjacentWorkspaceCellId("1x3", "chart-2", "right"), null);
  assert.equal(getAdjacentWorkspaceCellId("3x2", "chart-1", "down"), "chart-4");
  assert.equal(getAdjacentWorkspaceCellId("3x2", "chart-4", "right"), "chart-5");
  assert.equal(getAdjacentWorkspaceCellId("3x2", "chart-6", "up"), "chart-3");
  assert.equal(getAdjacentWorkspaceCellId("2x3", "chart-1", "down"), "chart-3");
  assert.equal(getAdjacentWorkspaceCellId("2x3", "chart-3", "right"), "chart-4");
  assert.equal(getAdjacentWorkspaceCellId("2x3", "chart-6", "up"), "chart-4");
  assert.equal(getAdjacentWorkspaceCellId("4x2", "chart-1", "right"), "chart-2");
  assert.equal(getAdjacentWorkspaceCellId("4x2", "chart-1", "down"), "chart-5");
  assert.equal(getAdjacentWorkspaceCellId("4x2", "chart-8", "up"), "chart-4");
  assert.equal(getAdjacentWorkspaceCellId("2x4", "chart-1", "down"), "chart-3");
  assert.equal(getAdjacentWorkspaceCellId("2x4", "chart-8", "up"), "chart-6");
  assert.equal(getAdjacentWorkspaceCellId("4x4", "chart-1", "down"), "chart-5");
  assert.equal(getAdjacentWorkspaceCellId("4x4", "chart-16", "up"), "chart-12");
  assert.equal(getAdjacentWorkspaceCellId("4x4", "chart-16", "right"), null);
});

test("equal track ratios have the requested length and unit sum", () => {
  assert.deepEqual(createEqualWorkspaceTrackRatios(1), [1]);
  assert.deepEqual(createEqualWorkspaceTrackRatios(2), [0.5, 0.5]);
  assertRatiosClose(createEqualWorkspaceTrackRatios(3), [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(createEqualWorkspaceTrackRatios(0), []);
  assert.deepEqual(createEqualWorkspaceTrackRatios(1.5), []);
});

test("normalizeWorkspaceTrackRatios normalizes valid weights without requiring unit input", () => {
  assertRatiosClose(normalizeWorkspaceTrackRatios([2, 1], 2), [2 / 3, 1 / 3]);
  assertRatiosClose(normalizeWorkspaceTrackRatios([3, 2, 1], 3), [0.5, 1 / 3, 1 / 6]);
  assert.ok(Math.abs(ratioSum(normalizeWorkspaceTrackRatios([7, 3], 2)) - 1) < 1e-9);
});

test("normalizeWorkspaceTrackRatios repairs corrupt values to equal ratios", () => {
  assertRatiosClose(normalizeWorkspaceTrackRatios([0.7], 2), [0.5, 0.5]);
  assertRatiosClose(normalizeWorkspaceTrackRatios([0.7, Number.NaN], 2), [0.5, 0.5]);
  assertRatiosClose(normalizeWorkspaceTrackRatios([0.7, 0], 2), [0.5, 0.5]);
  assertRatiosClose(normalizeWorkspaceTrackRatios([0.7, -0.2], 2), [0.5, 0.5]);
  assertRatiosClose(normalizeWorkspaceTrackRatios("bad", 2), [0.5, 0.5]);
});

test("normalizeWorkspaceTrackRatios enforces minimum track sizes and preserves unit sum", () => {
  const normalized = normalizeWorkspaceTrackRatios([0.98, 0.01, 0.01], 3);
  assertRatiosClose(normalized, [0.76, MIN_WORKSPACE_TRACK_RATIO, MIN_WORKSPACE_TRACK_RATIO]);
  assert.ok(Math.abs(ratioSum(normalized) - 1) < 1e-9);
  assert.ok(normalized.every((ratio) => ratio >= MIN_WORKSPACE_TRACK_RATIO - 1e-9));

  const mixed = normalizeWorkspaceTrackRatios([0.5, 0.49, 0.01], 3);
  assert.ok(Math.abs(ratioSum(mixed) - 1) < 1e-9);
  assert.ok(mixed.every((ratio) => ratio >= MIN_WORKSPACE_TRACK_RATIO - 1e-9));
  assert.equal(mixed[2], MIN_WORKSPACE_TRACK_RATIO);
});

test("adjustWorkspaceTrackRatios moves adjacent tracks and clamps at minimum size", () => {
  assertRatiosClose(adjustWorkspaceTrackRatios([0.5, 0.5], 0, 0.1), [0.6, 0.4]);
  assertRatiosClose(adjustWorkspaceTrackRatios([0.5, 0.5], 0, -0.1), [0.4, 0.6]);
  assertRatiosClose(
    adjustWorkspaceTrackRatios([0.5, 0.5], 0, 1),
    [1 - MIN_WORKSPACE_TRACK_RATIO, MIN_WORKSPACE_TRACK_RATIO],
  );
  assertRatiosClose(
    adjustWorkspaceTrackRatios([0.5, 0.5], 0, -1),
    [MIN_WORKSPACE_TRACK_RATIO, 1 - MIN_WORKSPACE_TRACK_RATIO],
  );
});

test("adjustWorkspaceTrackRatios handles middle separators and does not mutate input", () => {
  const input = [1 / 3, 1 / 3, 1 / 3];
  const adjusted = adjustWorkspaceTrackRatios(input, 1, 0.1);

  assertRatiosClose(adjusted, [1 / 3, 1 / 3 + 0.1, 1 / 3 - 0.1]);
  assertRatiosClose(input, [1 / 3, 1 / 3, 1 / 3]);
  assertRatiosClose(adjustWorkspaceTrackRatios(input, -1, 0.1), input);
  assertRatiosClose(adjustWorkspaceTrackRatios(input, 2, 0.1), input);
  assertRatiosClose(adjustWorkspaceTrackRatios(input, 0, Number.NaN), input);
});

test("workspaceTrackRatiosEqual compares lengths and floating point output", () => {
  assert.equal(workspaceTrackRatiosEqual([0.5, 0.5], [0.5, 0.5]), true);
  assert.equal(workspaceTrackRatiosEqual([0.5, 0.5], [0.5, 0.5000000000001]), true);
  assert.equal(workspaceTrackRatiosEqual([0.5, 0.5], [0.6, 0.4]), false);
  assert.equal(workspaceTrackRatiosEqual([0.5], [0.5, 0.5]), false);
});

test("normalizeWorkspaceRatiosSnapshot normalizes per-layout rows and columns and drops unknown keys", () => {
  const snapshot = normalizeWorkspaceRatiosSnapshot({
    "3x2": {
      columns: [3, 2, 1],
      rows: [1, 1],
    },
    "2x1": {
      columns: "corrupt",
      rows: [1],
    },
    "9x9": {
      columns: [1, 1],
      rows: [1, 1],
    },
  });

  assertRatiosClose(snapshot["3x2"]?.columns ?? [], [0.5, 1 / 3, 1 / 6]);
  assertRatiosClose(snapshot["3x2"]?.rows ?? [], [0.5, 0.5]);
  assertRatiosClose(snapshot["2x1"]?.columns ?? [], [0.5, 0.5]);
  assertRatiosClose(snapshot["2x1"]?.rows ?? [], [1]);
  assert.equal((snapshot as Record<string, unknown>)["9x9"], undefined);
  assert.deepEqual(normalizeWorkspaceRatiosSnapshot(null), {});
});

test("resolveWorkspaceLayoutRatios returns layout-sized equal ratios when missing or corrupt", () => {
  const missing = resolveWorkspaceLayoutRatios({}, "3x2");
  assert.equal(missing.columns.length, 3);
  assert.equal(missing.rows.length, 2);
  assert.ok(Math.abs(ratioSum(missing.columns) - 1) < 1e-9);
  assert.ok(Math.abs(ratioSum(missing.rows) - 1) < 1e-9);

  const resolved = resolveWorkspaceLayoutRatios(
    { "1x3": { columns: [0.2], rows: [8, 1, 1] } },
    "1x3",
  );
  assertRatiosClose(resolved.columns, [1]);
  assertRatiosClose(resolved.rows, [
    1 - MIN_WORKSPACE_TRACK_RATIO * 2,
    MIN_WORKSPACE_TRACK_RATIO,
    MIN_WORKSPACE_TRACK_RATIO,
  ]);
});

test("buildWorkspaceGridTemplate inserts fixed separator tracks between fractional tracks", () => {
  assert.equal(
    buildWorkspaceGridTemplate([0.5, 0.5], 8),
    "minmax(0, 0.5fr) 8px minmax(0, 0.5fr)",
  );
  assert.equal(buildWorkspaceGridTemplate([1], 8), "minmax(0, 1fr)");
  assert.equal(buildWorkspaceGridTemplate([], 8), "");
});

test("normalizeWorkspaceSyncSettings repairs corrupt or partial persisted values", () => {
  assert.deepEqual(normalizeWorkspaceSyncSettings(null), {
    crosshair: true,
    range: false,
    zoom: false,
    symbol: false,
    interval: false,
  });
  assert.deepEqual(
    normalizeWorkspaceSyncSettings({ crosshair: false, zoom: true, symbol: true }),
    { crosshair: false, range: false, zoom: true, symbol: true, interval: false },
  );
});

test("workspaceReducer SET_CELLS moves active selection and clears a removed maximized cell", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = workspaceState(cells, "chart-4", "chart-4");
  const nextCells = cells.slice(0, 2);
  const next = workspaceReducer(state, { type: "SET_CELLS", cells: nextCells });

  assert.equal(next.activeCellId, "chart-1");
  assert.equal(next.maximizedCellId, null);
  assert.equal(next.cells, nextCells);
});

test("workspaceReducer SET_CELLS preserves a maximized cell that remains in the layout", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = workspaceState(cells, "chart-2", "chart-2");
  const nextCells = cells.slice(0, 2);
  const next = workspaceReducer(state, { type: "SET_CELLS", cells: nextCells });

  assert.equal(next.activeCellId, "chart-2");
  assert.equal(next.maximizedCellId, "chart-2");
});

test("workspaceReducer returns identical state for no-op cell reconciliation", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const state = workspaceState(cells, "chart-2");
  const equivalentCells = cells.map((cell) => ({
    ...cell,
    symbol: { ...cell.symbol },
    period: { ...cell.period },
  }));

  const next = workspaceReducer(state, {
    type: "SET_CELLS",
    cells: equivalentCells,
  });

  assert.equal(next, state);
});

test("workspaceReducer treats legacy state without a maximized field as unmaximized", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const legacyState = { cells, activeCellId: "chart-2" } as WorkspaceState;
  const equivalentCells = cells.map((cell) => ({
    ...cell,
    symbol: { ...cell.symbol },
    period: { ...cell.period },
  }));

  assert.equal(
    workspaceReducer(legacyState, { type: "SET_CELLS", cells: equivalentCells }),
    legacyState,
  );
  assert.equal(
    workspaceReducer(legacyState, { type: "SET_MAXIMIZED_CELL", id: null }),
    legacyState,
  );
});

test("workspaceReducer ignores invalid active cells and missing removals", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const state = workspaceState(cells, "chart-1");

  assert.equal(
    workspaceReducer(state, { type: "SET_ACTIVE_CELL", id: "missing" }),
    state,
  );
  assert.equal(
    workspaceReducer(state, { type: "REMOVE_CELL", id: "missing" }),
    state,
  );
});

test("workspaceReducer avoids no-op symbol and period dispatches", () => {
  const cells = createWorkspaceCells("1x1", [], seed);
  const state = workspaceState(cells, "chart-1");

  assert.equal(
    workspaceReducer(state, {
      type: "SET_CELL_SYMBOL",
      id: "chart-1",
      symbol: { ...cells[0].symbol },
    }),
    state,
  );
  assert.equal(
    workspaceReducer(state, {
      type: "SET_CELL_PERIOD",
      id: "chart-1",
      period: { ...cells[0].period },
    }),
    state,
  );
});

test("workspaceReducer maximizes a valid cell and makes it active", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = workspaceState(cells, "chart-1");
  const next = workspaceReducer(state, { type: "SET_MAXIMIZED_CELL", id: "chart-3" });

  assert.equal(next.maximizedCellId, "chart-3");
  assert.equal(next.activeCellId, "chart-3");
  assert.equal(next.cells, cells);
});

test("workspaceReducer toggles maximize on and off without changing cells", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = workspaceState(cells, "chart-1");
  const maximized = workspaceReducer(state, { type: "TOGGLE_MAXIMIZED_CELL", id: "chart-2" });

  assert.equal(maximized.maximizedCellId, "chart-2");
  assert.equal(maximized.activeCellId, "chart-2");
  assert.equal(maximized.cells, cells);

  const restored = workspaceReducer(maximized, { type: "TOGGLE_MAXIMIZED_CELL", id: "chart-2" });
  assert.equal(restored.maximizedCellId, null);
  assert.equal(restored.activeCellId, "chart-2");
  assert.equal(restored.cells, cells);
});

test("workspaceReducer ignores invalid or no-op maximize actions", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const state = workspaceState(cells, "chart-1");

  assert.equal(
    workspaceReducer(state, { type: "SET_MAXIMIZED_CELL", id: "missing" }),
    state,
  );
  assert.equal(
    workspaceReducer(state, { type: "TOGGLE_MAXIMIZED_CELL", id: "missing" }),
    state,
  );
  assert.equal(
    workspaceReducer(state, { type: "SET_MAXIMIZED_CELL", id: null }),
    state,
  );

  const maximized = workspaceReducer(state, { type: "SET_MAXIMIZED_CELL", id: "chart-1" });
  assert.equal(
    workspaceReducer(maximized, { type: "SET_MAXIMIZED_CELL", id: "chart-1" }),
    maximized,
  );
});

test("workspaceReducer REMOVE_CELL clears maximize when the maximized cell disappears", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = workspaceState(cells, "chart-2", "chart-2");
  const next = workspaceReducer(state, { type: "REMOVE_CELL", id: "chart-2" });

  assert.equal(next.maximizedCellId, null);
  assert.equal(next.activeCellId, "chart-1");
  assert.deepEqual(
    next.cells.map((cell) => cell.id),
    ["chart-1", "chart-3", "chart-4"],
  );
});
