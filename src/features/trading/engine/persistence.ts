import type {
  PaperPosition,
  PaperPositionHistoryEntry,
  PaperTrade,
  PaperTradingOrder,
  PaperTradingPersistenceAdapter,
  PaperTradingState,
  PaperTradingStateV1,
  PersistedPaperTradingState,
} from "./types";
import { isFiniteNumber, isPositiveFinite } from "./validation";

/**
 * The storage key intentionally remains at its original v1 name so existing
 * users keep their accounts. Payloads are versioned independently and v1
 * payloads are migrated in memory to the current state version on load.
 */
export const DEFAULT_PAPER_TRADING_STORAGE_KEY = "tickharbor:paper-trading:v1";

const ORDER_TYPES = new Set([
  "market",
  "limit",
  "stop-market",
  "stop-limit",
  "take-profit-market",
  "take-profit-limit",
  "trailing-stop-market",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTime(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function optionalPositive(value: unknown): boolean {
  return value == null || isPositiveFinite(value);
}

function optionalTime(value: unknown): boolean {
  return value == null || validTime(value);
}

function optionalBoolean(value: unknown): boolean {
  return value == null || typeof value === "boolean";
}

function optionalString(value: unknown): boolean {
  return value == null || typeof value === "string";
}

function isOrder(value: unknown): value is PaperTradingOrder {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.symbol === "string" &&
    (value.side === "buy" || value.side === "sell") &&
    typeof value.type === "string" &&
    ORDER_TYPES.has(value.type) &&
    (value.status === "open" ||
      value.status === "filled" ||
      value.status === "cancelled" ||
      value.status === "rejected") &&
    isPositiveFinite(value.quantity) &&
    isFiniteNumber(value.fee) &&
    isFiniteNumber(value.filledQuantity) &&
    validTime(value.createdAt) &&
    validTime(value.updatedAt) &&
    optionalPositive(value.limitPrice) &&
    optionalPositive(value.triggerPrice) &&
    optionalPositive(value.trailingAmount) &&
    optionalPositive(value.trailingPercent) &&
    optionalPositive(value.trailingReferencePrice) &&
    optionalPositive(value.trailingStopPrice) &&
    optionalPositive(value.averageFillPrice) &&
    optionalTime(value.triggeredAt) &&
    optionalTime(value.workingAt) &&
    optionalTime(value.filledAt) &&
    optionalBoolean(value.reduceOnly) &&
    optionalBoolean(value.postOnly) &&
    optionalString(value.ocoGroupId) &&
    optionalString(value.parentOrderId) &&
    optionalString(value.rejectionReason)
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

function isTimestampMap(value: unknown): value is Record<string, number> {
  if (!isRecord(value)) return false;
  return Object.values(value).every((timestamp) => validTime(timestamp));
}

function hasStateShape(value: unknown, version: 1 | 2): boolean {
  if (!isRecord(value)) return false;
  return (
    value.version === version &&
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
    (version === 1 ? value.latestCandleTimestamps == null : isTimestampMap(value.latestCandleTimestamps)) &&
    validTime(value.createdAt) &&
    validTime(value.updatedAt)
  );
}

/** Structural guard used before trusting current-version state from persistence. */
export function isPaperTradingState(value: unknown): value is PaperTradingState {
  return hasStateShape(value, 2);
}

function isLegacyPaperTradingState(value: unknown): value is PaperTradingStateV1 {
  return hasStateShape(value, 1);
}

export function clonePaperTradingState(state: PaperTradingState): PaperTradingState {
  return {
    ...state,
    orders: state.orders.map((order) => ({ ...order })),
    positions: state.positions.map((position) => ({ ...position })),
    positionHistory: state.positionHistory.map((entry) => ({ ...entry })),
    trades: state.trades.map((trade) => ({ ...trade })),
    marketPrices: { ...state.marketPrices },
    latestCandleTimestamps: { ...state.latestCandleTimestamps },
  };
}

/**
 * Migrate supported persisted shapes to the current version. Version 1 contained
 * only market/limit orders and no advanced-order metadata; those fields are
 * optional in version 2, so migration is a lossless version stamp plus defensive
 * copy. Unsupported or corrupt payloads return null rather than being trusted.
 */
export function migratePaperTradingState(value: unknown): PaperTradingState | null {
  if (isPaperTradingState(value)) return clonePaperTradingState(value);
  if (!isLegacyPaperTradingState(value)) return null;
  const legacyClone = clonePaperTradingState(value as unknown as PaperTradingState);
  return {
    ...legacyClone,
    version: 2,
    latestCandleTimestamps: {},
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
        return migratePaperTradingState(parsed);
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
  initialState: PersistedPaperTradingState | null = null,
): PaperTradingPersistenceAdapter {
  let stored = initialState ? migratePaperTradingState(initialState) : null;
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
