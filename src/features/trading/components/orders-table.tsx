import { Fragment, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, formatPrice } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  buildExecutionOrderModifyPatch,
  executionOrderEditableFields,
  type ExecutionOrderModifyPatch,
  type ExecutionOrderSnapshot,
} from "@/features/trading/execution";
import { formatDateTime, formatQuantity } from "./format";

function statusVariant(status: ExecutionOrderSnapshot["status"]) {
  switch (status) {
    case "open":
      return "info" as const;
    case "filled":
      return "bull" as const;
    case "cancelled":
      return "muted" as const;
    case "rejected":
      return "bear" as const;
  }
}

function editorNumber(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

interface OrderEditorState {
  readonly orderId: string;
  readonly quantity: string;
  readonly limitPrice: string;
  readonly triggerPrice: string;
  readonly trailingOffset: string;
}

export function PaperOrdersTable({
  orders,
  onCancelOrder,
  onModifyOrder,
  className,
}: {
  orders: readonly ExecutionOrderSnapshot[];
  onCancelOrder?: (orderId: string) => void;
  onModifyOrder?: (orderId: string, patch: ExecutionOrderModifyPatch) => void;
  className?: string;
}) {
  const { t } = useChartT();
  const [editor, setEditor] = useState<OrderEditorState | null>(null);
  const hasActions = onCancelOrder != null || onModifyOrder != null;
  const columnCount = hasActions ? 10 : 9;

  if (orders.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">{t("paper.orders.emptyTitle")}</p>
        <p className="text-xs text-muted-foreground">
          {t("paper.orders.emptyDescription")}
        </p>
      </div>
    );
  }

  const startEditor = (order: ExecutionOrderSnapshot) => {
    setEditor({
      orderId: order.id,
      quantity: order.quantity.toString(),
      limitPrice: order.limitPrice?.toString() ?? "",
      triggerPrice: order.triggerPrice?.toString() ?? "",
      trailingOffset:
        order.trailingAmount != null
          ? order.trailingAmount.toString()
          : order.trailingPercent != null
            ? (order.trailingPercent * 100).toString()
            : "",
    });
  };

  const saveEditor = (order: ExecutionOrderSnapshot) => {
    if (!editor || editor.orderId !== order.id || !onModifyOrder) return;
    const fields = executionOrderEditableFields(order, orders);
    const patch = buildExecutionOrderModifyPatch(order, {
      quantity: fields.includes("quantity") ? editorNumber(editor.quantity) : undefined,
      limitPrice: fields.includes("limitPrice") ? editorNumber(editor.limitPrice) : undefined,
      triggerPrice: fields.includes("triggerPrice") ? editorNumber(editor.triggerPrice) : undefined,
      trailingOffset: fields.includes("trailingOffset") ? editorNumber(editor.trailingOffset) : undefined,
    });
    onModifyOrder(order.id, patch);
    setEditor(null);
  };

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={t("paper.orders.caption")}
      className={cn("overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", className)}
    >
      <table className="w-full min-w-[820px] border-collapse text-xs">
        <caption className="sr-only">{t("paper.orders.caption")}</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">{t("paper.orders.time")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.orders.symbol")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.orders.type")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.orders.side")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.orders.quantity")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.orders.trigger")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.orders.limit")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.orders.fill")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.orders.status")}</th>
            {hasActions && <th scope="col" className="px-3 py-2 text-right font-medium">{t("paper.orders.action")}</th>}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const editableFields = executionOrderEditableFields(order, orders);
            const editing = editor?.orderId === order.id;
            const waitingOnParent =
              order.status === "open" && order.parentOrderId != null && order.workingAt == null;
            return (
              <Fragment key={order.id}>
                <tr className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                    {formatDateTime(order.createdAt)}
                  </td>
                  <td className="px-2 py-2 font-medium">{order.symbol}</td>
                  <td className="px-2 py-2 text-muted-foreground">
                    <span className="block whitespace-nowrap">{t(`paper.orderTypes.${order.type}`)}</span>
                    {(order.reduceOnly || order.postOnly || order.ocoGroupId || order.parentOrderId || order.type === "trailing-stop-market") && (
                      <span className="mt-0.5 flex max-w-44 flex-wrap gap-1 normal-case">
                        {order.reduceOnly && <Badge variant="outline" className="px-1 py-0 text-[9px]">{t("paper.orders.badges.reduceOnly")}</Badge>}
                        {order.postOnly && <Badge variant="outline" className="px-1 py-0 text-[9px]">{t("paper.orders.badges.postOnly")}</Badge>}
                        {order.ocoGroupId && <Badge variant="outline" className="px-1 py-0 text-[9px]">{t("paper.orders.badges.oco")}</Badge>}
                        {order.parentOrderId && <Badge variant="outline" className="px-1 py-0 text-[9px]">{t("paper.orders.badges.child")}</Badge>}
                        {order.type === "trailing-stop-market" && <Badge variant="outline" className="px-1 py-0 text-[9px]">{t("paper.orders.badges.trailing")}</Badge>}
                      </span>
                    )}
                  </td>
                  <td
                    className={cn(
                      "px-2 py-2 font-medium uppercase",
                      order.side === "buy" ? "text-bull" : "text-bear",
                    )}
                  >
                    {t(`paper.sides.${order.side}`)}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {formatQuantity(order.quantity)}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {order.triggerPrice != null
                      ? formatPrice(order.triggerPrice)
                      : order.trailingStopPrice != null
                        ? formatPrice(order.trailingStopPrice)
                        : "—"}
                    {order.type === "trailing-stop-market" && order.trailingStopPrice != null && (
                      <span className="block text-[9px] uppercase text-muted-foreground">
                        {t("paper.orders.trailingCurrent")}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {order.limitPrice != null ? formatPrice(order.limitPrice) : "—"}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">
                    {order.averageFillPrice != null ? formatPrice(order.averageFillPrice) : "—"}
                  </td>
                  <td className="px-2 py-2">
                    <Badge variant={statusVariant(order.status)}>{t(`paper.orders.statuses.${order.status}`)}</Badge>
                    {waitingOnParent && (
                      <span className="block max-w-48 text-[10px] text-muted-foreground">
                        {t("paper.orders.waitingForParent")}
                      </span>
                    )}
                    {order.triggeredAt != null && order.status === "open" && (
                      <span className="block max-w-48 text-[10px] text-muted-foreground">
                        {t("paper.orders.triggeredWorkingLimit")}
                      </span>
                    )}
                    {order.rejectionReason && (
                      <span className="block max-w-48 truncate text-[10px] text-bear" title={order.rejectionReason}>
                        {order.rejectionReason}
                      </span>
                    )}
                  </td>
                  {hasActions && (
                    <td className="px-3 py-2 text-right">
                      {order.status === "open" ? (
                        <span className="inline-flex items-center gap-0.5">
                          {onModifyOrder && editableFields.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => (editing ? setEditor(null) : startEditor(order))}
                              aria-label={t("paper.orders.modifyAria", { symbol: order.symbol, side: order.side })}
                            >
                              <Pencil className="size-3" />
                            </Button>
                          )}
                          {onCancelOrder && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => onCancelOrder(order.id)}
                              aria-label={t("paper.orders.cancelAria", { symbol: order.symbol, side: order.side })}
                            >
                              <X className="size-3" />
                            </Button>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  )}
                </tr>
                {editing && (
                  <tr key={`${order.id}-editor`} className="border-b border-border/60 bg-muted/25">
                    <td colSpan={columnCount} className="px-3 py-2">
                      <div className="flex flex-wrap items-end gap-2">
                        {editableFields.includes("quantity") && (
                          <label className="space-y-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                            {t("paper.orders.quantity")}
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={editor.quantity}
                              onChange={(event) => setEditor({ ...editor, quantity: event.target.value })}
                              className="h-7 w-24 font-mono text-xs tabular-nums"
                            />
                          </label>
                        )}
                        {editableFields.includes("triggerPrice") && (
                          <label className="space-y-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                            {t("paper.orders.trigger")}
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={editor.triggerPrice}
                              onChange={(event) => setEditor({ ...editor, triggerPrice: event.target.value })}
                              className="h-7 w-28 font-mono text-xs tabular-nums"
                            />
                          </label>
                        )}
                        {editableFields.includes("limitPrice") && (
                          <label className="space-y-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                            {t("paper.orders.limit")}
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={editor.limitPrice}
                              onChange={(event) => setEditor({ ...editor, limitPrice: event.target.value })}
                              className="h-7 w-28 font-mono text-xs tabular-nums"
                            />
                          </label>
                        )}
                        {editableFields.includes("trailingOffset") && (
                          <label className="space-y-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                            {order.trailingAmount != null
                              ? t("paper.orders.trailingAmount")
                              : t("paper.orders.trailingPercent")}
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={editor.trailingOffset}
                              onChange={(event) => setEditor({ ...editor, trailingOffset: event.target.value })}
                              className="h-7 w-28 font-mono text-xs tabular-nums"
                            />
                          </label>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => saveEditor(order)}
                        >
                          <Check className="size-3" />
                          {t("paper.orders.saveModify")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => setEditor(null)}
                        >
                          {t("paper.orders.cancelModify")}
                        </Button>
                        <span className="text-[10px] text-muted-foreground">
                          {t("paper.orders.modifyHelp")}
                        </span>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
