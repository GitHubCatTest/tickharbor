import { useMemo, useState } from "react";
import { useKlinechartsUI } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { datafeed } from "@/features/chart/datafeed";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  buildDepthCurves,
  buildLadder,
  DepthChart,
  DepthLadder,
  ImbalanceMeter,
  orderflowCopyFor,
  TradeTape,
  useOrderBookDepth,
  useTradeTape,
  type OrderflowCopy,
  type TradeTapeState,
} from "@/features/orderflow";

type OrderflowView = "ladder" | "depth" | "tape";

function tapeDetail(copy: OrderflowCopy, tape: TradeTapeState): string {
  if (tape.status.mode === "synthetic") {
    if (tape.status.reason === "simulated-source") return copy.tapeSimulatedSource;
    if (tape.status.reason === "no-live-adapter") return copy.tapeNoAdapter;
    return copy.tapeLiveUnavailable;
  }
  return copy.tapeLiveDetail;
}

function TapeStatusBadge({ tape, copy }: { tape: TradeTapeState; copy: OrderflowCopy }) {
  if (!tape.status.mode) return null;
  const synthetic = tape.status.mode === "synthetic";
  const label = synthetic
    ? copy.synthetic
    : tape.status.phase === "streaming"
      ? copy.live
      : tape.status.phase === "error"
        ? copy.error
        : copy.connecting;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        synthetic
          ? "border-warning/40 bg-warning/10 text-foreground"
          : tape.status.phase === "streaming"
            ? "border-bull/30 bg-bull/10 text-bull"
            : "border-border bg-muted/40 text-muted-foreground",
      )}
      title={tapeDetail(copy, tape)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1 rounded-full",
          synthetic ? "bg-warning" : tape.status.phase === "streaming" ? "bg-bull" : "bg-muted-foreground",
        )}
      />
      {label}
    </span>
  );
}

export function OrderBookPanel() {
  const { t, i18n } = useChartT();
  const copy = orderflowCopyFor(i18n.resolvedLanguage ?? i18n.language);
  const { state } = useKlinechartsUI();
  const symbol = state.symbol;
  const ticker = symbol?.ticker ?? "";
  const pricePrec = symbol?.pricePrecision ?? 2;
  const sizePrec = Math.min(symbol?.volumePrecision ?? 3, 4);

  const supported = symbol ? datafeed.supportsDepth(symbol) : false;
  const { depth, status: depthStatus, retry } = useOrderBookDepth(symbol, supported);

  const ladder = useMemo(() => (depth ? buildLadder(depth, 50) : null), [depth]);
  const curves = useMemo(() => (depth ? buildDepthCurves(depth, 50) : null), [depth]);
  const tape = useTradeTape(symbol, supported, ladder?.mid ?? null);
  const [view, setView] = useState<OrderflowView>("ladder");

  const ladderLabels = useMemo(
    () => ({
      price: t("ob.price"),
      size: t("ob.size"),
      total: t("ob.total"),
      spread: t("ob.spread"),
    }),
    [t],
  );
  const tapeLabels = useMemo(
    () => ({ price: t("ob.price"), size: t("ob.size") }),
    [t],
  );

  const emptyBook = ladder != null && ladder.bids.length === 0 && ladder.asks.length === 0;

  return (
    <aside className="flex h-full w-full flex-col bg-card">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <span className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("dock.orderbook")}
        </span>
        <div className="flex min-w-0 items-center gap-1.5">
          {supported && <TapeStatusBadge tape={tape} copy={copy} />}
          <span className="truncate font-mono text-xs text-muted-foreground">{ticker}</span>
        </div>
      </div>

      {!supported ? (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground">
          {t("ob.unsupported")}
        </div>
      ) : depthStatus === "loading" ? (
        <div className="flex flex-1 flex-col gap-1 p-2" aria-busy="true" aria-label={copy.waitingForBook}>
          <span className="sr-only">{copy.waitingForBook}</span>
          {Array.from({ length: 16 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      ) : depthStatus === "timeout" || depthStatus === "error" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center" role="alert">
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.bookTimeout}</p>
          <Button type="button" size="sm" variant="secondary" onClick={retry}>
            {t("common.retry")}
          </Button>
        </div>
      ) : !ladder || !curves || emptyBook ? (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground" role="status">
          {copy.emptyBook}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <ImbalanceMeter imbalance={ladder.imbalance} copy={copy} />

          <Tabs
            value={view}
            onValueChange={(value) => setView(value as OrderflowView)}
            className="min-h-0 flex-1 gap-0"
          >
            <div className="shrink-0 border-b border-border px-2 pt-1">
              <TabsList
                aria-label={copy.orderflowViews}
                className="grid h-7 w-full grid-cols-3 gap-0 rounded-none bg-transparent p-0"
              >
                <TabsTrigger
                  value="ladder"
                  className="h-7 rounded-none border-b border-transparent px-1 text-[10px] font-semibold uppercase tracking-wide data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {copy.ladder}
                </TabsTrigger>
                <TabsTrigger
                  value="depth"
                  className="h-7 rounded-none border-b border-transparent px-1 text-[10px] font-semibold uppercase tracking-wide data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {copy.depth}
                </TabsTrigger>
                <TabsTrigger
                  value="tape"
                  className="h-7 rounded-none border-b border-transparent px-1 text-[10px] font-semibold uppercase tracking-wide data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {copy.tape}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="ladder" className="mt-0 min-h-0 flex-1 overflow-hidden">
              <DepthLadder
                model={ladder}
                pricePrecision={pricePrec}
                sizePrecision={sizePrec}
                labels={ladderLabels}
                copy={copy}
              />
            </TabsContent>
            <TabsContent value="depth" className="mt-0 min-h-0 flex-1 overflow-hidden">
              <DepthChart model={curves} pricePrecision={pricePrec} copy={copy} />
            </TabsContent>
            <TabsContent value="tape" className="mt-0 min-h-0 flex-1 overflow-hidden">
              <TradeTape
                state={tape}
                pricePrecision={pricePrec}
                sizePrecision={sizePrec}
                labels={tapeLabels}
                copy={copy}
              />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </aside>
  );
}
