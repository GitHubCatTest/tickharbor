import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOrderLines, useKlinechartsUI, type OrderLineOptions } from "@/core/headless";
import { useLivePrice } from "@/features/chart/hooks/use-live-price";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  ChartJournalTradeDialog,
  type ChartJournalTradeDraft,
} from "@/features/chart/components/ChartJournalTradeDialog";
import { cn, formatPrice } from "@/lib/utils";
import {
  buildPaperBracketOrderPlan,
  executionOrderLineKind,
  executionOrderLinePrice,
  executionOrderModifyPatchAtPrice,
  submitPaperBracketOrderPlan,
} from "@/features/trading/execution";
import { usePaperTradingAccount } from "@/features/trading/hooks/use-paper-trading-account";
import {
  ChevronUp,
  ChevronDown,
  X,
  Target,
  ShieldAlert,
  BookPlus,
} from "lucide-react";

interface TradeInputs {
  lots: string;
  sl: string;
  tp: string;
}

function calcRR(
  entry: number | null,
  sl: string,
  tp: string,
): { rr: number | null; slPips: number | null; tpPips: number | null } {
  if (!entry) return { rr: null, slPips: null, tpPips: null };
  const slVal = parseFloat(sl);
  const tpVal = parseFloat(tp);
  const slPips = Number.isFinite(slVal) ? Math.abs(entry - slVal) : null;
  const tpPips = Number.isFinite(tpVal) ? Math.abs(tpVal - entry) : null;
  const rr =
    slPips && tpPips && slPips > 0 ? tpPips / slPips : null;
  return { rr, slPips, tpPips };
}

function parseOptionalPrice(value: string): number | undefined {
  return value.trim() === "" ? undefined : Number(value);
}

function formatQuantity(quantity: number): string {
  return quantity.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function createChartOcoGroupId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `chart-oco-${random}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Floating Trade Panel (top-right of the chart, when Trade Mode is active).
 * Shows Sell/Buy with collapsible Lot, SL, TP inputs and auto-calculated R/R.
 */
export function ChartBuySell() {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { last } = useLivePrice();
  const { createOrderLine, updateOrderLine, removeOrderLine } = useOrderLines();
  const { adapter, state: paperState } = usePaperTradingAccount();
  const [expanded, setExpanded] = useState(false);
  const [inputs, setInputs] = useState<TradeInputs>({ lots: "0.01", sl: "", tp: "" });
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalDraft, setJournalDraft] = useState<ChartJournalTradeDraft | null>(null);
  const [lastSide, setLastSide] = useState<"buy" | "sell">("buy");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const renderedLinesRef = useRef<Map<string, string>>(new Map());

  const symbol = state.symbol?.ticker?.trim().toUpperCase() ?? "";
  const isReplaying = state.replay.isReplaying;
  // Order placement is blocked during replay for the same reason the market
  // data feed is paused below: `last` is a historical price, so a "market"
  // fill would book a wrong-time trade into the persistent paper account.
  const canTrade =
    adapter.capabilities.marketOrders && symbol.length > 0 && !isReplaying;

  // Replay sessions must not feed the paper engine. During replay the chart's
  // data list is a truncated HISTORICAL prefix, so `last` is a past price —
  // pushing it into the shared, persistent paper account as wall-clock market
  // data would fill resting orders at wrong-time prices (and stepping backward
  // would time-travel the mark). Deterministic replay trading is deliberately
  // unsupported: it needs a separate, non-persistent account whose timeline
  // can rewind with the replay — see docs/REPLAY.md.

  useEffect(() => {
    if (isReplaying) return;
    if (!symbol || last == null || !Number.isFinite(last) || last <= 0) return;
    void adapter
      .processMarketPrice(symbol, last, { source: "chart-buy-sell" })
      .catch((error) => setFeedback(errorMessage(error, t("trade.paperOrderFailed"))));
  }, [adapter, last, symbol, t, isReplaying]);

  const openSymbolOrders = useMemo(
    () =>
      paperState.orders.filter(
        (order) => order.status === "open" && order.symbol === symbol,
      ),
    [paperState.orders, symbol],
  );
  const symbolPositions = useMemo(
    () => paperState.positions.filter((position) => position.symbol === symbol),
    [paperState.positions, symbol],
  );

  useEffect(() => {
    const desired = new Map<string, { options: OrderLineOptions; signature: string }>();

    for (const position of symbolPositions) {
      const id = `paper-position-${position.symbol}`;
      const sideLabel = position.side === "long" ? t("trade.buy") : t("trade.sell");
      const text = t("trade.paperPositionLine", {
        side: sideLabel,
        quantity: formatQuantity(position.quantity),
        price: formatPrice(position.averageEntryPrice),
      });
      const options: OrderLineOptions = {
        id,
        price: position.averageEntryPrice,
        draggable: false,
        color: position.side === "long" ? "#26a69a" : "#ef5350",
        text,
        line: { width: 2, style: "solid" },
      };
      desired.set(id, {
        options,
        signature: JSON.stringify({
          price: options.price,
          color: options.color,
          text,
          draggable: false,
        }),
      });
    }

    for (const order of openSymbolOrders) {
      const price = executionOrderLinePrice(order);
      if (price == null) continue;
      const id = `paper-order-${order.id}`;
      const kind = executionOrderLineKind(order);
      const label =
        order.type === "trailing-stop-market"
          ? t("trade.trailingShort")
          : kind === "sl"
            ? "SL"
            : kind === "tp"
              ? "TP"
              : order.side.toUpperCase();
      const text = t("trade.paperOrderLine", {
        label,
        side: order.side.toUpperCase(),
        quantity: formatQuantity(order.quantity),
        price: formatPrice(price),
      });
      const patchAt = (nextPrice: number) => executionOrderModifyPatchAtPrice(order, nextPrice);
      const draggable =
        adapter.capabilities.modifyOrder && patchAt(price) != null;
      const options: OrderLineOptions = {
        id,
        price,
        draggable,
        color:
          kind === "sl"
            ? "#ef5350"
            : kind === "tp"
              ? "#26a69a"
              : order.side === "buy"
                ? "#26a69a"
                : "#ef5350",
        text,
        line: {
          width: kind === "order" ? 2 : 1,
          style: order.triggeredAt != null || kind === "order" ? "solid" : "dashed",
        },
        onPriceChange: draggable
          ? (nextPrice) => {
              const patch = executionOrderModifyPatchAtPrice(order, nextPrice);
              if (!patch) return;
              void adapter
                .modifyOrder(order.id, patch, {
                  markPrice: last ?? undefined,
                  source: "chart-order-line",
                })
                .catch((error) =>
                  setFeedback(errorMessage(error, t("trade.paperOrderFailed"))),
                );
            }
          : undefined,
      };
      desired.set(id, {
        options,
        signature: JSON.stringify({
          price,
          color: options.color,
          text,
          draggable,
          style: options.line?.style,
          width: options.line?.width,
        }),
      });
    }

    const rendered = renderedLinesRef.current;
    for (const [id] of rendered) {
      if (!desired.has(id)) {
        removeOrderLine(id);
        rendered.delete(id);
      }
    }
    for (const [id, line] of desired) {
      if (rendered.has(id)) {
        if (rendered.get(id) !== line.signature) {
          updateOrderLine(id, line.options);
          rendered.set(id, line.signature);
        } else if (line.options.onPriceChange) {
          updateOrderLine(id, { onPriceChange: line.options.onPriceChange });
        }
      } else {
        const created = createOrderLine(line.options);
        if (created) rendered.set(id, line.signature);
      }
    }
  }, [
    adapter,
    createOrderLine,
    last,
    openSymbolOrders,
    removeOrderLine,
    symbolPositions,
    t,
    updateOrderLine,
  ]);

  const setField = (field: keyof TradeInputs, value: string) =>
    setInputs((prev) => ({ ...prev, [field]: value }));

  const place = async (direction: "long" | "short") => {
    if (last == null || !symbol || submitting) return;
    setLastSide(direction === "long" ? "buy" : "sell");
    setFeedback(null);

    const ticket = {
      symbol,
      direction,
      quantity: Number(inputs.lots),
      entryPrice: last,
      entryType: "market" as const,
      stopLoss: parseOptionalPrice(inputs.sl),
      takeProfit: parseOptionalPrice(inputs.tp),
      ocoGroupId: createChartOcoGroupId(),
    };
    const { plan, issues } = buildPaperBracketOrderPlan(ticket);
    if (!plan) {
      setFeedback(issues[0]?.message ?? t("trade.paperOrderInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitPaperBracketOrderPlan(adapter, plan, {
        markPrice: last,
        source: "chart-buy-sell",
      });
      if (!result.complete) {
        setFeedback(result.entry.rejectionReason ?? t("trade.paperOrderRejected"));
      } else {
        setFeedback(
          result.childOrders.length > 0
            ? t("trade.paperBracketSubmitted")
            : t("trade.paperOrderSubmitted"),
        );
      }
    } catch (error) {
      setFeedback(errorMessage(error, t("trade.paperOrderFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const cancelOpenOrders = useCallback(async () => {
    if (!adapter.capabilities.cancelOrder || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      for (const order of openSymbolOrders) {
        try {
          await adapter.cancelOrder(order.id, { source: "chart-buy-sell" });
        } catch (error) {
          const current = adapter.listOrders().find((candidate) => candidate.id === order.id);
          if (current?.status === "open") throw error;
        }
      }
      setFeedback(t("trade.paperOrdersCancelled"));
    } catch (error) {
      setFeedback(errorMessage(error, t("trade.paperOrderFailed")));
    } finally {
      setSubmitting(false);
    }
  }, [adapter, openSymbolOrders, submitting, t]);

  const openJournal = () => {
    if (last == null || !state.symbol?.ticker) return;
    const slVal = parseFloat(inputs.sl);
    const tpVal = parseFloat(inputs.tp);
    const lots = parseFloat(inputs.lots);

    setJournalDraft({
      symbol: state.symbol.ticker,
      type: lastSide,
      volume: Number.isFinite(lots) && lots > 0 ? lots : 0.01,
      entryPrice: last,
      stopLoss: Number.isFinite(slVal) ? slVal : undefined,
      takeProfit: Number.isFinite(tpVal) ? tpVal : undefined,
    });
    setJournalOpen(true);
  };

  const price = formatPrice(last);
  const { rr, slPips, tpPips } = calcRR(last, inputs.sl, inputs.tp);
  const ticketIssues = useMemo(() => {
    if (last == null || !symbol) return [];
    return buildPaperBracketOrderPlan({
      symbol,
      direction: lastSide === "buy" ? "long" : "short",
      quantity: Number(inputs.lots),
      entryPrice: last,
      entryType: "market",
      stopLoss: parseOptionalPrice(inputs.sl),
      takeProfit: parseOptionalPrice(inputs.tp),
    }).issues;
  }, [inputs.lots, inputs.sl, inputs.tp, last, lastSide, symbol]);

  return (
    <>
      <div className="pointer-events-auto absolute right-2 top-2 z-20 flex flex-col items-end gap-1">
        <div className="flex items-stretch gap-px shadow-lg">
          <button
            type="button"
            onClick={() => void place("short")}
            disabled={submitting || last == null || !canTrade}
            className={cn(
              "rounded-l-md flex cursor-pointer flex-col items-start px-3 py-1.5 text-start transition-all",
              "bg-background border border-bear/50 hover:bg-bear/15 hover:border-bear",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            <span className="text-[10px] uppercase text-bear font-bold tracking-wider">
              {t("trade.sell")}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-bear">
              {price}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? t("trade.collapse") : t("trade.expand")}
            aria-expanded={expanded}
            className={cn(
              "flex min-w-6 items-center justify-center px-1 border-y border-border bg-background cursor-pointer transition-colors hover:bg-accent",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
            title={expanded ? t("trade.collapse") : t("trade.expand")}
          >
            {expanded ? (
              <ChevronUp className="size-3 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-3 text-muted-foreground" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void place("long")}
            disabled={submitting || last == null || !canTrade}
            className={cn(
              "rounded-r-md flex cursor-pointer flex-col items-end px-3 py-1.5 text-end transition-all",
              "bg-background border border-bull/50 hover:bg-bull/15 hover:border-bull",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            <span className="text-[10px] uppercase text-bull font-bold tracking-wider">
              {t("trade.buy")}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-bull">
              {price}
            </span>
          </button>
        </div>

        {expanded && (
          <div className="flex w-64 flex-col gap-2 rounded-md border border-border bg-card p-3 shadow-xl text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-1.5">
              <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                {t("trade.quickMarketTitle")}
              </span>
              <span className="rounded-full border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-primary">
                {t("paper.localSimulation")}
              </span>
            </div>
            <p className="-mt-1 text-[10px] leading-snug text-muted-foreground">
              {t("trade.quickMarketDescription")}
            </p>
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium">{t("trade.lotSize")}</span>
              <input
                type="number"
                value={inputs.lots}
                min={0.01}
                step={0.01}
                onChange={(e) => setField("lots", e.target.value)}
                className="w-24 rounded border border-border bg-background px-2 py-1 text-right font-mono tabular-nums focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-bear font-medium">
                <ShieldAlert className="size-3" />
                SL
              </span>
              <input
                type="number"
                value={inputs.sl}
                step="any"
                placeholder={t("trade.slPrice")}
                onChange={(e) => setField("sl", e.target.value)}
                className="w-24 rounded border border-bear/40 bg-background px-2 py-1 text-right font-mono tabular-nums text-bear placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-bear"
              />
            </label>

            <label className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-bull font-medium">
                <Target className="size-3" />
                TP
              </span>
              <input
                type="number"
                value={inputs.tp}
                step="any"
                placeholder={t("trade.tpPrice")}
                onChange={(e) => setField("tp", e.target.value)}
                className="w-24 rounded border border-bull/40 bg-background px-2 py-1 text-right font-mono tabular-nums text-bull placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-bull"
              />
            </label>

            {(slPips != null || tpPips != null || rr != null) && (
              <div className="mt-1 flex items-center justify-between rounded-sm bg-muted/50 px-2 py-1.5">
                {slPips != null && (
                  <span className="text-bear">
                    {t("trade.risk")}: <b>{formatPrice(slPips)}</b>
                  </span>
                )}
                {rr != null && (
                  <span
                    className={cn(
                      "font-semibold",
                      rr >= 2 ? "text-bull" : rr >= 1 ? "text-foreground" : "text-bear",
                    )}
                  >
                    {t("trade.rrRatio")} {rr.toFixed(2)}
                  </span>
                )}
                {tpPips != null && (
                  <span className="text-bull">
                    {t("trade.reward")}: <b>{formatPrice(tpPips)}</b>
                  </span>
                )}
              </div>
            )}

            {ticketIssues.length > 0 && (
              <p className="rounded-sm border border-bear/30 bg-bear/10 px-2 py-1 text-[11px] text-bear">
                {ticketIssues[0].message}
              </p>
            )}

            {feedback && (
              <p className="rounded-sm border border-border bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground">
                {feedback}
              </p>
            )}

            {last != null && (
              <button
                type="button"
                onClick={openJournal}
                className="flex items-center justify-center gap-1 rounded border border-primary/40 bg-primary/5 px-2 py-1.5 font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BookPlus className="size-3.5" />
                {t("trade.saveToJournal")}
              </button>
            )}

            {openSymbolOrders.length > 0 && adapter.capabilities.cancelOrder && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void cancelOpenOrders()}
                className="mt-1 flex items-center justify-center gap-1 rounded border border-border px-2 py-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
              >
                <X className="size-3" />
                {t("trade.cancelPaperOrders", { count: openSymbolOrders.length })}
              </button>
            )}
          </div>
        )}
      </div>

      <ChartJournalTradeDialog
        open={journalOpen}
        onOpenChange={setJournalOpen}
        draft={journalDraft}
      />
    </>
  );
}
