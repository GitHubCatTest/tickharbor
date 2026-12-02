import { useMemo } from "react";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { isSameChartSymbol } from "@/features/chart/utils/chart-symbol-url";
import { baseAssetFromTicker } from "@/lib/market-icons";
import { cn, formatCompact, formatPercent, formatPrice } from "@/lib/utils";
import { squarifiedTreemap, topRowsByVolume } from "../screener-utils";
import { useElementSize } from "../use-element-size";
import type { ScreenerTicker } from "../types";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function tileLabel(ticker: string): string {
  if (ticker.startsWith("SIM:")) return ticker.slice(4);
  return baseAssetFromTicker(ticker);
}

function heatBackground(changePercent: number): string {
  const magnitude = Math.min(Math.abs(changePercent), 8) / 8;
  const strength = 14 + magnitude * 34;
  const color = changePercent >= 0 ? "var(--bull)" : "var(--bear)";
  return `color-mix(in oklch, ${color} ${strength}%, var(--card))`;
}

export function ScreenerHeatmap({
  rows,
  activeSymbol,
  onSelect,
  t,
}: {
  rows: ScreenerTicker[];
  activeSymbol: PartialSymbolInfo | null;
  onSelect: (row: ScreenerTicker) => void;
  t: Translate;
}) {
  const [containerRef, size] = useElementSize<HTMLDivElement>();

  const tiles = useMemo(() => {
    const area = size.width * size.height;
    const count = area > 150_000 ? 48 : area > 70_000 ? 36 : 28;
    const selected = topRowsByVolume(rows, count);
    const weights = selected.map((row) => Math.max(row.volume, 1));
    const rects = squarifiedTreemap(weights, size.width, size.height);
    return selected.map((row, index) => ({ row, rect: rects[index] }));
  }, [rows, size.width, size.height]);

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
        const showChange = rect.width > 48 && rect.height > 28;
        const up = row.changePercent >= 0;
        const change = formatPercent(row.changePercent);
        return (
          <button
            key={row.id}
            type="button"
            title={`${row.ticker} · ${change}`}
            aria-label={t("screener.heatmapTile", {
              ticker: row.ticker,
              exchange: row.exchange,
              change,
              volume: formatCompact(row.volume),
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
              background: heatBackground(row.changePercent),
            }}
            onClick={() => onSelect(row)}
          >
            <span className="block truncate text-[10px] font-semibold leading-3 tracking-wide">
              {tileLabel(row.ticker)}
            </span>
            {showPrice && (
              <span className="mt-0.5 block truncate font-mono text-[10px] leading-3 text-foreground/80">
                {formatPrice(row.price)}
              </span>
            )}
            {showChange && (
              <span
                className={cn(
                  "mt-0.5 block truncate font-mono text-[10px] font-semibold leading-3",
                  up ? "text-bull" : "text-bear",
                )}
              >
                {change}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
