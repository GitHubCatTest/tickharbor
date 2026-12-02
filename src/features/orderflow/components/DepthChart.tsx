import { memo, useId } from "react";
import { formatCompact, formatPrice } from "@/lib/utils";
import type { DepthCurveModel, DepthCurvePoint } from "../types";
import type { OrderflowCopy } from "../copy";

const WIDTH = 320;
const HEIGHT = 132;
const PAD_X = 8;
const PAD_TOP = 8;
const PAD_BOTTOM = 22;
const PLOT_HEIGHT = HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE = HEIGHT - PAD_BOTTOM;

interface Scale {
  x(price: number): number;
  y(total: number): number;
}

function makeScale(model: DepthCurveModel): Scale {
  const rawSpan = model.maxPrice - model.minPrice;
  const fallbackSpan = Math.max(model.mid ?? model.maxPrice, 1) * 0.002;
  const span = rawSpan > 0 ? rawSpan : fallbackSpan;
  const min = rawSpan > 0 ? model.minPrice : model.minPrice - span / 2;
  return {
    x: (price) => PAD_X + ((price - min) / span) * (WIDTH - PAD_X * 2),
    y: (total) => PAD_TOP + (1 - total / model.maxTotal) * PLOT_HEIGHT,
  };
}

/** Piecewise-constant liquidity path: horizontal to the next price, then vertical. */
function steppedLine(points: readonly DepthCurvePoint[], scale: Scale): string {
  if (points.length === 0) return "";
  const first = points[0];
  let d = `M ${scale.x(first.price).toFixed(2)} ${scale.y(first.total).toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    const x = scale.x(point.price).toFixed(2);
    const y = scale.y(point.total).toFixed(2);
    d += ` H ${x} V ${y}`;
  }
  return d;
}

function steppedArea(points: readonly DepthCurvePoint[], scale: Scale): string {
  if (points.length < 2) return "";
  const line = steppedLine(points, scale);
  const firstX = scale.x(points[0].price).toFixed(2);
  const lastX = scale.x(points[points.length - 1].price).toFixed(2);
  return `${line} L ${lastX} ${BASELINE} L ${firstX} ${BASELINE} Z`;
}

/** Stepped cumulative-liquidity chart with bid and ask depth on one price axis. */
export const DepthChart = memo(function DepthChart({
  model,
  pricePrecision,
  copy,
}: {
  model: DepthCurveModel;
  pricePrecision: number;
  copy: OrderflowCopy;
}) {
  const titleId = useId();
  const descId = useId();
  const scale = makeScale(model);
  const bidLine = steppedLine(model.bids, scale);
  const askLine = steppedLine(model.asks, scale);
  const bidArea = steppedArea(model.bids, scale);
  const askArea = steppedArea(model.asks, scale);
  const midX = model.mid == null ? null : scale.x(model.mid);
  const bidTotal = model.bids[0]?.total ?? 0;
  const askTotal = model.asks[model.asks.length - 1]?.total ?? 0;

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={copy.depthChartLabel}>
      <div className="min-h-0 flex-1 px-1 pt-1">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="h-full min-h-[72px] w-full"
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
        >
          <title id={titleId}>{copy.depthChartLabel}</title>
          <desc id={descId}>
            {`${copy.totalBidDepth} ${formatCompact(bidTotal)}. ${copy.totalAskDepth} ${formatCompact(askTotal)}.`}
          </desc>

          {[0.25, 0.5, 0.75].map((fraction) => {
            const y = PAD_TOP + PLOT_HEIGHT * fraction;
            return (
              <line
                key={fraction}
                x1={PAD_X}
                x2={WIDTH - PAD_X}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="2 4"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          <line
            x1={PAD_X}
            x2={WIDTH - PAD_X}
            y1={BASELINE}
            y2={BASELINE}
            stroke="var(--border)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />

          {bidArea && <path d={bidArea} fill="var(--bull)" fillOpacity="0.13" />}
          {askArea && <path d={askArea} fill="var(--bear)" fillOpacity="0.13" />}
          {bidLine && (
            <path
              d={bidLine}
              fill="none"
              stroke="var(--bull)"
              strokeWidth="1.7"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {askLine && (
            <path
              d={askLine}
              fill="none"
              stroke="var(--bear)"
              strokeWidth="1.7"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {midX != null && (
            <line
              x1={midX}
              x2={midX}
              y1={PAD_TOP}
              y2={BASELINE}
              stroke="var(--muted-foreground)"
              strokeDasharray="3 3"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}

          <text
            x={PAD_X}
            y={HEIGHT - 7}
            fontSize="9"
            fill="var(--muted-foreground)"
            className="font-mono tabular-nums"
          >
            {formatPrice(model.minPrice, pricePrecision)}
          </text>
          {model.mid != null && (
            <text
              x={WIDTH / 2}
              y={HEIGHT - 7}
              textAnchor="middle"
              fontSize="9"
              fill="var(--foreground)"
              className="font-mono tabular-nums"
            >
              {formatPrice(model.mid, pricePrecision)}
            </text>
          )}
          <text
            x={WIDTH - PAD_X}
            y={HEIGHT - 7}
            textAnchor="end"
            fontSize="9"
            fill="var(--muted-foreground)"
            className="font-mono tabular-nums"
          >
            {formatPrice(model.maxPrice, pricePrecision)}
          </text>
        </svg>
      </div>

      <div className="grid shrink-0 grid-cols-3 border-t border-border px-2 py-1 text-[10px]">
        <div className="min-w-0">
          <div className="uppercase tracking-wide text-bull">{copy.bidDepth}</div>
          <div className="font-mono tabular-nums text-foreground">{formatCompact(bidTotal)}</div>
        </div>
        <div className="min-w-0 text-center">
          <div className="uppercase tracking-wide text-muted-foreground">{copy.mid}</div>
          <div className="font-mono tabular-nums text-foreground">
            {model.mid == null ? "—" : formatPrice(model.mid, pricePrecision)}
          </div>
        </div>
        <div className="min-w-0 text-right">
          <div className="uppercase tracking-wide text-bear">{copy.askDepth}</div>
          <div className="font-mono tabular-nums text-foreground">{formatCompact(askTotal)}</div>
        </div>
      </div>
    </section>
  );
});
