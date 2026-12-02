import type { ExecutionOrderModifyPatch, ExecutionOrderSnapshot } from "./types";

export type ExecutionOrderLineKind = "sl" | "tp" | "order";

export function executionOrderLinePrice(order: ExecutionOrderSnapshot): number | null {
  if (order.triggeredAt != null && order.limitPrice != null) return order.limitPrice;
  if (order.triggerPrice != null) return order.triggerPrice;
  if (order.trailingStopPrice != null) return order.trailingStopPrice;
  if (order.limitPrice != null) return order.limitPrice;
  return null;
}

export function executionOrderModifyPatchAtPrice(
  order: ExecutionOrderSnapshot,
  price: number,
): ExecutionOrderModifyPatch | null {
  if (order.triggeredAt != null && order.limitPrice != null) return { limitPrice: price };
  if (order.triggerPrice != null && order.triggeredAt == null) return { triggerPrice: price };
  if (order.limitPrice != null && order.triggerPrice == null) return { limitPrice: price };
  return null;
}

export function executionOrderLineKind(order: ExecutionOrderSnapshot): ExecutionOrderLineKind {
  if (order.type.startsWith("take-profit")) return "tp";
  if (order.type.includes("stop")) return "sl";
  return "order";
}
