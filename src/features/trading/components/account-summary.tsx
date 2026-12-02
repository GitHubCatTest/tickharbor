import { cn } from "@/lib/utils";
import type { PaperAccountSummary } from "@/features/trading/engine";
import {
  formatMoney,
  formatSignedMoney,
  formatSignedPct,
} from "./format";

function SummaryItem({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "profit" | "loss";
}) {
  return (
    <div className="min-w-0 rounded-md border border-border/70 bg-muted/25 px-2.5 py-2">
      <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-0.5 truncate font-mono text-sm font-semibold tabular-nums",
          tone === "profit" && "text-bull",
          tone === "loss" && "text-bear",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export function PaperAccountSummaryCard({
  summary,
  className,
}: {
  summary: PaperAccountSummary;
  className?: string;
}) {
  const pnlTone = summary.totalProfitLoss > 0 ? "profit" : summary.totalProfitLoss < 0 ? "loss" : "neutral";
  const unrealizedTone = summary.unrealizedPnl > 0 ? "profit" : summary.unrealizedPnl < 0 ? "loss" : "neutral";
  const realizedTone = summary.realizedPnl > 0 ? "profit" : summary.realizedPnl < 0 ? "loss" : "neutral";

  return (
    <section
      aria-label="Paper account summary"
      className={cn("border-b border-border px-3 py-2", className)}
    >
      <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        <SummaryItem label="Equity" value={formatMoney(summary.equity)} />
        <SummaryItem
          label="Total PnL"
          value={`${formatSignedMoney(summary.totalProfitLoss)} (${formatSignedPct(summary.totalReturnPct)})`}
          tone={pnlTone}
        />
        <SummaryItem label="Cash" value={formatMoney(summary.cashBalance)} />
        <SummaryItem label="Reserved" value={formatMoney(summary.reservedMargin)} />
        <SummaryItem
          label="Unrealized"
          value={formatSignedMoney(summary.unrealizedPnl)}
          tone={unrealizedTone}
        />
        <SummaryItem
          label="Realized"
          value={formatSignedMoney(summary.realizedPnl)}
          tone={realizedTone}
        />
        <SummaryItem label="Fees" value={formatMoney(summary.totalFees)} />
        <SummaryItem label="Exposure" value={formatMoney(summary.grossExposure)} />
      </dl>
    </section>
  );
}
