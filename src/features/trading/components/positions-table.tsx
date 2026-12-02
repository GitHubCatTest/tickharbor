import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatPrice } from "@/lib/utils";
import type { PaperPositionView } from "@/features/trading/engine";
import {
  formatQuantity,
  formatSignedMoney,
  formatSignedPct,
} from "./format";

export function PaperPositionsTable({
  positions,
  onClosePosition,
  className,
}: {
  positions: readonly PaperPositionView[];
  onClosePosition?: (symbol: string, markPrice: number) => void;
  className?: string;
}) {
  if (positions.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">No open positions</p>
        <p className="text-xs text-muted-foreground">
          Filled paper orders will appear here with live unrealized PnL.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[560px] border-collapse text-xs">
        <caption className="sr-only">Open paper trading positions</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Symbol</th>
            <th scope="col" className="px-2 py-2 font-medium">Side</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Qty</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Avg entry</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Mark</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Unrealized</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Margin</th>
            {onClosePosition && <th scope="col" className="px-3 py-2 text-right font-medium">Action</th>}
          </tr>
        </thead>
        <tbody>
          {positions.map((view) => {
            const { position } = view;
            const profitable = view.unrealizedPnl >= 0;
            return (
              <tr key={position.id} className="border-b border-border/60 last:border-0">
                <td className="px-3 py-2 font-medium">{position.symbol}</td>
                <td className="px-2 py-2">
                  <Badge variant={position.side === "long" ? "bull" : "bear"}>
                    {position.side}
                  </Badge>
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">
                  {formatQuantity(position.quantity)}
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">
                  {formatPrice(position.averageEntryPrice)}
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums">
                  {formatPrice(view.markPrice)}
                </td>
                <td
                  className={cn(
                    "px-2 py-2 text-right font-mono font-medium tabular-nums",
                    profitable ? "text-bull" : "text-bear",
                  )}
                >
                  {formatSignedMoney(view.unrealizedPnl)}
                  <span className="block text-[10px] text-muted-foreground">
                    {formatSignedPct(view.unrealizedPnlPct)}
                  </span>
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums text-muted-foreground">
                  {position.marginReserved > 0 ? formatPrice(position.marginReserved) : "—"}
                </td>
                {onClosePosition && (
                  <td className="px-3 py-2 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => onClosePosition(position.symbol, view.markPrice)}
                      aria-label={`Close ${position.symbol} paper position`}
                    >
                      <X className="size-3" />
                      Close
                    </Button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
