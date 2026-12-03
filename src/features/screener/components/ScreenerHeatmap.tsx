import { useMemo } from "react";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { isSameChartSymbol } from "@/features/chart/utils/chart-symbol-url";
import { baseAssetFromTicker } from "@/lib/market-icons";
import { cn, formatCompact, formatPercent, formatPrice } from "@/lib/utils";
import {
  screenerHeatmapColorValue,
  screenerHeatmapSizeValue,
  screenerHeatmapTileColor,
  selectScreenerHeatmapRows,
} from "../screener-heatmap";
import { squarifiedTreemap } from "../screener-utils";
import { useElementSize } from "../use-element-size";
import type {
  ScreenerHeatmapColorMetric,
  ScreenerHeatmapSettings,
  ScreenerTicker,
} from "../types";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function tileLabel(ticker: string): string {
  if (ticker.startsWith("SIM:")) return ticker.slice(4);
  return baseAssetFromTicker(ticker);
}

function formatColorMetricValue(
  value: number | null,
  metric: ScreenerHeatmapColorMetric,
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (metric === "volumeValue") return formatCompact(value);
  if (metric === "change") return formatPercent(value);
  return `${value.toFixed(2)}%`;
}

export function ScreenerHeatmap({
  rows,
  activeSymbol,
  settings,
  onSelect,
  t,
}: {
  rows: ScreenerTicker[];
  activeSymbol: PartialSymbolInfo | null;
  settings: ScreenerHeatmapSettings;
  onSelect: (row: ScreenerTicker) => void;
  t: Translate;
}) {
  const [containerRef, size] = useElementSize<HTMLDivElement>();

  const tiles = useMemo(() => {
    const area = size.width * size.height;
    const count = area > 150_000 ? 48 : area > 70_000 ? 36 : 28;
    const selected = selectScreenerHeatmapRows(rows, count, settings.sizeMetric);
    const weights = selected.map((row) =>
      Math.max(screenerHeatmapSizeValue(row, settings.sizeMetric), 1),
    );
    const rects = squarifiedTreemap(weights, size.width, size.height);
    return selected.map((row, index) => ({ row, rect: rects[index] }));
  }, [rows, settings.sizeMetric, size.width, size.height]);

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={t("screener.heatmap")}
      className="relative min-h-0 flex-1 overflow-hidden bg-surface-sunken/35"
    >
      {tiles.map(({ row, rect }) => {
        if (!rect || rect.width < 3 || rect.height < 3) return null;
        const width = Math.max(0, rect.width - 1);
        const height = Math.max(0, rect.height - 1);
        const active = isSameChartSymbol(activeSymbol, row);
        const showPrice = rect.width > 86 && rect.height > 48;
        const showMetric = rect.width > 48 && rect.height > 28;
        const showSource = rect.width > 68 && rect.height > 24;
        const colorValue = screenerHeatmapColorValue(row, settings.colorMetric);
        const metricValue = formatColorMetricValue(colorValue, settings.colorMetric);
        const sizeValue = formatCompact(
          screenerHeatmapSizeValue(row, settings.sizeMetric),
        );
        const metricLabel = t(`screener.col.${settings.colorMetric}`);
        return (
          <button
            key={row.id}
            type="button"
            title={`${row.ticker} · ${row.exchange} · ${metricValue}`}
            aria-label={t("screener.heatmapTileMetric", {
              ticker: row.ticker,
              exchange: row.exchange,
              metric: metricLabel,
              value: metricValue,
              size: sizeValue,
            })}
            className={cn(
              "absolute overflow-hidden rounded-[3px] border border-background/50 p-1 text-left text-foreground outline-none transition-colors hover:border-foreground/25 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring",
              active && "border-ring ring-1 ring-ring",
            )}
            style={{
              left: rect.x,
              top: rect.y,
              width,
              height,
              background: screenerHeatmapTileColor(colorValue, settings.colorMetric),
            }}
            onClick={() => onSelect(row)}
          >
            <span className="flex min-w-0 items-baseline gap-1 text-[10px] font-semibold leading-3 tracking-wide">
              <span className="min-w-0 truncate">{tileLabel(row.ticker)}</span>
              {showSource && (
                <span className="shrink-0 text-[8px] font-medium uppercase tracking-normal text-foreground/60">
                  {row.source}
                </span>
              )}
            </span>
            {showPrice && (
              <span className="mt-0.5 block truncate font-mono text-[10px] leading-3 text-foreground/80">
                {formatPrice(row.price)}
              </span>
            )}
            {showMetric && (
              <span className="mt-0.5 block truncate font-mono text-[10px] font-semibold leading-3 text-foreground/90">
                {metricValue}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
