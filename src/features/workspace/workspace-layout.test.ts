import { test } from "vitest";
import assert from "node:assert/strict";
import { workspaceReducer } from "../../core/headless/workspace/reducer.ts";
import {
  createWorkspaceCells,
  getAdjacentWorkspaceCellId,
  normalizeWorkspaceCellSnapshot,
  normalizeWorkspaceLayoutId,
  normalizeWorkspaceSyncSettings,
} from "./workspace-layout.ts";

const periods = [
  { span: 1, type: "minute", label: "1m" },
  { span: 5, type: "minute", label: "5m" },
  { span: 15, type: "minute", label: "15m" },
  { span: 1, type: "hour", label: "1H" },
  { span: 4, type: "hour", label: "4H" },
  { span: 1, type: "day", label: "D" },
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

test("normalizeWorkspaceCellSnapshot rejects corrupt ids periods symbols and duplicates", () => {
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
    "bad",
  ]);

  assert.equal(cells.length, 1);
  assert.equal(cells[0].period.label, "15m");
  assert.equal(normalizeWorkspaceCellSnapshot(null).length, 0);
});

test("normalizeWorkspaceLayoutId accepts supported layouts and falls back to single chart", () => {
  assert.equal(normalizeWorkspaceLayoutId("1x1"), "1x1");
  assert.equal(normalizeWorkspaceLayoutId("2x1"), "2x1");
  assert.equal(normalizeWorkspaceLayoutId("2x2"), "2x2");
  assert.equal(normalizeWorkspaceLayoutId("3x3"), "1x1");
  assert.equal(normalizeWorkspaceLayoutId(null), "1x1");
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

test("workspaceReducer SET_CELLS moves active selection to a remaining cell", () => {
  const cells = createWorkspaceCells("2x2", [], seed);
  const state = { cells, activeCellId: "chart-4" };
  const nextCells = cells.slice(0, 2);
  const next = workspaceReducer(state, { type: "SET_CELLS", cells: nextCells });

  assert.equal(next.activeCellId, "chart-1");
  assert.equal(next.cells, nextCells);
});

test("workspaceReducer returns identical state for no-op cell reconciliation", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const state = { cells, activeCellId: "chart-2" };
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

test("workspaceReducer ignores invalid active cells and missing removals", () => {
  const cells = createWorkspaceCells("2x1", [], seed);
  const state = { cells, activeCellId: "chart-1" };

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
  const state = { cells, activeCellId: "chart-1" };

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
