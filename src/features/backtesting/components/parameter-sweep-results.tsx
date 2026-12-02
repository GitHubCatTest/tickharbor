import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { BacktestSweepSummary } from "@/features/backtesting/engine";
import { formatMoney, formatSignedMoney, formatSignedPct } from "./format";

function formatMetricValue(value: number, metric: string): string {
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "—";
  if (metric.toLowerCase().includes("pct") || metric === "winRate") return `${value.toFixed(2)}%`;
  if (metric === "profitFactor") return value.toFixed(2);
  return formatSignedMoney(value);
}

function formatParameters(parameters: Readonly<Record<string, number>>): string {
  return Object.entries(parameters)
    .map(([key, value]) => `${key}=${value}`)
    .join("  ");
}

export function ParameterSweepResults({
  summary,
  selectedCombinationIndex,
  onSelectRun,
  className,
}: {
  summary: BacktestSweepSummary;
  selectedCombinationIndex?: number;
  onSelectRun?: (combinationIndex: number) => void;
  className?: string;
}) {
  const visibleRuns = summary.results.slice(0, 10);

  return (
    <section
      aria-label="Parameter sweep results"
      className={cn("border-b border-border bg-muted/20", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Sweep ranking
          </h3>
          <Badge variant="warning" className="text-[10px]">in-sample</Badge>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {summary.completedCombinations}/{summary.totalCombinations} runs; top {visibleRuns.length} shown
        </span>
      </div>
      <div className="max-h-36 overflow-auto border-t border-border/60">
        <table className="w-full min-w-[720px] border-collapse text-xs">
          <caption className="sr-only">Best parameter combinations by {summary.metric}</caption>
          <thead className="sticky top-0 bg-muted/95">
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-3 py-1.5 font-medium">Rank</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Parameters</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Metric</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Net P/L</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Return</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Trades</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Max DD</th>
              {onSelectRun && <th scope="col" className="px-3 py-1.5 text-right font-medium">Report</th>}
            </tr>
          </thead>
          <tbody>
            {visibleRuns.map((run, index) => {
              const metrics = run.result.metrics;
              const selected = run.combinationIndex === selectedCombinationIndex;
              return (
                <tr
                  key={run.combinationIndex}
                  className={cn(
                    "border-b border-border/50 last:border-0",
                    selected && "bg-accent/50",
                  )}
                >
                  <td className="px-3 py-1.5 font-mono text-muted-foreground">#{index + 1}</td>
                  <td className="px-2 py-1.5 font-mono whitespace-nowrap">{formatParameters(run.parameters)}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                    {formatMetricValue(run.score, summary.metric)}
                  </td>
                  <td
                    className={cn(
                      "px-2 py-1.5 text-right font-mono tabular-nums",
                      metrics.netProfit > 0 ? "text-bull" : metrics.netProfit < 0 && "text-bear",
                    )}
                  >
                    {formatSignedMoney(metrics.netProfit)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                    {formatSignedPct(metrics.totalReturnPct)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{metrics.totalTrades}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                    {metrics.maxDrawdownPct.toFixed(2)}%
                  </td>
                  {onSelectRun && (
                    <td className="px-3 py-1 text-right">
                      <Button
                        type="button"
                        variant={selected ? "secondary" : "ghost"}
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => onSelectRun(run.combinationIndex)}
                      >
                        {selected ? "Viewing" : "View"}
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="px-3 py-1.5 text-[11px] leading-snug text-warning-foreground dark:text-warning">
        Sweep winners are optimized on the loaded in-sample candles and can overfit noise.
        Validate out-of-sample before trusting any parameter set. Final equity {summary.best ? formatMoney(summary.best.result.finalEquity) : "—"}.
      </p>
    </section>
  );
}
