import { useId } from "react";
import { formatClock, formatRelativeTime, formatUsdCompact, formatUsdFull } from "../format";
import type { LiquidationEvent } from "../types";

interface LiquidationTapeProps {
  events: readonly LiquidationEvent[];
  now: number;
  emptyMessage: string;
}

export function LiquidationTape({ events, now, emptyMessage }: LiquidationTapeProps) {
  const headingId = useId();
  const latest = events.slice(0, 8);
  const maxNotional = Math.max(0, ...latest.map((event) => event.notional));

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-labelledby={headingId}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <h3 id={headingId} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Latest tape
        </h3>
        <span className="text-[10px] text-muted-foreground">newest first</span>
      </div>

      {latest.length === 0 ? (
        <div role="status" className="p-3 text-xs leading-5 text-muted-foreground">
          {emptyMessage}
        </div>
      ) : (
        <ol className="min-h-0 flex-1 overflow-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30">
          {latest.map((event) => {
            const long = event.positionSide === "LONG";
            const width = maxNotional > 0 ? Math.max(6, (event.notional / maxNotional) * 100) : 0;
            const timestamp = event.tradeTime || event.eventTime;
            return (
              <li key={event.id} className="liquidation-tape-item relative border-b border-border/50 px-3 py-2 last:border-0">
                <div
                  className={`absolute inset-y-1 left-1 rounded-sm ${long ? "bg-bear/10" : "bg-bull/10"}`}
                  style={{ width: `${width}%` }}
                  aria-hidden="true"
                />
                <div className="relative flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-foreground">{event.symbol}</span>
                      <span className={`text-[10px] font-medium uppercase ${long ? "text-bear" : "text-bull"}`}>
                        {long ? "long" : "short"}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                      {formatClock(timestamp)} · {formatRelativeTime(timestamp, now)}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${long ? "text-bear" : "text-bull"}`}
                    title={formatUsdFull(event.notional)}
                  >
                    {formatUsdCompact(event.notional)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
