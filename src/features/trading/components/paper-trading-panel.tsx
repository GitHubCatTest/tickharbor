import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  createLocalStoragePaperTradingAdapter,
  createPaperTradingEngine,
  PaperTradingEngine,
  type PaperTradingConfig,
} from "@/features/trading/engine";
import { usePaperTradingState } from "@/features/trading/hooks/use-paper-trading-engine";
import { PaperAccountSummaryCard } from "./account-summary";
import { PaperOrdersTable } from "./orders-table";
import { PaperOrderTicket } from "./order-ticket";
import { PaperPositionsTable } from "./positions-table";
import { PaperTradesTable } from "./trades-table";

export interface PaperTradingPanelProps {
  /** Supply a preconfigured engine to share account state across panels. */
  engine?: PaperTradingEngine;
  symbol?: string;
  /** Last traded/mid price in the same quote currency as the paper account. */
  currentPrice?: number;
  className?: string;
  initialCash?: PaperTradingConfig["initialCash"];
  persistenceKey?: string;
  persist?: boolean;
  onReset?: () => void;
}

/**
 * Dockable, self-contained paper account panel. It deliberately depends only
 * on a symbol and mark price, so the central terminal can wire live prices or
 * replay prices without this feature owning chart layout state.
 */
export function PaperTradingPanel(props: PaperTradingPanelProps) {
  if (props.engine) {
    return <PaperTradingPanelContent {...props} engine={props.engine} />;
  }
  return <OwnedPaperTradingPanel {...props} />;
}

function OwnedPaperTradingPanel(props: PaperTradingPanelProps) {
  const [engine] = useState(() =>
    createPaperTradingEngine({
      initialCash: props.initialCash ?? 100_000,
      persistence: props.persist !== false
        ? createLocalStoragePaperTradingAdapter(props.persistenceKey)
        : undefined,
    }),
  );
  return <PaperTradingPanelContent {...props} engine={engine} />;
}

function PaperTradingPanelContent({
  engine,
  symbol = "BTCUSDT",
  currentPrice,
  className,
  onReset,
}: PaperTradingPanelProps & { engine: PaperTradingEngine }) {
  usePaperTradingState(engine);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(currentPrice) || currentPrice == null || currentPrice <= 0) return;
    engine.processPriceUpdate(symbol, currentPrice);
  }, [currentPrice, engine, symbol]);

  const summary = engine.getAccountSummary(
    Number.isFinite(currentPrice) && currentPrice != null && currentPrice > 0
      ? { [symbol.trim().toUpperCase()]: currentPrice }
      : {},
  );
  const positions = engine.getPositionViews(
    Number.isFinite(currentPrice) && currentPrice != null && currentPrice > 0
      ? { [symbol.trim().toUpperCase()]: currentPrice }
      : {},
  );
  const orders = engine.getOrderHistory();
  const openOrdersCount = orders.filter((order) => order.status === "open").length;
  const trades = engine.getTrades();

  const closePosition = useCallback(
    (positionSymbol: string, markPrice: number) => {
      try {
        engine.closePosition(positionSymbol, markPrice);
        setActionError(null);
      } catch (error) {
        setActionError(error instanceof Error ? error.message : "Unable to close position.");
      }
    },
    [engine],
  );

  const cancelOrder = useCallback(
    (orderId: string) => {
      try {
        engine.cancelOrder(orderId);
        setActionError(null);
      } catch (error) {
        setActionError(error instanceof Error ? error.message : "Unable to cancel order.");
      }
    },
    [engine],
  );

  const resetAccount = useCallback(() => {
    engine.reset();
    setActionError(null);
    onReset?.();
  }, [engine, onReset]);

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 w-full flex-col overflow-hidden bg-card text-card-foreground",
        className,
      )}
      aria-label="Paper trading panel"
    >
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Paper Trading
          </h2>
          <Badge variant="outline" className="font-mono text-[10px]">
            {symbol}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={resetAccount}
          aria-label="Reset paper trading account"
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </header>

      <PaperAccountSummaryCard summary={summary} />

      <PaperOrderTicket
        engine={engine}
        symbol={symbol}
        currentPrice={currentPrice}
      />

      {actionError && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-xs text-bear">
          {actionError}
        </p>
      )}

      <Tabs defaultValue="positions" className="min-h-0 flex-1 gap-0">
        <TabsList className="mx-3 mt-2 grid h-8 w-[calc(100%-1.5rem)] shrink-0 grid-cols-3">
          <TabsTrigger value="positions" className="text-xs">
            Positions <span className="ml-1 text-muted-foreground">{positions.length}</span>
          </TabsTrigger>
          <TabsTrigger value="orders" className="text-xs">
            Orders <span className="ml-1 text-muted-foreground">{openOrdersCount}</span>
          </TabsTrigger>
          <TabsTrigger value="trades" className="text-xs">
            Trades <span className="ml-1 text-muted-foreground">{trades.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="positions" className="mt-0 min-h-0 flex-1">
          <ScrollArea className="h-full">
            <PaperPositionsTable
              positions={positions}
              onClosePosition={closePosition}
            />
          </ScrollArea>
        </TabsContent>
        <TabsContent value="orders" className="mt-0 min-h-0 flex-1">
          <ScrollArea className="h-full">
            <PaperOrdersTable orders={orders} onCancelOrder={cancelOrder} />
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
