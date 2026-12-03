import { PaperTradingError, validateOrderShape } from "../engine";
import type {
  ExecutionOrderRequest,
  ExecutionOrderSnapshot,
  ExecutionRequestContext,
  TradingAdapter,
} from "./types";

export interface PaperBracketTicket {
  readonly symbol: string;
  readonly direction: "long" | "short";
  readonly quantity: number;
  /**
   * Intended entry price. For a market entry this is the reference price used
   * for bracket relationship validation; for a limit entry it is the actual
   * resting limit price.
   */
  readonly entryPrice: number;
  /** Defaults to market for backwards-compatible quick-ticket behavior. */
  readonly entryType?: "market" | "limit";
  /** Local post-only validation for a limit entry; ignored for market entries. */
  readonly entryPostOnly?: boolean;
  readonly stopLoss?: number;
  readonly takeProfit?: number;
  readonly ocoGroupId?: string;
}

export interface PaperBracketValidationIssue {
  readonly field: "symbol" | "quantity" | "entryPrice" | "stopLoss" | "takeProfit";
  readonly message: string;
}

type MarketEntryRequest = Extract<ExecutionOrderRequest, { type: "market" }>;
type LimitEntryRequest = Extract<ExecutionOrderRequest, { type: "limit" }>;
type BracketEntryRequest = MarketEntryRequest | LimitEntryRequest;
type StopLossRequest = Extract<ExecutionOrderRequest, { type: "stop-market" }>;
type TakeProfitRequest = Extract<ExecutionOrderRequest, { type: "take-profit-market" }>;
type BracketExitRequest = StopLossRequest | TakeProfitRequest;

export interface PaperBracketOrderPlan {
  readonly entry: BracketEntryRequest;
  readonly exits: readonly BracketExitRequest[];
}

export interface PaperBracketSubmissionResult {
  readonly entry: ExecutionOrderSnapshot;
  readonly childOrders: readonly ExecutionOrderSnapshot[];
  /** True when the entry and every requested protective child were accepted; it does not imply that the entry has filled. */
  readonly complete: boolean;
}

function isPositiveFinite(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function validatePaperBracketTicket(
  ticket: PaperBracketTicket,
): PaperBracketValidationIssue[] {
  const issues: PaperBracketValidationIssue[] = [];
  if (!ticket.symbol.trim()) {
    issues.push({ field: "symbol", message: "A symbol is required." });
  }
  if (!isPositiveFinite(ticket.quantity)) {
    issues.push({ field: "quantity", message: "Quantity must be a positive finite number." });
  }
  if (!isPositiveFinite(ticket.entryPrice)) {
    issues.push({ field: "entryPrice", message: "Entry price must be a positive finite number." });
  }
  if (ticket.stopLoss != null && !isPositiveFinite(ticket.stopLoss)) {
    issues.push({ field: "stopLoss", message: "Stop-loss price must be positive and finite." });
  }
  if (ticket.takeProfit != null && !isPositiveFinite(ticket.takeProfit)) {
    issues.push({ field: "takeProfit", message: "Take-profit price must be positive and finite." });
  }
  if (!isPositiveFinite(ticket.entryPrice)) return issues;

  if (ticket.direction === "long") {
    if (isPositiveFinite(ticket.stopLoss) && ticket.stopLoss >= ticket.entryPrice) {
      issues.push({ field: "stopLoss", message: "A long stop-loss must be below the entry price." });
    }
    if (isPositiveFinite(ticket.takeProfit) && ticket.takeProfit <= ticket.entryPrice) {
      issues.push({ field: "takeProfit", message: "A long take-profit must be above the entry price." });
    }
  } else {
    if (isPositiveFinite(ticket.stopLoss) && ticket.stopLoss <= ticket.entryPrice) {
      issues.push({ field: "stopLoss", message: "A short stop-loss must be above the entry price." });
    }
    if (isPositiveFinite(ticket.takeProfit) && ticket.takeProfit >= ticket.entryPrice) {
      issues.push({ field: "takeProfit", message: "A short take-profit must be below the entry price." });
    }
  }
  return issues;
}

export function buildPaperBracketOrderPlan(
  ticket: PaperBracketTicket,
): { plan: PaperBracketOrderPlan | null; issues: PaperBracketValidationIssue[] } {
  const issues = validatePaperBracketTicket(ticket);
  if (issues.length > 0) return { plan: null, issues };

  const symbol = ticket.symbol.trim().toUpperCase();
  const entrySide = ticket.direction === "long" ? "buy" : "sell";
  const exitSide = ticket.direction === "long" ? "sell" : "buy";
  const hasBothExits = ticket.stopLoss != null && ticket.takeProfit != null;
  const ocoGroupId = hasBothExits ? ticket.ocoGroupId?.trim() || undefined : undefined;
  const entry: BracketEntryRequest =
    ticket.entryType === "limit"
      ? {
          type: "limit",
          symbol,
          side: entrySide,
          quantity: ticket.quantity,
          limitPrice: ticket.entryPrice,
          ...(ticket.entryPostOnly ? { postOnly: true } : {}),
        }
      : {
          type: "market",
          symbol,
          side: entrySide,
          quantity: ticket.quantity,
        };
  const exits: BracketExitRequest[] = [];

  if (ticket.stopLoss != null) {
    exits.push({
      type: "stop-market",
      symbol,
      side: exitSide,
      quantity: ticket.quantity,
      triggerPrice: ticket.stopLoss,
      reduceOnly: true,
      ocoGroupId,
    });
  }
  if (ticket.takeProfit != null) {
    exits.push({
      type: "take-profit-market",
      symbol,
      side: exitSide,
      quantity: ticket.quantity,
      triggerPrice: ticket.takeProfit,
      reduceOnly: true,
      ocoGroupId,
    });
  }

  return { plan: { entry, exits }, issues: [] };
}

function assertBracketCapabilities(adapter: TradingAdapter, plan: PaperBracketOrderPlan): void {
  const capabilities = adapter.capabilities;
  if (plan.entry.type === "market" && !capabilities.marketOrders) {
    throw new Error("This execution adapter does not support market entry orders.");
  }
  if (plan.entry.type === "limit" && !capabilities.limitOrders) {
    throw new Error("This execution adapter does not support limit entry orders.");
  }
  if (plan.exits.length > 0 && !capabilities.parentChildOrders) {
    throw new Error("This execution adapter does not support parent/child bracket orders.");
  }
  if (plan.exits.some((order) => order.type === "stop-market") && !capabilities.stopOrders) {
    throw new Error("This execution adapter does not support stop-loss orders.");
  }
  if (
    plan.exits.some((order) => order.type === "take-profit-market") &&
    !capabilities.takeProfitOrders
  ) {
    throw new Error("This execution adapter does not support take-profit orders.");
  }
  if (plan.exits.length > 1 && !capabilities.ocoOrders) {
    throw new Error("This execution adapter does not support OCO bracket exits.");
  }
}

async function cancelAcceptedBracketRemainders(
  adapter: TradingAdapter,
  entry: ExecutionOrderSnapshot,
  childOrders: readonly ExecutionOrderSnapshot[],
  context: ExecutionRequestContext,
): Promise<void> {
  // Best-effort compensation: child validation/submission failure must not
  // leave a partially linked bracket or a still-resting parent that misleadingly
  // appears protected. A filled market entry cannot be undone and is left as a
  // normal position rather than being reversed implicitly.
  for (const child of childOrders) {
    if (child.status !== "open") continue;
    try {
      await adapter.cancelOrder(child.id, {
        timestamp: context.timestamp,
        source: context.source,
      });
    } catch {
      // The child may already have reached a terminal state through OCO or market data.
    }
  }
  if (entry.status === "open") {
    try {
      await adapter.cancelOrder(entry.id, {
        timestamp: context.timestamp,
        source: context.source,
      });
    } catch {
      // Cleanup is best-effort; the original validation/submission error is authoritative.
    }
  }
}

export async function submitPaperBracketOrderPlan(
  adapter: TradingAdapter,
  plan: PaperBracketOrderPlan,
  context: ExecutionRequestContext = {},
): Promise<PaperBracketSubmissionResult> {
  assertBracketCapabilities(adapter, plan);
  const shapeIssues = [plan.entry, ...plan.exits].flatMap((request) => validateOrderShape(request));
  if (shapeIssues.length > 0) throw new PaperTradingError(shapeIssues);

  const entry = await adapter.submitOrder(plan.entry, context);
  // A resting limit entry is a successful bracket parent. Child exits are
  // submitted immediately but remain non-working inside the engine until the
  // parent fills; cancelling or rejecting the parent cascades to them.
  if (entry.status !== "filled" && entry.status !== "open") {
    return { entry, childOrders: [], complete: false };
  }

  const childRequests = plan.exits.map((exit) => ({
    ...exit,
    parentOrderId: entry.id,
  }));
  const childValidationIssues = childRequests.flatMap((request) =>
    adapter.validateOrder(request),
  );
  if (childValidationIssues.length > 0) {
    await cancelAcceptedBracketRemainders(adapter, entry, [], context);
    throw new PaperTradingError(childValidationIssues);
  }

  const childOrders: ExecutionOrderSnapshot[] = [];
  try {
    for (const request of childRequests) {
      childOrders.push(
        await adapter.submitOrder(request, {
          timestamp: context.timestamp,
          source: context.source,
        }),
      );
    }
  } catch (error) {
    await cancelAcceptedBracketRemainders(adapter, entry, childOrders, context);
    throw error;
  }
  return { entry, childOrders, complete: true };
}
