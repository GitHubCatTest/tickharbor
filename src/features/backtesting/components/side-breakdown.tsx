import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { computeSideMetrics, type BacktestTrade } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { formatNumber, formatPct, formatSignedMoney } from "./format";

/**
 * TradingView-style long/short/all trade statistics table. All rows use the
 * same aggregation as the headline metrics so numbers reconcile exactly.
 */
export function BacktestSideBreakdown({
  trades,
  className,
}: {
  trades: readonly BacktestTrade[];
  className?: string;
}) {
  const { t } = useChartT();
  const rows = useMemo(() => {
    const all = computeSideMetrics(trades);
    const long = computeSideMetrics(trades.filter((trade) => trade.side === "long"));
    const short = computeSideMetrics(trades.filter((trade) => trade.side === "short"));
    return [
      { key: "all", label: t("bt.table.all"), stats: all },
      { key: "long", label: t("bt.table.long"), stats: long },
      { key: "short", label: t("bt.table.short"), stats: short },
    ];
  }, [t, trades]);

  return (
    <div className={cn("overflow-x-auto rounded-md border border-border/70", className)}>
      <table className="w-full min-w-[520px] border-collapse text-xs">
        <caption className="sr-only">{t("bt.side.caption")}</caption>
        <thead className="bg-muted/35">
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-1.5 font-medium">{t("bt.table.side")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.trades")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.winLoss")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.winRate")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.table.netPnl")}</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("bt.table.profitFactor")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-border/60 last:border-0">
              <th scope="row" className="px-3 py-1.5 text-left font-medium">
                {row.label}
              </th>
              <td className="px-2 py-1.5 text-right font-mono tabular-nums">{row.stats.trades}</td>
              <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                {row.stats.winningTrades}/{row.stats.losingTrades}
              </td>
              <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                {formatPct(row.stats.winRate)}
              </td>
              <td
                className={cn(
                  "px-2 py-1.5 text-right font-mono font-semibold tabular-nums",
                  row.stats.netPnl > 0 && "text-bull",
                  row.stats.netPnl < 0 && "text-bear",
                )}
              >
                {formatSignedMoney(row.stats.netPnl)}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                {formatNumber(row.stats.profitFactor)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
