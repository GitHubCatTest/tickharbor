import { useCallback } from "react";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { buildBacktestCsvExport, type BacktestResult } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { BacktestMetricsGrid } from "./metrics-grid";
import { BacktestTradeList } from "./trade-list";
import { BacktestSideBreakdown } from "./side-breakdown";
import { MonthlyReturnsTable } from "./monthly-returns-table";
import { EquityCurveChart } from "./equity-curve-chart";
import { BacktestRunComparisonCard } from "./run-comparison-card";
import { downloadTextFile, slugifyFilenamePart } from "./download";
import { formatDate, formatMoney, formatSignedMoney, formatSignedPct } from "./format";

export interface BacktestingResultsPanelProps {
  result: BacktestResult;
  className?: string;
  title?: string;
  /** Human-readable data identity stored beside a comparison baseline. */
  comparisonContext?: string;
  /** Human-readable parameter identity stored beside a comparison baseline. */
  comparisonParameterSummary?: string;
}

/** Dockable backtest report: headline metrics, equity curve, and auditable trades. */
export function BacktestingResultsPanel({
  result,
  className,
  title,
  comparisonContext,
  comparisonParameterSummary,
}: BacktestingResultsPanelProps) {
  const { t } = useChartT();
  const profitable = result.metrics.netProfit >= 0;
  const heading = title ?? t("bt.title");

  const exportCsv = useCallback(
    (kind: "trades" | "equity" | "summary") => {
      const exports = buildBacktestCsvExport(result);
      const slug = slugifyFilenamePart(result.strategyName);
      if (kind === "trades") {
        downloadTextFile(`backtest-${slug}-trades.csv`, exports.tradesCsv);
      } else if (kind === "equity") {
        downloadTextFile(`backtest-${slug}-equity.csv`, exports.equityCurveCsv);
      } else {
        downloadTextFile(`backtest-${slug}-summary.csv`, exports.summaryCsv);
      }
    },
    [result],
  );

  return (
    <section
      className={cn(
        "flex h-full min-h-0 w-full flex-col overflow-hidden bg-card text-card-foreground",
        className,
      )}
      aria-label={t("bt.resultsPanel")}
    >
      <header className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {heading}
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                aria-label={t("bt.export.label")}
              >
                <Download className="size-3.5" />
                {t("bt.export.button")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => exportCsv("trades")}>
                {t("bt.export.trades")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportCsv("equity")}>
                {t("bt.export.equity")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportCsv("summary")}>
                {t("bt.export.summary")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-3">
          <BacktestMetricsGrid metrics={result.metrics} />
          <BacktestRunComparisonCard
            result={result}
            dataContext={comparisonContext}
            parameterSummary={comparisonParameterSummary}
          />

          <section aria-label={t("bt.side.title")} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("bt.side.title")}
            </h3>
            <BacktestSideBreakdown trades={result.trades} />
          </section>

          <section aria-label={t("bt.equityCurve")} className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("bt.equityCurve")}
              </h3>
              <span className="text-xs text-muted-foreground">
                {t("bt.final")}{" "}
                <b className="font-mono text-foreground">{formatMoney(result.finalEquity)}</b>
              </span>
            </div>
            <EquityCurveChart
              points={result.equityCurve}
              initialCash={result.initialCash}
            />
          </section>

          {result.monthlyReturns.length > 0 && (
            <section aria-label={t("bt.monthly.title")} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("bt.monthly.title")}
              </h3>
              <MonthlyReturnsTable entries={result.monthlyReturns} />
            </section>
          )}

          <section aria-label={t("bt.trades")} className="space-y-2 pb-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("bt.trades")}
              </h3>
              <span className="text-xs text-muted-foreground">
                {t("bt.tradesCompleted", { count: result.trades.length })}
              </span>
            </div>
            <BacktestTradeList trades={result.trades} />
          </section>
        </div>
      </ScrollArea>
    </section>
  );
}
