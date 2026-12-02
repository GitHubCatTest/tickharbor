import type { LiquidationWindowSummary } from "../aggregation";
import { formatUsdCompact, formatUsdFull } from "../format";

interface LiquidationTotalsProps {
  summary: LiquidationWindowSummary;
  windowLabel: string;
}

function ShareBar({ longShare }: { longShare: number }) {
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div className="bg-bear" style={{ width: `${longShare}%` }} />
      <div className="bg-bull" style={{ width: `${100 - longShare}%` }} />
    </div>
  );
}

export function LiquidationTotals({ summary, windowLabel }: LiquidationTotalsProps) {
  const longShare = summary.totalNotional > 0 ? (summary.longNotional / summary.totalNotional) * 100 : 0;
  const shortShare = summary.totalNotional > 0 ? (summary.shortNotional / summary.totalNotional) * 100 : 0;

  const items = [
    {
      label: `Reported total · ${windowLabel}`,
      value: summary.totalNotional,
      detail: `${summary.count} orders across ${summary.symbolCount} symbols`,
      tone: "text-foreground",
    },
    {
      label: "Long liquidations",
      value: summary.longNotional,
      detail: `${summary.longCount} forced sell orders`,
      tone: "text-bear",
    },
    {
      label: "Short liquidations",
      value: summary.shortNotional,
      detail: `${summary.shortCount} forced buy orders`,
      tone: "text-bull",
    },
  ];

  return (
    <div className="grid gap-2 md:grid-cols-3" aria-label="Liquidation totals">
      {items.map((item) => (
        <div key={item.label} className="rounded-lg border border-border/70 bg-background/50 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {item.label}
            </p>
            <span className="font-mono text-[10px] text-muted-foreground/80">USD</span>
          </div>
          <p
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${item.tone}`}
            title={formatUsdFull(item.value)}
          >
            {formatUsdCompact(item.value)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
        </div>
      ))}

      <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2.5 md:col-span-3">
        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
          <span className="text-bear">Long {longShare.toFixed(1)}%</span>
          <span className="text-muted-foreground">
            Largest reported order: {summary.largestEvent ? `${summary.largestEvent.symbol} · ${formatUsdCompact(summary.largestNotional)}` : "—"}
          </span>
          <span className="text-bull">Short {shortShare.toFixed(1)}%</span>
        </div>
        <ShareBar longShare={longShare} />
      </div>
    </div>
  );
}
