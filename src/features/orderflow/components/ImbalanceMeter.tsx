import { memo } from "react";
import { cn, formatPrice } from "@/lib/utils";
import type { OrderBookImbalance } from "../types";
import type { OrderflowCopy } from "../copy";

interface ImbalanceMeterProps {
  imbalance: OrderBookImbalance | null;
  pricePrecision: number;
  copy: OrderflowCopy;
}

function signedPercent(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(0)}%`;
}

/** Compact bid/ask liquidity pressure strip shown above every order-flow view. */
export const ImbalanceMeter = memo(function ImbalanceMeter({
  imbalance,
  pricePrecision,
  copy,
}: ImbalanceMeterProps) {
  if (!imbalance) return null;

  const bidPct = imbalance.bidShare * 100;
  const askPct = imbalance.askShare * 100;
  const topPct = imbalance.topImbalance * 100;
  const microBps = imbalance.micropriceDeltaBps;

  return (
    <section className="shrink-0 border-b border-border px-2 py-1.5" aria-label={copy.imbalance}>
      <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wide">
        <span className="font-medium text-bull">
          {copy.bids} {bidPct.toFixed(0)}%
        </span>
        <span
          className={cn(
            "font-mono tabular-nums",
            topPct > 0 ? "text-bull" : topPct < 0 ? "text-bear" : "text-muted-foreground",
          )}
          title={copy.topLevels}
        >
          {copy.topLevels} {signedPercent(topPct)}
        </span>
        <span className="font-medium text-bear">
          {copy.asks} {askPct.toFixed(0)}%
        </span>
      </div>

      <div
        role="meter"
        aria-label={copy.imbalance}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Number(bidPct.toFixed(1))}
        aria-valuetext={`${copy.bids} ${bidPct.toFixed(1)}%, ${copy.asks} ${askPct.toFixed(1)}%`}
        className="mt-1 flex h-1.5 overflow-hidden rounded-sm bg-muted"
      >
        <div className="bg-bull/75" style={{ width: `${bidPct}%` }} />
        <div className="flex-1 bg-bear/75" />
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="truncate">
          {copy.microprice}{" "}
          <span
            className={cn(
              "font-mono tabular-nums",
              (microBps ?? 0) > 0 ? "text-bull" : (microBps ?? 0) < 0 ? "text-bear" : "",
            )}
          >
            {microBps == null ? "—" : `${microBps > 0 ? "+" : ""}${microBps.toFixed(1)}bp`}
          </span>
        </span>
        <span className="font-mono tabular-nums">
          {copy.ratio} {imbalance.volumeRatio == null ? "—" : imbalance.volumeRatio.toFixed(2)}
        </span>
        <span className="hidden font-mono tabular-nums min-[260px]:inline">
          μ {imbalance.microprice == null ? "—" : formatPrice(imbalance.microprice, pricePrecision)}
        </span>
      </div>
    </section>
  );
});
