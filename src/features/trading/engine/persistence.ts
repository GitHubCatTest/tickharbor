import type {
  PaperPosition,
  PaperPositionHistoryEntry,
  PaperTrade,
  PaperTradingOrder,
  PaperTradingPersistenceAdapter,
  PaperTradingState,
} from "./types";
import { isFiniteNumber, isPositiveFinite } from "./validation";

export const DEFAULT_PAPER_TRADING_STORAGE_KEY = "tickharbor:paper-trading:v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTime(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isOrder(value: unknown): value is PaperTradingOrder {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.symbol === "string" &&
    (value.side === "buy" || value.side === "sell") &&
    (value.type === "market" || value.type === "limit") &&
    (value.status === "open" ||
      value.status === "filled" ||
      value.status === "cancelled" ||
      value.status === "rejected") &&
    isPositiveFinite(value.quantity) &&
    isFiniteNumber(value.fee) &&
    isFiniteNumber(value.filledQuantity) &&
    validTime(value.createdAt) &&
    validTime(value.updatedAt) &&
    (value.limitPrice == null || isPositiveFinite(value.limitPrice)) &&
    (value.averageFillPrice == null || isPositiveFinite(value.averageFillPrice))
  );
}

function isPosition(value: unknown): value is PaperPosition {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.symbol === "string" &&
    (value.side === "long" || value.side === "short") &&
    isPositiveFinite(value.quantity) &&
    isPositiveFinite(value.averageEntryPrice) &&
    isFiniteNumber(value.openEntryFees) &&
    isFiniteNumber(value.lifetimeFees) &&
    isFiniteNumber(value.grossRealizedPnl) &&
    isFiniteNumber(value.netRealizedPnl) &&
    isFiniteNumber(value.marginReserved) &&
    validTime(value.openedAt) &&
    validTime(value.updatedAt)
  );
}

function isPositionHistoryEntry(value: unknown): value is PaperPositionHistoryEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.positionId === "string" &&
    typeof value.symbol === "string" &&
    (value.type === "opened" ||
      value.type === "increased" ||
      value.type === "reduced" ||
      value.type === "closed") &&
    validTime(value.timestamp) &&
    isPositiveFinite(value.price) &&
    isPositiveFinite(value.quantity) &&
    isFiniteNumber(value.quantityBefore) &&
    isFiniteNumber(value.quantityAfter) &&
    isFiniteNumber(value.fee) &&
    isFiniteNumber(value.realizedPnlDelta)
  );
}

function isTrade(value: unknown): value is PaperTrade {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.orderId === "string" &&
    typeof value.symbol === "string" &&
    (value.side === "buy" || value.side === "sell") &&
    isPositiveFinite(value.quantity) &&
    isPositiveFinite(value.price) &&
    isFiniteNumber(value.notional) &&
    isFiniteNumber(value.fee) &&
    validTime(value.timestamp) &&
    (value.positionEffect === "open" ||
      value.positionEffect === "increase" ||
      value.positionEffect === "reduce" ||
      value.positionEffect === "close" ||
      value.positionEffect === "reverse") &&
    isFiniteNumber(value.grossRealizedPnl) &&
    isFiniteNumber(value.realizedPnl)
  );
}

function isMarketPrices(value: unknown): value is Record<string, number> {
  if (!isRecord(value)) return false;
  return Object.values(value).every((price) => isPositiveFinite(price));
}

/** Structural guard used before trusting state from local persistence. */
export function isPaperTradingState(value: unknown): value is PaperTradingState {
  if (!isRecord(value)) return false;
  return (
    value.version === 1 &&
    isPositiveFinite(value.initialCashBalance) &&
    isFiniteNumber(value.cashBalance) &&
    isFiniteNumber(value.realizedPnl) &&
    isFiniteNumber(value.totalFees) &&
    Array.isArray(value.orders) &&
    value.orders.every(isOrder) &&
    Array.isArray(value.positions) &&
    value.positions.every(isPosition) &&
    Array.isArray(value.positionHistory) &&
    value.positionHistory.every(isPositionHistoryEntry) &&
    Array.isArray(value.trades) &&
    value.trades.every(isTrade) &&
    isMarketPrices(value.marketPrices) &&
    validTime(value.createdAt) &&
    validTime(value.updatedAt)
  );
}

export function clonePaperTradingState(state: PaperTradingState): PaperTradingState {
  return {
    ...state,
    orders: state.orders.map((order) => ({ ...order })),
    positions: state.positions.map((position) => ({ ...position })),
    positionHistory: state.positionHistory.map((entry) => ({ ...entry })),
    trades: state.trades.map((trade) => ({ ...trade })),
    marketPrices: { ...state.marketPrices },
  };
}

/**
 * Synchronous localStorage adapter. Async backends should use the same pattern
 * as the chart storage adapter: keep a synchronous cache and flush remotely in
 * the background.
 */
export function createLocalStoragePaperTradingAdapter(
  key = DEFAULT_PAPER_TRADING_STORAGE_KEY,
): PaperTradingPersistenceAdapter {
  return {
    load() {
      if (typeof localStorage === "undefined") return null;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        return isPaperTradingState(parsed) ? clonePaperTradingState(parsed) : null;
      } catch {
        return null;
      }
    },
    save(state) {
      if (typeof localStorage === "undefined") return;
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch {
        // Quota and privacy-mode failures must not interrupt trading state updates.
      }
    },
    clear() {
      if (typeof localStorage === "undefined") return;
      try {
        localStorage.removeItem(key);
      } catch {
        // Best effort only.
      }
    },
  };
}

/** Deterministic in-memory adapter for tests, SSR, and embedded consumers. */
export function createMemoryPaperTradingAdapter(
  initialState: PaperTradingState | null = null,
): PaperTradingPersistenceAdapter {
  let stored = initialState ? clonePaperTradingState(initialState) : null;
  return {
    load() {
      return stored ? clonePaperTradingState(stored) : null;
    },
    save(state) {
      stored = clonePaperTradingState(state);
    },
    clear() {
      stored = null;
    },
  };
}
