import { Badge } from "@/components/ui/badge";
import { cn, formatPrice } from "@/lib/utils";
import type { BacktestTrade } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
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
  const { t } = useChartT();

  if (trades.length === 0) {
    return (
      <div className="flex h-36 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border px-4 text-center">
        <p className="text-sm font-medium">{t("bt.table.empty")}</p>
        <p className="max-w-md text-xs text-muted-foreground">{t("bt.table.emptyHint")}</p>
      </div>
    );
  }

  let cumulative = 0;
  const cumulativePnls = trades.map((trade) => {
    cumulative += trade.netPnl;
    return cumulative;
  });

  return (
    <div className={cn("overflow-x-auto rounded-md border border-border/70", className)}>
      <div className="max-h-80 overflow-y-auto">
        <table className="w-full min-w-[860px] border-collapse text-xs">
          <caption className="sr-only">{t("bt.table.caption")}</caption>
          <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-sm">
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-3 py-1.5 font-medium">{t("bt.table.num")}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{t("bt.table.side")}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{t("bt.table.entry")}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{t("bt.table.exit")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.qty")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.entryPrice")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.exitPrice")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.bars")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.fees")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.netPnl")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.return")}</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("bt.table.cumPnl")}</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((trade, index) => (
              <tr key={trade.id} className="border-b border-border/60 last:border-0 hover:bg-muted/20">
                <td className="px-3 py-1.5 text-muted-foreground">{index + 1}</td>
                <td className="px-2 py-1.5">
                  <Badge variant={trade.side === "long" ? "bull" : "bear"}>
                    {trade.side === "long" ? t("bt.table.long") : t("bt.table.short")}
                  </Badge>
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap text-muted-foreground">
                  {formatDateTime(trade.entryTime)}
                  {trade.entryReason && (
                    <span className="block max-w-40 truncate text-[10px]" title={trade.entryReason}>
                      {trade.entryReason}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap text-muted-foreground">
                  {formatDateTime(trade.exitTime)}
                  {trade.exitReason && (
                    <span className="block max-w-40 truncate text-[10px]" title={trade.exitReason}>
                      {trade.exitReason}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {trade.quantity.toLocaleString("en-US", { maximumFractionDigits: 8 })}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {formatPrice(trade.entryPrice)}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {formatPrice(trade.exitPrice)}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                  {trade.barsHeld}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                  {formatMoney(trade.entryFee + trade.exitFee)}
                </td>
                <td
                  className={cn(
                    "px-2 py-1.5 text-right font-mono font-semibold tabular-nums",
                    trade.netPnl > 0 && "text-bull",
                    trade.netPnl < 0 && "text-bear",
                  )}
                >
                  {formatSignedMoney(trade.netPnl)}
                </td>
                <td
                  className={cn(
                    "px-2 py-1.5 text-right font-mono tabular-nums",
                    trade.returnPct > 0 && "text-bull",
                    trade.returnPct < 0 && "text-bear",
                  )}
                >
                  {formatSignedPct(trade.returnPct)}
                </td>
                <td
                  className={cn(
                    "px-3 py-1.5 text-right font-mono tabular-nums",
                    cumulativePnls[index] > 0 && "text-bull",
                    cumulativePnls[index] < 0 && "text-bear",
                  )}
                >
                  {formatSignedMoney(cumulativePnls[index])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
