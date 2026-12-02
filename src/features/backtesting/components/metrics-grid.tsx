import { cn } from "@/lib/utils";
import type { BacktestMetrics } from "@/features/backtesting/engine";
import {
  formatMoney,
  formatNumber,
  formatPct,
  formatSignedMoney,
  formatSignedPct,
} from "./format";

function toneFor(value: number): "profit" | "loss" | "neutral" {
  if (value > 0) return "profit";
  if (value < 0) return "loss";
  return "neutral";
}

function MetricCard({
  label,
  value,
  detail,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "profit" | "loss" | "neutral";
}) {
  return (
    <div className="min-w-0 rounded-md border border-border/70 bg-muted/25 px-3 py-2">
      <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-0.5 truncate font-mono text-sm font-semibold tabular-nums",
          tone === "profit" && "text-bull",
          tone === "loss" && "text-bear",
        )}
      >
        {value}
      </dd>
      {detail && <dd className="mt-0.5 truncate text-[11px] text-muted-foreground">{detail}</dd>}
    </div>
  );
}

export function BacktestMetricsGrid({
  metrics,
  className,
}: {
  metrics: BacktestMetrics;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4",
        className,
      )}
      aria-label="Backtest performance metrics"
    >
      <MetricCard
        label="Net profit"
        value={formatSignedMoney(metrics.netProfit)}
        detail={formatSignedPct(metrics.totalReturnPct)}
        tone={toneFor(metrics.netProfit)}
      />
      <MetricCard
        label="Final equity"
        value={formatMoney(metrics.finalEquity)}
        detail={`Started ${formatMoney(metrics.initialCash)}`}
      />
      <MetricCard
        label="Max drawdown"
        value={formatMoney(metrics.maxDrawdown)}
        detail={formatPct(metrics.maxDrawdownPct)}
        tone={metrics.maxDrawdown > 0 ? "loss" : "neutral"}
      />
      <MetricCard
        label="Win rate"
        value={formatPct(metrics.winRate)}
        detail={`${metrics.winningTrades}W / ${metrics.losingTrades}L`}
        tone={metrics.winRate >= 50 ? "profit" : metrics.totalTrades > 0 ? "loss" : "neutral"}
      />
      <MetricCard
        label="Profit factor"
        value={formatNumber(metrics.profitFactor)}
        detail={`Expectancy ${formatSignedMoney(metrics.expectancy)}`}
        tone={metrics.profitFactor > 1 ? "profit" : metrics.totalTrades > 0 ? "loss" : "neutral"}
      />
      <MetricCard
        label="Trades"
        value={String(metrics.totalTrades)}
        detail={`${metrics.longTrades} long · ${metrics.shortTrades} short`}
      />
      <MetricCard
        label="Fees"
        value={formatMoney(metrics.totalFees)}
        detail={`Realized ${formatSignedMoney(metrics.realizedPnl)}`}
      />
      <MetricCard
        label="Exposure"
        value={formatPct(metrics.exposure * 100)}
        detail={`Avg win ${formatMoney(metrics.averageWin)} · avg loss ${formatMoney(metrics.averageLoss)}`}
      />
    </dl>
  );
}
