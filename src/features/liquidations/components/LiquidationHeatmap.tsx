import { useId } from "react";
import type { LiquidationHeatBucket } from "../aggregation";
import { formatUsdFull } from "../format";

interface LiquidationHeatmapProps {
  buckets: readonly LiquidationHeatBucket[];
  windowLabel: string;
}

function opacityFor(notional: number, maxNotional: number): number {
  if (notional <= 0 || maxNotional <= 0) return 0;
  return 0.18 + 0.82 * (Math.log1p(notional) / Math.log1p(maxNotional));
}

/**
 * Lightweight two-lane SVG heat strip. Upper lane is liquidated longs
 * (forced sells); lower lane is liquidated shorts (forced buys).
 */
export function LiquidationHeatmap({ buckets, windowLabel }: LiquidationHeatmapProps) {
  const titleId = useId();
  const descriptionId = useId();
  const width = 640;
  const left = 42;
  const right = 12;
  const top = 10;
  const laneHeight = 31;
  const laneGap = 9;
  const plotWidth = width - left - right;
  const bucketWidth = plotWidth / Math.max(1, buckets.length);
  const maxNotional = Math.max(
    0,
    ...buckets.map((bucket) => Math.max(bucket.longNotional, bucket.shortNotional)),
  );
  const hasEvents = buckets.some((bucket) => bucket.count > 0);

  return (
    <figure className="border-b border-border px-3 py-3">
      <figcaption className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Liquidation heat
        </h3>
        <span className="text-[10px] text-muted-foreground">{windowLabel} rolling</span>
      </figcaption>

      <svg
        className="liquidation-heatmap block h-auto w-full"
        viewBox="0 0 640 116"
        role="img"
        aria-labelledby={`${titleId} ${descriptionId}`}
      >
        <title id={titleId}>Rolling long and short liquidation heat map</title>
        <desc id={descriptionId}>
          Rectangles become more opaque as reported liquidation notional rises in each time bucket.
        </desc>

        <text x="2" y={top + laneHeight / 2 + 4} fill="currentColor" className="heatmap-label">
          Long
        </text>
        <text x="2" y={top + laneHeight + laneGap + laneHeight / 2 + 4} fill="currentColor" className="heatmap-label">
          Short
        </text>

        {buckets.map((bucket) => {
          const x = left + bucket.index * bucketWidth;
          const cellWidth = Math.max(1, bucketWidth - 1.5);
          const longOpacity = opacityFor(bucket.longNotional, maxNotional);
          const shortOpacity = opacityFor(bucket.shortNotional, maxNotional);
          return (
            <g key={bucket.index}>
              <rect
                x={x}
                y={top}
                width={cellWidth}
                height={laneHeight}
                rx="2"
                fill="var(--liq-empty)"
              />
              <rect
                x={x}
                y={top + laneHeight + laneGap}
                width={cellWidth}
                height={laneHeight}
                rx="2"
                fill="var(--liq-empty)"
              />
              {bucket.longNotional > 0 ? (
                <rect
                  x={x}
                  y={top}
                  width={cellWidth}
                  height={laneHeight}
                  rx="2"
                  fill="var(--liq-long)"
                  opacity={longOpacity}
                >
                  <title>{`Long liquidations: ${formatUsdFull(bucket.longNotional)} in ${bucket.count} orders`}</title>
                </rect>
              ) : null}
              {bucket.shortNotional > 0 ? (
                <rect
                  x={x}
                  y={top + laneHeight + laneGap}
                  width={cellWidth}
                  height={laneHeight}
                  rx="2"
                  fill="var(--liq-short)"
                  opacity={shortOpacity}
                >
                  <title>{`Short liquidations: ${formatUsdFull(bucket.shortNotional)} in ${bucket.count} orders`}</title>
                </rect>
              ) : null}
            </g>
          );
        })}

        <line x1={left} x2={width - right} y1="88" y2="88" stroke="currentColor" className="heatmap-axis" />
        <text x={left} y="103" fill="currentColor" className="heatmap-label">
          {windowLabel} ago
        </text>
        <text x={width - right} y="103" textAnchor="end" fill="currentColor" className="heatmap-label">
          now
        </text>
      </svg>

      {!hasEvents ? (
        <p className="mt-1 text-xs text-muted-foreground">
          No reported liquidation notional is available for this window yet.
        </p>
      ) : null}
    </figure>
  );
}
