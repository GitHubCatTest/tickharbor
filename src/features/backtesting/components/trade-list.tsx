import { Badge } from "@/components/ui/badge";
import { cn, formatPrice } from "@/lib/utils";
import type { BacktestTrade } from "@/features/backtesting/engine";
import {
  formatDateTime,
  formatMoney,
  formatSignedMoney,
  formatSignedPct,
} from "./format";

export function BacktestTradeList({
  trades,
  className,
}: {
  trades: readonly BacktestTrade[];
  className?: string;
}) {
  if (trades.length === 0) {
    return (
      <div className="flex h-36 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border px-4 text-center">
        <p className="text-sm font-medium">No completed trades</p>
        <p className="max-w-md text-xs text-muted-foreground">
          The strategy stayed flat for this candle series or its first signal had not yet exited.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto rounded-md border border-border/70", className)}>
      <table className="w-full min-w-[760px] border-collapse text-xs">
        <caption className="sr-only">Backtest trade list</caption>
        <thead className="bg-muted/35">
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">#</th>
            <th scope="col" className="px-2 py-2 font-medium">Side</th>
            <th scope="col" className="px-2 py-2 font-medium">Entry</th>
            <th scope="col" className="px-2 py-2 font-medium">Exit</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Qty</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Entry price</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Exit price</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Fees</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Net PnL</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Return</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade, index) => (
            <tr key={trade.id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 text-muted-foreground">{index + 1}</td>
              <td className="px-2 py-2">
                <Badge variant={trade.side === "long" ? "bull" : "bear"}>
                  {trade.side}
                </Badge>
              </td>
              <td className="px-2 py-2 whitespace-nowrap text-muted-foreground">
                {formatDateTime(trade.entryTime)}
                {trade.entryReason && (
                  <span className="block max-w-40 truncate text-[10px]" title={trade.entryReason}>
                    {trade.entryReason}
                  </span>
                )}
              </td>
              <td className="px-2 py-2 whitespace-nowrap text-muted-foreground">
                {formatDateTime(trade.exitTime)}
                {trade.exitReason && (
                  <span className="block max-w-40 truncate text-[10px]" title={trade.exitReason}>
                    {trade.exitReason}
                  </span>
                )}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {trade.quantity.toLocaleString("en-US", { maximumFractionDigits: 8 })}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {formatPrice(trade.entryPrice)}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums">
                {formatPrice(trade.exitPrice)}
              </td>
              <td className="px-2 py-2 text-right font-mono tabular-nums text-muted-foreground">
                {formatMoney(trade.entryFee + trade.exitFee)}
              </td>
              <td
                className={cn(
                  "px-2 py-2 text-right font-mono font-semibold tabular-nums",
                  trade.netPnl > 0 && "text-bull",
                  trade.netPnl < 0 && "text-bear",
                )}
              >
                {formatSignedMoney(trade.netPnl)}
              </td>
              <td
                className={cn(
                  "px-3 py-2 text-right font-mono tabular-nums",
                  trade.returnPct > 0 && "text-bull",
                  trade.returnPct < 0 && "text-bear",
                )}
              >
                {formatSignedPct(trade.returnPct)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
