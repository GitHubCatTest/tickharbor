import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatPrice } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import type { PaperPositionView } from "@/features/trading/engine";
import {
  formatMoney,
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
  const { t } = useChartT();
  if (positions.length === 0) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm font-medium">{t("paper.positions.emptyTitle")}</p>
        <p className="text-xs text-muted-foreground">
          {t("paper.positions.emptyDescription")}
        </p>
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={t("paper.positions.caption")}
      className={cn("overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", className)}
    >
      <table className="w-full min-w-[700px] border-collapse text-xs">
        <caption className="sr-only">{t("paper.positions.caption")}</caption>
        <thead>
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">{t("paper.positions.symbol")}</th>
            <th scope="col" className="px-2 py-2 font-medium">{t("paper.positions.side")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.quantity")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.averageEntry")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.mark")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.value")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.unrealized")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.realized")}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">{t("paper.positions.margin")}</th>
            {onClosePosition && <th scope="col" className="px-3 py-2 text-right font-medium">{t("paper.positions.action")}</th>}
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
                    {t(`paper.positions.sides.${position.side}`)}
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
                <td className="px-2 py-2 text-right font-mono tabular-nums text-muted-foreground">
                  {formatMoney(view.marketValue)}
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
                <td
                  className={cn(
                    "px-2 py-2 text-right font-mono tabular-nums",
                    position.netRealizedPnl > 0 && "text-bull",
                    position.netRealizedPnl < 0 && "text-bear",
                  )}
                >
                  {formatSignedMoney(position.netRealizedPnl)}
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
                      aria-label={t("paper.positions.closeAria", { symbol: position.symbol })}
                    >
                      <X className="size-3" />
                      {t("paper.positions.close")}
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
