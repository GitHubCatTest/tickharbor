import "../liquidations.css";
import { useEffect, useId, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildLiquidationHeatBuckets, summarizeLiquidations } from "../aggregation";
import { useLiquidations, type LiquidationsMode } from "../useLiquidations";
import { LiquidationHeatmap } from "./LiquidationHeatmap";
import { LiquidationTable } from "./LiquidationTable";
import { LiquidationTape } from "./LiquidationTape";
import { LiquidationTotals } from "./LiquidationTotals";

const WINDOW_OPTIONS = [
  { ms: 5 * 60_000, label: "5m" },
  { ms: 15 * 60_000, label: "15m" },
  { ms: 60 * 60_000, label: "1h" },
] as const;

export interface LiquidationsPanelProps {
  className?: string;
  initialMode?: LiquidationsMode;
  enabled?: boolean;
  defaultWindowMs?: number;
}

function emptyCopy(mode: LiquidationsMode, status: string): string {
  if (mode === "demo") {
    return "Synthetic demo events are generated locally and should appear shortly. They are not exchange data.";
  }
  if (status === "connecting" || status === "reconnecting") {
    return "Waiting for the first public liquidation-order snapshot from Binance.";
  }
  return "Binance only pushes a liquidation-order snapshot when liquidations occur, and at most the largest one per symbol each second.";
}

export function LiquidationsPanel({
  className,
  initialMode = "live",
  enabled = true,
  defaultWindowMs = 15 * 60_000,
}: LiquidationsPanelProps) {
  const titleId = useId();
  const [mode, setMode] = useState<LiquidationsMode>(initialMode);
  const [windowMs, setWindowMs] = useState(defaultWindowMs);
  const [now, setNow] = useState(() => Date.now());
  const { snapshot, status, diagnostics, restart } = useLiquidations({
    mode,
    enabled,
    retentionMs: 60 * 60_000,
    throttleMs: 500,
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const windowLabel = WINDOW_OPTIONS.find((option) => option.ms === windowMs)?.label ?? `${Math.round(windowMs / 60_000)}m`;
  const events = snapshot.events;
  const summary = useMemo(() => summarizeLiquidations(events, windowMs, now), [events, now, windowMs]);
  const heatBuckets = useMemo(
    () => buildLiquidationHeatBuckets(events, windowMs, 24, now),
    [events, now, windowMs],
  );
  const emptyMessage = emptyCopy(mode, status);

  const badgeVariant =
    mode === "demo"
      ? "warning"
      : status === "live"
        ? "bull"
        : status === "connecting" || status === "reconnecting"
          ? "info"
          : status === "unsupported"
            ? "warning"
            : status === "error" || status === "closed"
              ? "bear"
              : "muted";
  const statusLabel =
    mode === "demo"
      ? "Synthetic demo"
      : status === "live"
        ? "Binance live"
        : status === "connecting"
          ? "Connecting"
          : status === "reconnecting"
            ? "Reconnecting"
            : status === "unsupported"
              ? "Unsupported"
              : status === "error"
                ? "Feed error"
                : status === "closed"
                  ? "Disconnected"
                  : "Idle";

  return (
    <section
      className={cn(
        "liquidations-module flex min-h-[560px] w-full flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground",
        className,
      )}
      aria-labelledby={titleId}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Market intelligence
          </p>
          <h2 id={titleId} className="text-base font-semibold tracking-tight">
            Liquidation monitor
          </h2>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Data source mode">
          <Button
            type="button"
            size="xs"
            variant={mode === "live" ? "secondary" : "ghost"}
            aria-pressed={mode === "live"}
            onClick={() => setMode("live")}
          >
            Live
          </Button>
          <Button
            type="button"
            size="xs"
            variant={mode === "demo" ? "secondary" : "ghost"}
            aria-pressed={mode === "demo"}
            onClick={() => setMode("demo")}
          >
            Demo
          </Button>
        </div>

        <Badge variant={badgeVariant}>{statusLabel}</Badge>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-xs text-muted-foreground">
          Rolling window: forced-order notional, not total market losses.
        </p>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Rolling aggregation window">
          {WINDOW_OPTIONS.map((option) => (
            <button
              key={option.ms}
              type="button"
              aria-pressed={windowMs === option.ms}
              onClick={() => setWindowMs(option.ms)}
              className={cn(
                "h-6 rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
                windowMs === option.ms && "bg-secondary text-secondary-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {mode === "live" && status === "unsupported" ? (
        <div role="alert" className="border-b border-border bg-warning/10 px-3 py-2 text-xs leading-5 text-warning-foreground dark:text-warning">
          Live streaming is unsupported because this browser does not expose the WebSocket API. Use the explicitly-labelled synthetic demo mode instead.
        </div>
      ) : null}
      {mode === "live" && status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-border bg-bear/10 px-3 py-2 text-xs leading-5 text-foreground">
          <span>{diagnostics.lastError ?? "The liquidation feed encountered an error."}</span>
          <Button type="button" size="xs" variant="outline" onClick={restart}>
            Retry live feed
          </Button>
        </div>
      ) : null}
      {mode === "live" && status === "reconnecting" ? (
        <div role="status" className="border-b border-border bg-info/10 px-3 py-2 text-xs leading-5 text-foreground">
          Connection interrupted{diagnostics.lastError ? `: ${diagnostics.lastError}` : ""}. Retrying automatically; shown events are not updated while disconnected.
        </div>
      ) : null}
      {mode === "demo" ? (
        <div role="status" className="border-b border-border bg-warning/10 px-3 py-2 text-xs leading-5 text-warning-foreground dark:text-warning">
          Synthetic demo mode. Events are generated locally for interface evaluation and are not live market data.
        </div>
      ) : null}

      <div className="border-b border-border px-3 py-3">
        <LiquidationTotals summary={summary} windowLabel={windowLabel} />
      </div>

      <div className="grid min-h-[330px] flex-1 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-h-0 min-w-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
          <LiquidationTable events={events} windowMs={windowMs} now={now} emptyMessage={emptyMessage} />
        </div>
        <aside className="flex min-h-0 flex-col">
          <LiquidationHeatmap buckets={heatBuckets} windowLabel={windowLabel} />
          <LiquidationTape events={events} now={now} emptyMessage={emptyMessage} />
        </aside>
      </div>

      <footer className="border-t border-border px-3 py-2 text-[11px] leading-4 text-muted-foreground">
        <p>
          Source in live mode: Binance USDⓈ-M Futures public forceOrder stream. Binance publishes at most the largest liquidation order per symbol in each 1000ms snapshot, so these are reported-order totals and a lower-bound sample—not complete market-wide liquidation volume. Notional is contract quote-currency notional, predominantly USDT, shown as approximate dollar-denominated size.
        </p>
        {diagnostics.unsupportedEvents > 0 ? (
          <p className="mt-1">
            Excluded {diagnostics.unsupportedEvents} COIN-M payload{diagnostics.unsupportedEvents === 1 ? "" : "s"} because this module sizes USDⓈ-M notional only.
          </p>
        ) : null}
        {diagnostics.malformedMessages > 0 ? (
          <p className="mt-1">Ignored {diagnostics.malformedMessages} malformed feed message{diagnostics.malformedMessages === 1 ? "" : "s"}.</p>
        ) : null}
      </footer>
    </section>
  );
}
