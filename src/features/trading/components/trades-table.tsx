import { cn, formatPrice } from "@/lib/utils";
import type { PaperTrade } from "@/features/trading/engine";
import {
  formatDateTime,
  formatMoney,
  formatQuantity,
  formatSignedMoney,
} from "./format";

export function PaperTradesTable({
  trades,
  className,
}: {
  trades: readonly PaperTrade[];
  className?: string;
}) {
  if (trades.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">No fills yet</p>
        <p className="text-xs text-muted-foreground">
          Execution price, fees, position effect, and realized PnL are recorded here.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[620px] border-collapse text-xs">
        <caption className="sr-only">Paper trading fill history</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Time</th>
            <th scope="col" className="px-2 py-2 font-medium">Symbol</th>
            <th scope="col" className="px-2 py-2 font-medium">Side</th>
            <th scope="col" className="px-2 py-2 font-medium">Effect</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Qty</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Price</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Fee</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Realized</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade) => (
            <tr key={trade.id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                {formatDateTime(trade.timestamp)}
              </td>
              <td className="px-2 py-2 font-medium">{trade.symbol}</td>
              <td
                className={cn(
                  "px-2 py-2 font-medium uppercase",
                  trade.side === "buy" ? "text-bull" : "text-bear",
                )}
              >
                {trade.side}
              </td>
              <td className="px-2 py-2 capitalize text-muted-foreground">
                {trade.positionEffect}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {formatQuantity(trade.quantity)}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {formatPrice(trade.price)}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums text-muted-foreground">
                {formatMoney(trade.fee)}
              </td>
              <td
                className={cn(
                  "px-3 py-2 text-right font-mono font-medium tabular-nums",
                  trade.realizedPnl > 0 && "text-bull",
                  trade.realizedPnl < 0 && "text-bear",
                )}
              >
                {formatSignedMoney(trade.realizedPnl)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
