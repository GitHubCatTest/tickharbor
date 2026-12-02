import { Badge } from "@/components/ui/badge";
import { filterLiquidationsInWindow } from "../aggregation";
import {
  formatAdaptivePrice,
  formatClock,
  formatQuantity,
  formatUsdCompact,
  formatUsdFull,
} from "../format";
import type { LiquidationEvent } from "../types";

const MAX_TABLE_ROWS = 200;

interface LiquidationTableProps {
  events: readonly LiquidationEvent[];
  windowMs: number;
  now: number;
  emptyMessage: string;
}

export function LiquidationTable({ events, windowMs, now, emptyMessage }: LiquidationTableProps) {
  const visibleEvents = filterLiquidationsInWindow(events, windowMs, now);
  const rows = visibleEvents.slice(0, MAX_TABLE_ROWS);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Liquidation orders
        </h3>
        <span className="font-mono text-xs text-muted-foreground">
          {visibleEvents.length > rows.length ? `showing ${rows.length} of ${visibleEvents.length}` : `${visibleEvents.length} in window`}
        </span>
      </div>

      {visibleEvents.length === 0 ? (
        <div role="status" className="flex flex-1 items-center justify-center p-6 text-center">
          <div>
            <p className="text-sm font-medium text-foreground">No reported liquidations in this window</p>
            <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{emptyMessage}</p>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <caption className="sr-only">
              Recent forced liquidation orders in the selected rolling window
            </caption>
            <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur-sm">
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">Time</th>
                <th scope="col" className="px-3 py-2 font-medium">Symbol</th>
                <th scope="col" className="px-3 py-2 font-medium">Liquidated side</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Avg price</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Filled qty</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Notional</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((event) => {
                const timestamp = event.tradeTime || event.eventTime;
                const long = event.positionSide === "LONG";
                return (
                  <tr key={event.id} className="border-b border-border/50 last:border-0 hover:bg-muted/35">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs tabular-nums text-muted-foreground">
                      <time dateTime={new Date(timestamp).toISOString()}>{formatClock(timestamp)}</time>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{event.symbol}</span>
                        {event.synthetic ? (
                          <span className="rounded border border-warning/40 px-1 text-[9px] font-medium uppercase text-warning">
                            sim
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={long ? "bear" : "bull"}>{long ? "Long" : "Short"}</Badge>
                        <span className="font-mono text-[10px] uppercase text-muted-foreground">
                          {event.orderSide.toLowerCase()} order
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                      {formatAdaptivePrice(event.averagePrice)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                      {formatQuantity(event.filledQuantity)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono text-xs font-semibold tabular-nums ${long ? "text-bear" : "text-bull"}`}
                      title={formatUsdFull(event.notional)}
                    >
                      {formatUsdCompact(event.notional)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
