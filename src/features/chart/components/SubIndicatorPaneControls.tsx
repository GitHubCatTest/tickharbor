import { useMemo } from "react";
import { KLineChart } from "@/core/klinechart";
import { useIndicators, useKlinechartsUI } from "@/core/headless";
import { IndicatorLegendChip } from "@/features/chart/components/indicator-legend-chip";
import { useChartCrosshairIndex } from "@/features/chart/hooks/use-chart-crosshair-index";
import { useChartPaneLegendInset } from "@/features/chart/hooks/use-chart-pane-legend-inset";
import { useIsChartPhoneLayout } from "@/features/chart/hooks/use-is-chart-phone-layout";
import { cn } from "@/lib/utils";

/** Indicator legends owned by their individual sub-panes. */
export function SubIndicatorPaneControls() {
  const { state } = useKlinechartsUI();
  const ind = useIndicators();
  const dataIndex = useChartCrosshairIndex();
  const inset = useChartPaneLegendInset();
  const isPhone = useIsChartPhoneLayout();

  const entriesByPane = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const [name, paneId] of Object.entries(ind.activeSubIndicators)) {
      if (!paneId) continue;
      const existing = grouped.get(paneId);
      if (existing) existing.push(name);
      else grouped.set(paneId, [name]);
    }
    return Array.from(grouped.entries());
  }, [ind.activeSubIndicators]);

  if (entriesByPane.length === 0) return null;

  return (
    <>
      {entriesByPane.map(([paneId, names]) => (
        <KLineChart.Widget key={paneId} paneId={paneId} position="main">
          <div
            className={cn(
              "chart-pane-legend pointer-events-none absolute z-20 flex max-w-[calc(100%-1rem)] flex-col items-start",
              isPhone ? "gap-1.5" : "gap-1",
            )}
            style={{ left: inset.left, top: isPhone ? 4 : 6 }}
          >
            {names.map((name) => (
              <IndicatorLegendChip
                key={`sub-${name}-${paneId}`}
                name={name}
                paneId={paneId}
                isMain={false}
                dataIndex={dataIndex}
                chart={state.chart}
              />
            ))}
          </div>
        </KLineChart.Widget>
      ))}
    </>
  );
}
