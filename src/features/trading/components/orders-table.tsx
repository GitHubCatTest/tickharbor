import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatPrice } from "@/lib/utils";
import type { PaperTradingOrder } from "@/features/trading/engine";
import { formatDateTime, formatQuantity } from "./format";

function statusVariant(status: PaperTradingOrder["status"]) {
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

export function PaperOrdersTable({
  orders,
  onCancelOrder,
  className,
}: {
  orders: readonly PaperTradingOrder[];
  onCancelOrder?: (orderId: string) => void;
  className?: string;
}) {
  if (orders.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">No orders</p>
        <p className="text-xs text-muted-foreground">
          Resting paper orders and order history will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[720px] border-collapse text-xs">
        <caption className="sr-only">Paper trading orders</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Time</th>
            <th scope="col" className="px-2 py-2 font-medium">Symbol</th>
            <th scope="col" className="px-2 py-2 font-medium">Type</th>
            <th scope="col" className="px-2 py-2 font-medium">Side</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Qty</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Trigger</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Limit</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Fill</th>
            <th scope="col" className="px-2 py-2 font-medium">Status</th>
            {onCancelOrder && <th scope="col" className="px-3 py-2 text-right font-medium">Action</th>}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                {formatDateTime(order.createdAt)}
              </td>
              <td className="px-2 py-2 font-medium">{order.symbol}</td>
              <td className="px-2 py-2 uppercase text-muted-foreground">
                <span className="block whitespace-nowrap">{order.type.replaceAll("-", " ")}</span>
                {(order.reduceOnly || order.postOnly || order.ocoGroupId || order.parentOrderId) && (
                  <span className="mt-0.5 flex max-w-36 flex-wrap gap-1 normal-case">
                    {order.reduceOnly && <Badge variant="outline" className="px-1 py-0 text-[9px]">RO</Badge>}
                    {order.postOnly && <Badge variant="outline" className="px-1 py-0 text-[9px]">PO local</Badge>}
                    {order.ocoGroupId && <Badge variant="outline" className="px-1 py-0 text-[9px]">OCO</Badge>}
                    {order.parentOrderId && <Badge variant="outline" className="px-1 py-0 text-[9px]">child</Badge>}
                  </span>
                )}
              </td>
              <td
                className={cn(
                  "px-2 py-2 font-medium uppercase",
                  order.side === "buy" ? "text-bull" : "text-bear",
                )}
              >
                {order.side}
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
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {order.limitPrice != null ? formatPrice(order.limitPrice) : "—"}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {order.averageFillPrice != null ? formatPrice(order.averageFillPrice) : "—"}
              </td>
              <td className="px-2 py-2">
                <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
                {order.rejectionReason && (
                  <span className="block max-w-48 truncate text-[10px] text-bear" title={order.rejectionReason}>
                    {order.rejectionReason}
                  </span>
                )}
              </td>
              {onCancelOrder && (
                <td className="px-3 py-2 text-right">
                  {order.status === "open" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onCancelOrder(order.id)}
                      aria-label={`Cancel ${order.symbol} ${order.side} order`}
                    >
                      <X className="size-3" />
                    </Button>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
