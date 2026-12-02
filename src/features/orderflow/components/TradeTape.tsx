import { memo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatPrice } from "@/lib/utils";
import { formatOrderflowSize, formatSignedCompact, formatTapeTime } from "../format";
import type { OrderflowCopy } from "../copy";
import type { TradeTapeState } from "../types";

function statusDetail(copy: OrderflowCopy, state: TradeTapeState): string {
  if (state.status.mode === "synthetic") {
    if (state.status.reason === "simulated-source") return copy.tapeSimulatedSource;
    if (state.status.reason === "no-live-adapter") return copy.tapeNoAdapter;
    return copy.tapeLiveUnavailable;
  }
  return copy.tapeLiveDetail;
}

function statusLabel(copy: OrderflowCopy, state: TradeTapeState): string {
  if (state.status.mode === "synthetic") return copy.synthetic;
  if (state.status.phase === "connecting") return copy.connecting;
  if (state.status.phase === "error") return copy.error;
  return copy.live;
}

export const TradeTape = memo(function TradeTape({
  state,
  pricePrecision,
  sizePrecision,
  labels,
  copy,
}: {
  state: TradeTapeState;
  pricePrecision: number;
  sizePrecision: number;
  labels: { price: string; size: string };
  copy: OrderflowCopy;
}) {
  const synthetic = state.status.mode === "synthetic";
  const detail = statusDetail(copy, state);
  const waiting = state.trades.length === 0;
  const volumeDetail = [
    `${copy.last} ${state.lastPrice == null ? "—" : formatPrice(state.lastPrice, pricePrecision)}`,
    `${copy.buy} ${formatOrderflowSize(state.buyVolume, sizePrecision)}`,
    `${copy.sell} ${formatOrderflowSize(state.sellVolume, sizePrecision)}`,
  ].join(" · ");

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={copy.tape}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1 text-[10px]">
        <span
          className={cn(
            "inline-flex max-w-[48%] items-center gap-1 truncate uppercase tracking-wide",
            synthetic ? "text-foreground" : state.status.phase === "streaming" ? "text-bull" : "text-muted-foreground",
          )}
          title={detail}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              synthetic ? "bg-warning" : state.status.phase === "streaming" ? "bg-bull" : "bg-muted-foreground",
            )}
          />
          {statusLabel(copy, state)}
        </span>
        <span className="truncate text-muted-foreground" title={volumeDetail}>
          {copy.sessionDelta}{" "}
          <span
            className={cn(
              "font-mono tabular-nums",
              state.cvd > 0 ? "text-bull" : state.cvd < 0 ? "text-bear" : "text-foreground",
            )}
          >
            {formatSignedCompact(state.cvd, sizePrecision)}
          </span>
        </span>
      </div>

      {synthetic && (
        <div className="shrink-0 border-b border-border bg-warning/10 px-2 py-1 text-[10px] leading-snug text-foreground">
          {copy.tapeSyntheticNotice}
        </div>
      )}

      <div className="grid shrink-0 grid-cols-[3.35rem_minmax(0,1fr)_3.3rem_2.7rem] gap-1 border-b border-border px-2 py-1 text-[10px] uppercase text-muted-foreground">
        <span>{copy.time}</span>
        <span>{labels.price}</span>
        <span className="text-end">{labels.size}</span>
        <span className="text-end">{copy.side}</span>
      </div>

      {waiting && state.status.phase === "connecting" ? (
        <div className="flex flex-1 flex-col gap-1 p-2" aria-busy="true" aria-label={copy.noTrades}>
          {Array.from({ length: 9 }).map((_, index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </div>
      ) : waiting ? (
        <div className="flex flex-1 items-center justify-center p-3 text-center text-xs text-muted-foreground" role="status">
          {copy.noTrades}
        </div>
      ) : (
        <div
          role="list"
          aria-label={copy.tape}
          aria-live="off"
          className="min-h-0 flex-1 overflow-y-auto [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar]:w-1.5"
        >
          {state.trades.map((trade) => (
            <div
              role="listitem"
              key={trade.id}
              className="grid grid-cols-[3.35rem_minmax(0,1fr)_3.3rem_2.7rem] items-center gap-1 px-2 py-[3px] font-mono text-xs tabular-nums"
            >
              <span className="text-[10px] text-muted-foreground">{formatTapeTime(trade.timestamp)}</span>
              <span className={cn("truncate", trade.side === "buy" ? "text-bull" : "text-bear")}>
                {formatPrice(trade.price, pricePrecision)}
              </span>
              <span className="text-end text-foreground/90">
                {formatOrderflowSize(trade.size, sizePrecision)}
              </span>
              <span
                className={cn(
                  "truncate text-end text-[10px] font-medium uppercase",
                  trade.side === "buy" ? "text-bull" : "text-bear",
                )}
                aria-label={trade.side === "buy" ? copy.buy : copy.sell}
                title={trade.side === "buy" ? copy.buy : copy.sell}
              >
                {trade.side === "buy" ? copy.buy : copy.sell}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
});
