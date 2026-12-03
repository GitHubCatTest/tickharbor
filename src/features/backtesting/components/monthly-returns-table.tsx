import { useMemo } from "react";
import { cn } from "@/lib/utils";
import type { MonthlyReturnEntry } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";

interface YearRow {
  readonly year: number;
  /** Month number (1-12) to return percent, nulls preserved as undefined. */
  readonly months: ReadonlyMap<number, number | null>;
  /** Compounded return across the months present in this year, percent. */
  readonly yearTotalPct: number | null;
}

function buildYearRows(entries: readonly MonthlyReturnEntry[]): YearRow[] {
  const years = new Map<number, Map<number, number | null>>();
  for (const entry of entries) {
    if (!years.has(entry.year)) years.set(entry.year, new Map());
    years.get(entry.year)!.set(entry.month, entry.returnPct);
  }
  return [...years.entries()]
    .sort(([left], [right]) => left - right)
    .map(([year, months]) => {
      // Compound the present months multiplicatively: each monthly return is
      // measured on the prior month-end equity, so chaining them reproduces
      // the year-to-date return (skipping unmeasurable null buckets).
      let growth: number | null = null;
      for (const month of [...months.keys()].sort((a, b) => a - b)) {
        const value = months.get(month);
        if (value == null || !Number.isFinite(value)) continue;
        growth = (growth ?? 1) * (1 + value / 100);
      }
      return { year, months, yearTotalPct: growth == null ? null : (growth - 1) * 100 };
    });
}

function cellTone(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "text-muted-foreground/60";
  if (value > 0) return "text-bull";
  if (value < 0) return "text-bear";
  return "text-muted-foreground";
}

function formatCell(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

/**
 * TradingView-style year × month grid of UTC monthly returns. Cells are
 * colored by sign; the trailing column compounds the year. Sparse months are
 * rendered as em-dashes rather than fabricated zeros.
 */
export function MonthlyReturnsTable({
  entries,
  className,
}: {
  entries: readonly MonthlyReturnEntry[];
  className?: string;
}) {
  const { t } = useChartT();
  const rows = useMemo(() => buildYearRows(entries), [entries]);
  if (rows.length === 0) return null;

  return (
    <div className={cn("overflow-x-auto rounded-md border border-border/70", className)}>
      <table className="w-full min-w-[640px] border-collapse text-[11px]">
        <caption className="sr-only">{t("bt.monthly.caption")}</caption>
        <thead className="bg-muted/35">
          <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-2 py-1.5 font-medium">{t("bt.monthly.year")}</th>
            {Array.from({ length: 12 }, (_, index) => (
              <th key={index} scope="col" className="px-1 py-1.5 text-right font-medium">
                {t(`bt.monthly.m${index + 1}`)}
              </th>
            ))}
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              {t("bt.monthly.total")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year} className="border-b border-border/60 last:border-0">
              <th scope="row" className="px-2 py-1 text-left font-mono font-medium tabular-nums">
                {row.year}
              </th>
              {Array.from({ length: 12 }, (_, index) => {
                const value = row.months.get(index + 1);
                return (
                  <td
                    key={index}
                    className={cn("px-1 py-1 text-right font-mono tabular-nums", cellTone(value))}
                  >
                    {formatCell(row.months.has(index + 1) ? value : undefined)}
                  </td>
                );
              })}
              <td
                className={cn(
                  "px-2 py-1 text-right font-mono font-semibold tabular-nums",
                  cellTone(row.yearTotalPct),
                )}
              >
                {formatCell(row.yearTotalPct)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
