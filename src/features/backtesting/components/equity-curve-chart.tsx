import { useId, useMemo, useState } from "react";
import { cn, formatPrice } from "@/lib/utils";
import type { EquityCurvePoint } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { formatDateTime, formatMoney, formatSignedMoney } from "./format";

const WIDTH = 640;
const HEIGHT = 220;
const PADDING = { top: 14, right: 14, bottom: 16, left: 14 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function EquityCurveChart({
  points,
  initialCash,
  className,
}: {
  points: readonly EquityCurvePoint[];
  initialCash: number;
  className?: string;
}) {
  const { t } = useChartT();
  const reactId = useId().replace(/:/g, "");
  const gradientId = `equity-gradient-${reactId}`;
  const titleId = `equity-title-${reactId}`;
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const geometry = useMemo(() => {
    if (points.length < 2) return null;
    const plotWidth = WIDTH - PADDING.left - PADDING.right;
    const plotHeight = HEIGHT - PADDING.top - PADDING.bottom;
    const values = [...points.map((point) => point.equity), initialCash];
    let min = Math.min(...values);
    let max = Math.max(...values);
    const range = max - min;
    const pad = range > 0 ? range * 0.08 : Math.max(Math.abs(max) * 0.02, 1);
    min -= pad;
    max += pad;
    const domain = max - min;

    const xForIndex = (index: number) =>
      PADDING.left + (index / (points.length - 1)) * plotWidth;
    const yForValue = (value: number) =>
      PADDING.top + ((max - value) / domain) * plotHeight;

    const coordinates = points.map((point, index) => ({
      point,
      x: xForIndex(index),
      y: yForValue(point.equity),
    }));
    const linePath = coordinates
      .map((coordinate, index) =>
        `${index === 0 ? "M" : "L"}${coordinate.x.toFixed(2)},${coordinate.y.toFixed(2)}`,
      )
      .join(" ");
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    const bottom = HEIGHT - PADDING.bottom;
    const areaPath = `${linePath} L${last.x.toFixed(2)},${bottom.toFixed(2)} L${first.x.toFixed(2)},${bottom.toFixed(2)} Z`;
    const gridValues = Array.from({ length: 4 }, (_, index) =>
      min + ((index + 1) / 5) * domain,
    );

    const drawdownGeometry = (() => {
      const stripHeight = 40;
      const maxDd = Math.max(...points.map((point) => point.drawdownPct), 0);
      if (!(maxDd > 0)) return null;
      const ddCoordinates = points.map((point, index) => ({
        x: xForIndex(index),
        // drawdownPct is positive-down; zero hugs the top of the strip.
        y: (point.drawdownPct / maxDd) * stripHeight,
      }));
      const ddLine = ddCoordinates
        .map((coordinate, index) =>
          `${index === 0 ? "M" : "L"}${coordinate.x.toFixed(2)},${coordinate.y.toFixed(2)}`,
        )
        .join(" ");
      const firstX = ddCoordinates[0].x;
      const lastX = ddCoordinates[ddCoordinates.length - 1].x;
      return {
        height: stripHeight,
        maxDd,
        areaPath: `${ddLine} L${lastX.toFixed(2)},0 L${firstX.toFixed(2)},0 Z`,
        linePath: ddLine,
      };
    })();

    return {
      areaPath,
      bottom,
      coordinates,
      drawdownGeometry,
      gridValues,
      linePath,
      plotWidth,
      xForIndex,
      yForValue,
    };
  }, [initialCash, points]);

  if (!geometry) {
    return (
      <div className="flex h-52 items-center justify-center rounded-md border border-border/70 bg-muted/20 text-sm text-muted-foreground">
        {t("bt.equity.empty")}
      </div>
    );
  }

  const finalPoint = points[points.length - 1];
  const positive = finalPoint.equity >= initialCash;
  const hover = hoverIndex != null ? geometry.coordinates[hoverIndex] : null;
  const baselineY = geometry.yForValue(initialCash);

  return (
    <figure className={cn("min-w-0", className)}>
      <div className="relative overflow-hidden rounded-md border border-border/70 bg-surface-sunken/40">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-labelledby={titleId}
          className={cn(
            "block h-52 w-full touch-none select-none",
            positive ? "text-bull" : "text-bear",
          )}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            const viewX = ((event.clientX - rect.left) / rect.width) * WIDTH;
            const ratio = (viewX - PADDING.left) / geometry.plotWidth;
            setHoverIndex(clamp(Math.round(ratio * (points.length - 1)), 0, points.length - 1));
          }}
          onPointerLeave={() => setHoverIndex(null)}
        >
          <title id={titleId}>
            {t("bt.equity.endingAt", { value: formatMoney(finalPoint.equity) })}
          </title>
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.26" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.015" />
            </linearGradient>
          </defs>

          {geometry.gridValues.map((value) => {
            const y = geometry.yForValue(value);
            return (
              <line
                key={value}
                x1={PADDING.left}
                x2={WIDTH - PADDING.right}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="3 5"
                strokeWidth="1"
                opacity="0.65"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          <line
            x1={PADDING.left}
            x2={WIDTH - PADDING.right}
            y1={baselineY}
            y2={baselineY}
            stroke="var(--muted-foreground)"
            strokeDasharray="5 5"
            strokeWidth="1"
            opacity="0.75"
            vectorEffect="non-scaling-stroke"
          />

          <path d={geometry.areaPath} fill={`url(#${gradientId})`} />
          <path
            d={geometry.linePath}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />

          {hover && (
            <g>
              <line
                x1={hover.x}
                x2={hover.x}
                y1={PADDING.top}
                y2={HEIGHT - PADDING.bottom}
                stroke="var(--foreground)"
                strokeWidth="1"
                opacity="0.28"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={hover.x} cy={hover.y} r="4" fill="currentColor" stroke="var(--background)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </g>
          )}
        </svg>

        {geometry.drawdownGeometry && (
          <svg
            viewBox={`0 0 ${WIDTH} ${geometry.drawdownGeometry.height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={t("bt.equity.underwater", {
              value: `${geometry.drawdownGeometry.maxDd.toFixed(2)}%`,
            })}
            className="mt-1 block h-9 w-full text-bear/80"
          >
            <title>
              {t("bt.equity.underwater", {
                value: `${geometry.drawdownGeometry.maxDd.toFixed(2)}%`,
              })}
            </title>
            <path d={geometry.drawdownGeometry.areaPath} fill="currentColor" opacity="0.22" />
            <path
              d={geometry.drawdownGeometry.linePath}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={PADDING.left}
              x2={WIDTH - PADDING.right}
              y1={0.5}
              y2={0.5}
              stroke="var(--muted-foreground)"
              strokeWidth="1"
              opacity="0.6"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}

        {hover && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-md border border-border bg-popover/95 px-2.5 py-2 text-xs shadow-lg backdrop-blur-sm"
            style={{
              left: `${(hover.x / WIDTH) * 100}%`,
              transform: hover.x > WIDTH * 0.68 ? "translateX(calc(-100% - 8px))" : "translateX(8px)",
            }}
          >
            <div className="font-medium text-popover-foreground">
              {formatMoney(hover.point.equity)}
            </div>
            <div className="mt-0.5 text-muted-foreground">
              {formatDateTime(hover.point.timestamp)}
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground">{t("bt.equity.close")}</span>
              <span className="text-right">{formatPrice(hover.point.close)}</span>
              <span className="text-muted-foreground">{t("bt.equity.unrealizedPnl")}</span>
              <span className="text-right">{formatSignedMoney(hover.point.unrealizedPnl)}</span>
              <span className="text-muted-foreground">{t("bt.equity.drawdown")}</span>
              <span className="text-right">{hover.point.drawdownPct.toFixed(2)}%</span>
            </div>
          </div>
        )}
      </div>

      <figcaption className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <span>{formatDateTime(points[0].timestamp)}</span>
        <span>
          {t("bt.equity.initial")} <b className="font-mono text-foreground">{formatMoney(initialCash)}</b>
        </span>
        <span>{formatDateTime(finalPoint.timestamp)}</span>
      </figcaption>
    </figure>
  );
}
