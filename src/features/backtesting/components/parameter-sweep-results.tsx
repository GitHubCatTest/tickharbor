import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { BacktestSweepSummary } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { formatMoney, formatSignedMoney, formatSignedPct } from "./format";

const RATIO_METRICS = new Set(["profitFactor", "sharpeRatio", "sortinoRatio", "calmarRatio"]);

function formatMetricValue(value: number, metric: string): string {
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "—";
  if (metric.toLowerCase().includes("pct") || metric === "winRate") return `${value.toFixed(2)}%`;
  if (RATIO_METRICS.has(metric)) return value.toFixed(2);
  return formatSignedMoney(value);
}

function formatParameters(
  parameters: Readonly<Record<string, number>>,
  parameterLabels: Readonly<Record<string, string>>,
): string {
  return Object.entries(parameters)
    .map(([key, value]) => `${parameterLabels[key] ?? key}=${value}`)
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
  const { t } = useChartT();
  const visibleRuns = summary.results.slice(0, 10);
  const parameterLabels: Record<string, string> = {
    fastPeriod: t("bt.lab.parameters.fastPeriod"),
    slowPeriod: t("bt.lab.parameters.slowPeriod"),
    period: t("bt.lab.parameters.period"),
    oversold: t("bt.lab.parameters.oversold"),
    exitLevel: t("bt.lab.parameters.exitLevel"),
    overbought: t("bt.lab.parameters.overbought"),
  };

  return (
    <section
      aria-label={t("bt.sweep.panel")}
      className={cn("border-b border-border bg-muted/20", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("bt.sweep.ranking")}
          </h3>
          <Badge variant="warning" className="text-[10px]">{t("bt.sweep.inSample")}</Badge>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {t("bt.sweep.runsShown", {
            completed: summary.completedCombinations,
            total: summary.totalCombinations,
            shown: visibleRuns.length,
          })}
        </span>
      </div>
      <div className="max-h-36 overflow-auto border-t border-border/60">
        <table className="w-full min-w-[720px] border-collapse text-xs">
          <caption className="sr-only">
            {t("bt.sweep.caption", { metric: t(`bt.lab.metrics.${summary.metric}`) })}
          </caption>
          <thead className="sticky top-0 bg-muted/95">
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-3 py-1.5 font-medium">{t("bt.sweep.rank")}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{t("bt.sweep.parameters")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.sweep.metric")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.sweep.netPnl")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.sweep.return")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.sweep.trades")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.sweep.maxDd")}</th>
              {onSelectRun && <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("bt.sweep.report")}</th>}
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
                  <td className="px-2 py-1.5 font-mono whitespace-nowrap">{formatParameters(run.parameters, parameterLabels)}</td>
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
                        aria-pressed={selected}
                      >
                        {selected ? t("bt.sweep.viewing") : t("bt.sweep.view")}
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
        {t("bt.sweep.overfitWarning", {
          equity: summary.best ? formatMoney(summary.best.result.finalEquity) : "—",
        })}
      </p>
    </section>
  );
}
