import { cn, formatPrice } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import type { ExecutionTradeSnapshot } from "@/features/trading/execution";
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
  trades: readonly ExecutionTradeSnapshot[];
  className?: string;
}) {
  const { t } = useChartT();
  if (trades.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">{t("paper.trades.emptyTitle")}</p>
        <p className="text-xs text-muted-foreground">
          {t("paper.trades.emptyDescription")}
        </p>
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={t("paper.trades.caption")}
      className={cn("overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", className)}
    >
      <table className="w-full min-w-[680px] border-collapse text-xs">
        <caption className="sr-only">{t("paper.trades.caption")}</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">{t("paper.trades.time")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.trades.symbol")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.trades.side")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.trades.effect")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.trades.quantity")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.trades.price")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.trades.fee")}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{t("paper.trades.realized")}</th>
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
                {t(`paper.sides.${trade.side}`)}
              </td>
              <td className="px-2 py-2 capitalize text-muted-foreground">
                {t(`paper.trades.effects.${trade.positionEffect}`)}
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
