import type {
  ExecutionCapabilities,
  ExecutionOrderModifyPatch,
  ExecutionOrderRequest,
  ExecutionOrderSide,
  ExecutionOrderSnapshot,
  ExecutionOrderType,
} from "./types";

export type ExecutionTrailingInputMode = "percent" | "amount";

/**
 * Numeric fields are intentionally passed through even when they are NaN. The
 * execution adapter remains the authority that validates finiteness, price
 * relationships, account buying power, and reduce-only semantics.
 */
export interface PaperOrderTicketDraft {
  readonly symbol: string;
  readonly side: ExecutionOrderSide;
  readonly type: ExecutionOrderType;
  readonly quantity: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingMode?: ExecutionTrailingInputMode;
  readonly trailingValue?: number;
  readonly reduceOnly?: boolean;
  readonly postOnly?: boolean;
  readonly ocoGroupId?: string;
  readonly parentOrderId?: string;
}

export type ExecutionEditableOrderField =
  | "quantity"
  | "limitPrice"
  | "triggerPrice"
  | "trailingOffset";

export interface ExecutionOrderModifyDraft {
  readonly quantity?: number;
  readonly limitPrice?: number;
  readonly triggerPrice?: number;
  readonly trailingOffset?: number;
}

export function executionOrderTypeUsesLimitPrice(type: ExecutionOrderType): boolean {
  return type === "limit" || type === "stop-limit" || type === "take-profit-limit";
}

export function executionOrderTypeUsesTriggerPrice(type: ExecutionOrderType): boolean {
  return (
    type === "stop-market" ||
    type === "stop-limit" ||
    type === "take-profit-market" ||
    type === "take-profit-limit"
  );
}

export function executionOrderTypeSupported(
  capabilities: ExecutionCapabilities,
  type: ExecutionOrderType,
): boolean {
  switch (type) {
    case "market":
      return capabilities.marketOrders;
    case "limit":
      return capabilities.limitOrders;
    case "stop-market":
    case "stop-limit":
      return capabilities.stopOrders;
    case "take-profit-market":
    case "take-profit-limit":
      return capabilities.takeProfitOrders;
    case "trailing-stop-market":
      return capabilities.trailingStopOrders;
  }
}

/** Convert the ticket draft into the exact adapter request without filling in hidden execution semantics. */
export function buildExecutionOrderTicketRequest(
  draft: PaperOrderTicketDraft,
): ExecutionOrderRequest {
  const common = {
    symbol: draft.symbol,
    side: draft.side,
    quantity: draft.quantity,
    reduceOnly: draft.reduceOnly,
    postOnly: executionOrderTypeUsesLimitPrice(draft.type) ? draft.postOnly : false,
    ocoGroupId: draft.ocoGroupId?.trim() || undefined,
    parentOrderId: draft.parentOrderId?.trim() || undefined,
  };

  switch (draft.type) {
    case "market":
      return { ...common, type: "market" };
    case "limit":
      return { ...common, type: "limit", limitPrice: draft.limitPrice ?? Number.NaN };
    case "stop-market":
      return {
        ...common,
        type: "stop-market",
        triggerPrice: draft.triggerPrice ?? Number.NaN,
      };
    case "stop-limit":
      return {
        ...common,
        type: "stop-limit",
        triggerPrice: draft.triggerPrice ?? Number.NaN,
        limitPrice: draft.limitPrice ?? Number.NaN,
      };
    case "take-profit-market":
      return {
        ...common,
        type: "take-profit-market",
        triggerPrice: draft.triggerPrice ?? Number.NaN,
      };
    case "take-profit-limit":
      return {
        ...common,
        type: "take-profit-limit",
        triggerPrice: draft.triggerPrice ?? Number.NaN,
        limitPrice: draft.limitPrice ?? Number.NaN,
      };
    case "trailing-stop-market":
      return draft.trailingMode === "amount"
        ? {
            ...common,
            type: "trailing-stop-market",
            trailingAmount: draft.trailingValue ?? Number.NaN,
          }
        : {
            ...common,
            type: "trailing-stop-market",
            trailingPercent: (draft.trailingValue ?? Number.NaN) / 100,
          };
  }
}

/** The price that represents the intended entry in ticket risk/reward and bracket validation. */
export function executionOrderTicketEntryPrice(
  draft: Pick<PaperOrderTicketDraft, "type" | "limitPrice">,
  markPrice?: number,
): number | undefined {
  return draft.type === "market" ? markPrice : draft.limitPrice;
}

/**
 * Fields that can be edited without pretending that the local simulator is a
 * cancel/replace venue. Triggered stop/take-profit limits can edit their working
 * limit but not their already-consumed trigger. Trailing stops expose their
 * offset, never a synthetic fixed-price amendment.
 */
export function executionOrderEditableFields(
  order: ExecutionOrderSnapshot,
  allOrders: readonly ExecutionOrderSnapshot[] = [],
): readonly ExecutionEditableOrderField[] {
  if (order.status !== "open") return [];
  const fields: ExecutionEditableOrderField[] = [];
  // The engine conservatively forbids parent quantity amendments whenever a
  // child link exists, including a terminal child, because the historical
  // bracket relationship would otherwise become ambiguous.
  const hasChildLinks = allOrders.some(
    (candidate) => candidate.parentOrderId === order.id,
  );
  if (order.ocoGroupId == null && !hasChildLinks) fields.push("quantity");

  if (executionOrderTypeUsesLimitPrice(order.type)) fields.push("limitPrice");
  if (
    executionOrderTypeUsesTriggerPrice(order.type) &&
    order.triggeredAt == null
  ) {
    fields.push("triggerPrice");
  }
  if (order.type === "trailing-stop-market") fields.push("trailingOffset");
  return fields;
}

/** Build an adapter modify patch from editor values while preserving trailing-stop semantics. */
export function buildExecutionOrderModifyPatch(
  order: ExecutionOrderSnapshot,
  draft: ExecutionOrderModifyDraft,
): ExecutionOrderModifyPatch {
  const patch: {
    -readonly [K in keyof ExecutionOrderModifyPatch]?: ExecutionOrderModifyPatch[K];
  } = {};
  if (draft.quantity !== undefined) patch.quantity = draft.quantity;
  if (
    draft.limitPrice !== undefined &&
    executionOrderTypeUsesLimitPrice(order.type)
  ) {
    patch.limitPrice = draft.limitPrice;
  }
  if (
    draft.triggerPrice !== undefined &&
    executionOrderTypeUsesTriggerPrice(order.type) &&
    order.triggeredAt == null
  ) {
    patch.triggerPrice = draft.triggerPrice;
  }
  if (draft.trailingOffset !== undefined && order.type === "trailing-stop-market") {
    if (order.trailingAmount != null) {
      patch.trailingAmount = draft.trailingOffset;
    } else {
      patch.trailingPercent = draft.trailingOffset / 100;
    }
  }
  return patch;
}
