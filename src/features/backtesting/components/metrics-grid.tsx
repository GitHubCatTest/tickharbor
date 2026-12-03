import { cn } from "@/lib/utils";
import type { BacktestMetrics } from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  formatDurationMs,
  formatMoney,
  formatNumber,
  formatPct,
  formatSignedMoney,
  formatSignedPct,
} from "./format";

function toneFor(value: number): "profit" | "loss" | "neutral" {
  if (value > 0) return "profit";
  if (value < 0) return "loss";
  return "neutral";
}

function ratioTone(value: number | null, goodAbove: number): "profit" | "loss" | "neutral" {
  if (value == null || !Number.isFinite(value)) return "neutral";
  if (value > goodAbove) return "profit";
  if (value < 0) return "loss";
  return "neutral";
}

function MetricCard({
  label,
  value,
  detail,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "profit" | "loss" | "neutral";
}) {
  return (
    <div className="min-w-0 rounded-md border border-border/70 bg-muted/25 px-2 py-1.5">
      <dt className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-0.5 truncate font-mono text-[13px] font-semibold tabular-nums",
          tone === "profit" && "text-bull",
          tone === "loss" && "text-bear",
        )}
      >
        {value}
      </dd>
      {detail && <dd className="truncate text-[10px] text-muted-foreground">{detail}</dd>}
    </div>
  );
}

interface CardSpec {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly tone?: "profit" | "loss" | "neutral";
}

function MetricsSection({
  title,
  cards,
}: {
  title: string;
  cards: readonly CardSpec[];
}) {
  return (
    <section aria-label={title} className="space-y-1">
      <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
        {title}
      </h4>
      <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {cards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={card.value}
            detail={card.detail}
            tone={card.tone}
          />
        ))}
      </dl>
    </section>
  );
}

/** Dense TradingView-style metric overview grouped into performance, risk, and trade statistics. */
export function BacktestMetricsGrid({
  metrics,
  className,
}: {
  metrics: BacktestMetrics;
  className?: string;
}) {
  const { t } = useChartT();
  const hasTrades = metrics.totalTrades > 0;

  const performance: CardSpec[] = [
    {
      key: "net-profit",
      label: t("bt.m.netProfit"),
      value: formatSignedMoney(metrics.netProfit),
      detail: formatSignedPct(metrics.totalReturnPct),
      tone: toneFor(metrics.netProfit),
    },
    {
      key: "final-equity",
      label: t("bt.m.finalEquity"),
      value: formatMoney(metrics.finalEquity),
      detail: t("bt.m.startedWith", { value: formatMoney(metrics.initialCash) }),
    },
    {
      key: "buy-hold",
      label: t("bt.m.buyHold"),
      value: formatSignedPct(metrics.buyHoldReturnPct),
      detail: t("bt.m.netVsBnh", {
        value: formatSignedPct(metrics.totalReturnPct - metrics.buyHoldReturnPct),
      }),
      tone: toneFor(metrics.totalReturnPct - metrics.buyHoldReturnPct),
    },
    {
      key: "cagr",
      label: t("bt.m.cagr"),
      value: metrics.cagrPct == null ? "—" : formatSignedPct(metrics.cagrPct),
      detail: t("bt.m.feesDetail", { value: formatMoney(metrics.totalFees) }),
      tone: metrics.cagrPct == null ? "neutral" : toneFor(metrics.cagrPct),
    },
  ];

  const risk: CardSpec[] = [
    {
      key: "max-drawdown",
      label: t("bt.m.maxDrawdown"),
      value: formatMoney(metrics.maxDrawdown),
      detail: formatPct(metrics.maxDrawdownPct),
      tone: metrics.maxDrawdown > 0 ? "loss" : "neutral",
    },
    {
      key: "longest-dd",
      label: t("bt.m.longestDd"),
      value: formatDurationMs(metrics.longestDrawdownMs),
      detail: t("bt.m.barsDetail", { count: metrics.longestDrawdownBars }),
      tone: metrics.longestDrawdownBars > 0 ? "loss" : "neutral",
    },
    {
      key: "sharpe",
      label: t("bt.m.sharpe"),
      value: formatNumber(metrics.sharpeRatio),
      detail: t("bt.m.annualized"),
      tone: ratioTone(metrics.sharpeRatio, 1),
    },
    {
      key: "sortino",
      label: t("bt.m.sortino"),
      value: formatNumber(metrics.sortinoRatio),
      detail: t("bt.m.annualized"),
      tone: ratioTone(metrics.sortinoRatio, 1),
    },
    {
      key: "calmar",
      label: t("bt.m.calmar"),
      value: formatNumber(metrics.calmarRatio),
      detail: t("bt.m.cagrOverDd"),
      tone: ratioTone(metrics.calmarRatio, 1),
    },
  ];

  const trades: CardSpec[] = [
    {
      key: "trades",
      label: t("bt.m.trades"),
      value: String(metrics.totalTrades),
      detail: t("bt.m.longShortCount", {
        long: metrics.longTrades,
        short: metrics.shortTrades,
      }),
    },
    {
      key: "win-rate",
      label: t("bt.m.winRate"),
      value: formatPct(metrics.winRate),
      detail: t("bt.m.winLoss", { wins: metrics.winningTrades, losses: metrics.losingTrades }),
      tone: metrics.winRate >= 50 && hasTrades ? "profit" : hasTrades ? "loss" : "neutral",
    },
    {
      key: "profit-factor",
      label: t("bt.m.profitFactor"),
      value: formatNumber(metrics.profitFactor),
      detail: t("bt.m.expectancyDetail", { value: formatSignedMoney(metrics.expectancy) }),
      tone: metrics.profitFactor > 1 ? "profit" : hasTrades ? "loss" : "neutral",
    },
    {
      key: "avg-trade",
      label: t("bt.m.avgTrade"),
      value: formatSignedMoney(metrics.expectancy),
      detail: formatSignedPct(metrics.averageTradeReturnPct),
      tone: hasTrades ? toneFor(metrics.expectancy) : "neutral",
    },
    {
      key: "avg-win-loss",
      label: t("bt.m.avgWinLoss"),
      value: `${formatMoney(metrics.averageWin)} / ${formatMoney(metrics.averageLoss)}`,
      detail: t("bt.m.largestDetail", {
        win: formatSignedMoney(metrics.largestWin),
        loss: formatSignedMoney(metrics.largestLoss),
      }),
    },
    {
      key: "avg-bars",
      label: t("bt.m.avgBarsHeld"),
      value: formatNumber(metrics.averageBarsHeld, 1),
      detail: t("bt.m.consecDetail", {
        wins: metrics.maxConsecutiveWins,
        losses: metrics.maxConsecutiveLosses,
      }),
    },
    {
      key: "exposure",
      label: t("bt.m.exposure"),
      value: formatPct(metrics.exposure * 100),
      detail: t("bt.m.timeInMarketDetail", { value: formatPct(metrics.timeInMarketPct) }),
    },
    {
      key: "realized",
      label: t("bt.m.realizedPnl"),
      value: formatSignedMoney(metrics.realizedPnl),
      detail: t("bt.m.feesDetail", { value: formatMoney(metrics.totalFees) }),
      tone: hasTrades ? toneFor(metrics.realizedPnl) : "neutral",
    },
  ];

  return (
    <div className={cn("space-y-2.5", className)} aria-label={t("bt.metricsPanel")}>
      <MetricsSection title={t("bt.section.performance")} cards={performance} />
      <MetricsSection title={t("bt.section.risk")} cards={risk} />
      <MetricsSection title={t("bt.section.trades")} cards={trades} />
    </div>
  );
}
