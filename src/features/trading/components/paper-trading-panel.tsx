import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  createPositionView,
  PaperTradingEngine,
  type PaperTradingConfig,
} from "@/features/trading/engine";
import {
  createPaperTradingAdapter,
  type ExecutionOrderModifyPatch,
  type TradingAdapter,
} from "@/features/trading/execution";
import { usePaperTradingState } from "@/features/trading/hooks/use-paper-trading-engine";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";
import { usePaperTradingAccount } from "@/features/trading/hooks/use-paper-trading-account";
import { PaperAccountSummaryCard } from "./account-summary";
import { PaperOrdersTable } from "./orders-table";
import { PaperOrderTicket } from "./order-ticket";
import { PaperPositionsTable } from "./positions-table";
import { PaperTradesTable } from "./trades-table";

export interface PaperTradingPanelProps {
  /** Supply a preconfigured engine to share account state across panels. */
  engine?: PaperTradingEngine;
  /** Supply the matching execution adapter when one already exists. */
  adapter?: TradingAdapter;
  symbol?: string;
  /**
   * Optional chart symbol object carrying the venue `source`/metadata. Passed
   * through to the order ticket so venue constraint hints resolve against the
   * correct exchange instead of a bare-ticker guess.
   */
  symbolInfo?: PartialSymbolInfo | null;
  /** Last traded/mid price in the same quote currency as the paper account. */
  currentPrice?: number;
  className?: string;
  initialCash?: PaperTradingConfig["initialCash"];
  persistenceKey?: string;
  persist?: boolean;
  onReset?: () => void;
}

/**
 * Dockable, self-contained local paper account panel. All mutations are routed
 * through the execution adapter; the engine is used only for shared-state
 * subscription and display configuration. There is no credential or live-order
 * routing path in this workflow.
 */
export function PaperTradingPanel(props: PaperTradingPanelProps) {
  if (props.engine) {
    return <PaperTradingPanelContent {...props} engine={props.engine} />;
  }
  return <OwnedPaperTradingPanel {...props} />;
}

function OwnedPaperTradingPanel(props: PaperTradingPanelProps) {
  const { engine, adapter } = usePaperTradingAccount({
    initialCash: props.initialCash ?? 100_000,
    persistenceKey: props.persistenceKey,
    persist: props.persist,
  });
  return <PaperTradingPanelContent {...props} engine={engine} adapter={adapter} />;
}

const fallbackPanelAdapters = new WeakMap<PaperTradingEngine, TradingAdapter>();

function getFallbackPanelAdapter(engine: PaperTradingEngine): TradingAdapter {
  const existing = fallbackPanelAdapters.get(engine);
  if (existing) return existing;
  const adapter = createPaperTradingAdapter(engine);
  fallbackPanelAdapters.set(engine, adapter);
  return adapter;
}

function usePanelAdapter(
  engine: PaperTradingEngine,
  providedAdapter?: TradingAdapter,
): TradingAdapter {
  return useMemo(
    () => providedAdapter ?? getFallbackPanelAdapter(engine),
    [engine, providedAdapter],
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function PaperTradingPanelContent({
  engine,
  adapter: providedAdapter,
  symbol = "BTCUSDT",
  symbolInfo,
  currentPrice,
  className,
  onReset,
}: PaperTradingPanelProps & { engine: PaperTradingEngine }) {
  const { t } = useChartT();
  usePaperTradingState(engine);
  const adapter = usePanelAdapter(engine, providedAdapter);
  const [actionError, setActionError] = useState<string | null>(null);
  const normalizedSymbol = symbol.trim().toUpperCase() || "BTCUSDT";
  const validMark =
    Number.isFinite(currentPrice) && currentPrice != null && currentPrice > 0
      ? currentPrice
      : undefined;
  const markOverrides = useMemo(
    () => (validMark != null ? { [normalizedSymbol]: validMark } : {}),
    [normalizedSymbol, validMark],
  );

  useEffect(() => {
    if (validMark == null) return;
    let cancelled = false;
    void adapter
      .processMarketPrice(normalizedSymbol, validMark, { source: "paper-trading-panel" })
      .catch((error) => {
        if (!cancelled) {
          setActionError(errorMessage(error, t("paper.panel.marketDataFailed")));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, normalizedSymbol, t, validMark]);

  const account = adapter.getAccountSnapshot(markOverrides);
  const positions = account.positions.map((position) =>
    createPositionView(
      position,
      markOverrides[position.symbol] ??
        account.marketPrices[position.symbol] ??
        position.averageEntryPrice,
    ),
  );
  const orders = adapter.listOrders();
  const trades = adapter.listTrades();

  const closePosition = useCallback(
    (positionSymbol: string, markPrice: number) => {
      const normalized = positionSymbol.trim().toUpperCase();
      const position = adapter.listPositions().find((candidate) => candidate.symbol === normalized);
      if (!position) {
        setActionError(t("paper.panel.noPosition", { symbol: normalized }));
        return;
      }
      void adapter
        .submitOrder(
          {
            type: "market",
            symbol: normalized,
            side: position.side === "long" ? "sell" : "buy",
            quantity: position.quantity,
            reduceOnly: adapter.capabilities.reduceOnlyValidation || undefined,
          },
          { markPrice, source: "paper-panel-close-position" },
        )
        .then((order) => {
          setActionError(
            order.status === "rejected"
              ? order.rejectionReason ?? t("paper.panel.closeFailed")
              : null,
          );
        })
        .catch((error) => setActionError(errorMessage(error, t("paper.panel.closeFailed"))));
    },
    [adapter, t],
  );

  const cancelOrder = useCallback(
    (orderId: string) => {
      void adapter
        .cancelOrder(orderId, { source: "paper-panel-cancel-order" })
        .then(() => setActionError(null))
        .catch((error) => setActionError(errorMessage(error, t("paper.panel.cancelFailed"))));
    },
    [adapter, t],
  );

  const modifyOrder = useCallback(
    (orderId: string, patch: ExecutionOrderModifyPatch) => {
      void adapter
        .modifyOrder(orderId, patch, {
          markPrice: validMark,
          source: "paper-panel-modify-order",
        })
        .then(() => setActionError(null))
        .catch((error) => setActionError(errorMessage(error, t("paper.panel.modifyFailed"))));
    },
    [adapter, t, validMark],
  );

  const resetAccount = useCallback(() => {
    void adapter
      .resetAccount({ source: "paper-panel-reset" })
      .then(() => {
        setActionError(null);
        onReset?.();
      })
      .catch((error) => setActionError(errorMessage(error, t("paper.panel.resetFailed"))));
  }, [adapter, onReset, t]);

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 w-full flex-col overflow-hidden bg-card text-card-foreground",
        className,
      )}
      aria-label={t("paper.panel.aria")}
    >
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("paper.panel.title")}
          </h2>
          <Badge variant="outline" className="font-mono text-[10px]">
            {normalizedSymbol}
          </Badge>
          <Badge variant="outline" className="hidden border-primary/30 text-[9px] text-primary xl:inline-flex">
            {t("paper.localSimulation")}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={resetAccount}
          aria-label={t("paper.panel.resetAria")}
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </header>

      <PaperAccountSummaryCard summary={account} />

      <PaperOrderTicket
        adapter={adapter}
        symbol={normalizedSymbol}
        symbolInfo={symbolInfo ?? null}
        currentPrice={validMark}
        feeRate={engine.getConfig().feeRate}
      />

      {actionError && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-xs text-bear">
          {actionError}
        </p>
      )}

      <Tabs defaultValue="positions" className="min-h-0 flex-1 gap-0">
        <TabsList className="mx-3 mt-2 grid h-8 w-[calc(100%-1.5rem)] shrink-0 grid-cols-3">
          <TabsTrigger value="positions" className="text-xs">
            {t("paper.panel.positions")} <span className="ml-1 text-muted-foreground">{positions.length}</span>
          </TabsTrigger>
          <TabsTrigger value="orders" className="text-xs">
            {t("paper.panel.orders")} <span className="ml-1 text-muted-foreground">{account.openOrdersCount}</span>
          </TabsTrigger>
          <TabsTrigger value="trades" className="text-xs">
            {t("paper.panel.trades")} <span className="ml-1 text-muted-foreground">{trades.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="positions" className="mt-0 min-h-0 flex-1">
          <ScrollArea className="h-full">
            <PaperPositionsTable
              positions={positions}
              onClosePosition={adapter.capabilities.marketOrders ? closePosition : undefined}
            />
          </ScrollArea>
        </TabsContent>
        <TabsContent value="orders" className="mt-0 min-h-0 flex-1">
          <ScrollArea className="h-full">
            <PaperOrdersTable
              orders={orders}
              onCancelOrder={adapter.capabilities.cancelOrder ? cancelOrder : undefined}
              onModifyOrder={adapter.capabilities.modifyOrder ? modifyOrder : undefined}
            />
          </ScrollArea>
        </TabsContent>
        <TabsContent value="trades" className="mt-0 min-h-0 flex-1">
          <ScrollArea className="h-full">
            <PaperTradesTable trades={trades} />
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </aside>
  );
}
