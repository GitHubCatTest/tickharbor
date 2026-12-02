import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { BacktestResult } from "@/features/backtesting/engine";
import { BacktestMetricsGrid } from "./metrics-grid";
import { BacktestTradeList } from "./trade-list";
import { EquityCurveChart } from "./equity-curve-chart";
import { formatDate, formatMoney, formatSignedMoney, formatSignedPct } from "./format";

export interface BacktestingResultsPanelProps {
  result: BacktestResult;
  className?: string;
  title?: string;
}

/** Dockable backtest report: headline metrics, equity curve, and auditable trades. */
export function BacktestingResultsPanel({
  result,
  className,
  title = "Backtest Results",
}: BacktestingResultsPanelProps) {
  const profitable = result.metrics.netProfit >= 0;

  return (
    <section
      className={cn(
        "flex h-full min-h-0 w-full flex-col overflow-hidden bg-card text-card-foreground",
        className,
      )}
      aria-label="Backtesting results panel"
    >
      <header className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {title}
          </h2>
          <Badge variant="secondary" className="max-w-56 truncate">
            {result.strategyName}
          </Badge>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>
            {formatDate(result.startedAt)} – {formatDate(result.endedAt)}
          </span>
          <span
            className={cn(
              "font-mono font-semibold tabular-nums",
              profitable ? "text-bull" : "text-bear",
            )}
          >
            {formatSignedMoney(result.metrics.netProfit)} / {formatSignedPct(result.metrics.totalReturnPct)}
          </span>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-3">
          <BacktestMetricsGrid metrics={result.metrics} />

          <section aria-label="Equity curve" className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Equity curve
              </h3>
              <span className="text-xs text-muted-foreground">
                Final <b className="font-mono text-foreground">{formatMoney(result.finalEquity)}</b>
              </span>
            </div>
            <EquityCurveChart
              points={result.equityCurve}
              initialCash={result.initialCash}
            />
          </section>

          <section aria-label="Trade list" className="space-y-2 pb-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Trades
              </h3>
              <span className="text-xs text-muted-foreground">
                {result.trades.length} completed
              </span>
            </div>
            <BacktestTradeList trades={result.trades} />
          </section>
        </div>
      </ScrollArea>
    </section>
  );
}
