import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { BacktestResult } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { formatDate, formatDateTime, formatNumber, formatPct, formatSignedMoney, formatSignedPct } from "./format";
import {
  BACKTEST_COMPARISON_METRICS,
  clearBacktestComparisonSnapshot,
  compareComparisonMetricValues,
  createBacktestRunSnapshot,
  readBacktestComparisonSnapshot,
  writeBacktestComparisonSnapshot,
  type BacktestComparisonMetricKey,
  type BacktestComparisonStorage,
  type BacktestRunSnapshot,
} from "./run-comparison";

function browserLocalStorage(): BacktestComparisonStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function formatComparisonValue(key: BacktestComparisonMetricKey, value: number | null): string {
  if (key === "netProfit") return formatSignedMoney(value);
  if (key === "totalReturnPct" || key === "maxDrawdownPct" || key === "winRate") {
    return formatPct(value);
  }
  if (key === "totalTrades") return value == null ? "—" : String(value);
  return formatNumber(value);
}

function formatComparisonDelta(key: BacktestComparisonMetricKey, value: number | null): string {
  if (value == null) return "—";
  if (key === "netProfit") return formatSignedMoney(value);
  if (key === "totalReturnPct" || key === "maxDrawdownPct" || key === "winRate") {
    return formatSignedPct(value);
  }
  if (key === "totalTrades") return value > 0 ? `+${value}` : String(value);
  if (!Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${formatNumber(value)}`;
}

/** One small local baseline snapshot, saved only in this browser's localStorage. */
export function BacktestRunComparisonCard({
  result,
  dataContext,
  parameterSummary,
  className,
}: {
  result: BacktestResult;
  dataContext?: string;
  parameterSummary?: string;
  className?: string;
}) {
  const { t } = useChartT();
  const [baseline, setBaseline] = useState<BacktestRunSnapshot | null>(() =>
    readBacktestComparisonSnapshot(browserLocalStorage()),
  );
  const [storageFailed, setStorageFailed] = useState(false);

  const saveBaseline = useCallback(() => {
    const snapshot = createBacktestRunSnapshot(result, { dataContext, parameterSummary });
    if (writeBacktestComparisonSnapshot(snapshot, browserLocalStorage())) {
      setBaseline(snapshot);
      setStorageFailed(false);
    } else {
      setStorageFailed(true);
    }
  }, [dataContext, parameterSummary, result]);

  const clearBaseline = useCallback(() => {
    if (clearBacktestComparisonSnapshot(browserLocalStorage())) {
      setBaseline(null);
      setStorageFailed(false);
    } else {
      setStorageFailed(true);
    }
  }, []);

  return (
    <section
      aria-label={t("bt.compare.title")}
      className={cn("space-y-2 rounded-md border border-border/70 bg-muted/15 p-2.5", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("bt.compare.title")}
          </h3>
          <p className="mt-0.5 max-w-2xl text-[11px] leading-snug text-muted-foreground">
            {t("bt.compare.description")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={saveBaseline}>
            {baseline ? t("bt.compare.replace") : t("bt.compare.save")}
          </Button>
          {baseline && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={clearBaseline}>
              {t("bt.compare.clear")}
            </Button>
          )}
        </div>
      </div>

      {storageFailed && (
        <p className="text-[11px] text-bear" role="alert">
          {t("bt.compare.storageError")}
        </p>
      )}
      {parameterSummary && (
        <p className="text-[11px] text-muted-foreground">
          {t("bt.compare.currentParameters", { value: parameterSummary })}
        </p>
      )}

      {!baseline ? (
        <p className="text-[11px] text-muted-foreground">{t("bt.compare.empty")}</p>
      ) : (
        <>
          <div className="min-w-0 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">{baseline.strategyName}</span>
            {baseline.parameterSummary && (
              <>
                <span className="mx-1.5">·</span>
                <span>{t("bt.compare.parameters")}: {baseline.parameterSummary}</span>
              </>
            )}
            <span className="mx-1.5">·</span>
            <span>{baseline.dataContext ?? t("bt.compare.unknownContext")}</span>
            <span className="mx-1.5">·</span>
            <span>{formatDate(baseline.startedAt)} – {formatDate(baseline.endedAt)}</span>
            <span className="mx-1.5">·</span>
            <span>{t("bt.compare.savedAt", { value: formatDateTime(baseline.savedAt) })}</span>
          </div>
          <div className="overflow-x-auto rounded-md border border-border/60 bg-background/50">
            <table className="w-full min-w-[560px] border-collapse text-xs">
              <caption className="sr-only">{t("bt.compare.caption")}</caption>
              <thead className="bg-muted/35">
                <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-3 py-1.5 font-medium">{t("bt.compare.metric")}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.compare.current")}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("bt.compare.baseline")}</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">{t("bt.compare.delta")}</th>
                </tr>
              </thead>
              <tbody>
                {BACKTEST_COMPARISON_METRICS.map((key) => {
                  const currentValue = result.metrics[key];
                  const baselineValue = baseline.metrics[key];
                  const delta = compareComparisonMetricValues(currentValue, baselineValue);
                  return (
                    <tr key={key} className="border-b border-border/50 last:border-0">
                      <th scope="row" className="px-3 py-1.5 text-left font-medium">
                        {t(`bt.compare.metrics.${key}`)}
                      </th>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {formatComparisonValue(key, currentValue)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                        {formatComparisonValue(key, baselineValue)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {formatComparisonDelta(key, delta)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
