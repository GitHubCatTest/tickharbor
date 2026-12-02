import type {
  ChartCell,
  WorkspaceAction,
  WorkspaceState,
} from "./types";

function symbolsEqual(a: ChartCell["symbol"], b: ChartCell["symbol"]): boolean {
  return (
    a === b ||
    (a.ticker === b.ticker &&
      Object.is(a.name, b.name) &&
      Object.is(a.source, b.source) &&
      Object.is(a.exchange, b.exchange) &&
      a.pricePrecision === b.pricePrecision &&
      a.volumePrecision === b.volumePrecision)
  );
}

function periodsEqual(a: ChartCell["period"], b: ChartCell["period"]): boolean {
  return (
    a === b ||
    (a.span === b.span && a.type === b.type && a.label === b.label)
  );
}

function cellsEqual(a: ChartCell, b: ChartCell): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      symbolsEqual(a.symbol, b.symbol) &&
      periodsEqual(a.period, b.period))
  );
}

function cellArraysEqual(a: ChartCell[], b: ChartCell[]): boolean {
  return a.length === b.length && a.every((cell, index) => cellsEqual(cell, b[index]));
}

function validActiveCell(cells: ChartCell[], activeCellId: string | null): string | null {
  return activeCellId !== null && cells.some((cell) => cell.id === activeCellId)
    ? activeCellId
    : (cells[0]?.id ?? null);
}

function validMaximizedCell(cells: ChartCell[], maximizedCellId: string | null): string | null {
  return maximizedCellId !== null && cells.some((cell) => cell.id === maximizedCellId)
    ? maximizedCellId
    : null;
}

function currentMaximizedCellId(state: WorkspaceState): string | null {
  return state.maximizedCellId ?? null;
}

/**
 * Workspace reducer. Kept pure and identity-conscious: no-op actions return
 * the previous state so per-cell sync reports do not re-render the whole grid.
 */
export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  switch (action.type) {
    case "SET_CELLS": {
      const activeCellId = validActiveCell(action.cells, state.activeCellId);
      const maximizedCellId = validMaximizedCell(action.cells, currentMaximizedCellId(state));
      if (
        cellArraysEqual(state.cells, action.cells) &&
        activeCellId === state.activeCellId &&
        maximizedCellId === currentMaximizedCellId(state)
      ) {
        return state;
      }
      return { ...state, cells: action.cells, activeCellId, maximizedCellId };
    }
    case "ADD_CELL":
      if (state.cells.some((cell) => cell.id === action.cell.id)) return state;
      return {
        ...state,
        cells: [...state.cells, action.cell],
        activeCellId: state.activeCellId ?? action.cell.id,
      };
    case "REMOVE_CELL": {
      if (!state.cells.some((cell) => cell.id === action.id)) return state;
      const cells = state.cells.filter((cell) => cell.id !== action.id);
      return {
        ...state,
        cells,
        activeCellId: validActiveCell(cells, state.activeCellId),
        maximizedCellId: validMaximizedCell(cells, currentMaximizedCellId(state)),
      };
    }
    case "SET_CELL_SYMBOL": {
      const current = state.cells.find((cell) => cell.id === action.id);
      if (!current || symbolsEqual(current.symbol, action.symbol)) return state;
      return {
        ...state,
        cells: state.cells.map((cell) =>
          cell.id === action.id ? { ...cell, symbol: action.symbol } : cell,
        ),
      };
    }
    case "SET_CELL_PERIOD": {
      const current = state.cells.find((cell) => cell.id === action.id);
      if (!current || periodsEqual(current.period, action.period)) return state;
      return {
        ...state,
        cells: state.cells.map((cell) =>
          cell.id === action.id ? { ...cell, period: action.period } : cell,
        ),
      };
    }
    case "SET_ACTIVE_CELL":
      if (action.id === state.activeCellId) return state;
      if (action.id !== null && !state.cells.some((cell) => cell.id === action.id)) {
        return state;
      }
      return { ...state, activeCellId: action.id };
    case "SET_MAXIMIZED_CELL":
      if (action.id === currentMaximizedCellId(state)) return state;
      if (action.id !== null && !state.cells.some((cell) => cell.id === action.id)) {
        return state;
      }
      return {
        ...state,
        maximizedCellId: action.id,
        activeCellId: action.id ?? state.activeCellId,
      };
    case "TOGGLE_MAXIMIZED_CELL": {
      if (!state.cells.some((cell) => cell.id === action.id)) return state;
      const maximizedCellId = currentMaximizedCellId(state) === action.id ? null : action.id;
      return {
        ...state,
        maximizedCellId,
        activeCellId: maximizedCellId ?? state.activeCellId,
      };
    }
    default:
      return state;
  }
}
