import { lazy, Suspense, useCallback } from "react"
import { Activity, CircleDollarSign, FlaskConical } from "lucide-react"
import { BottomDock, type BottomDockPanel } from "./BottomDock"
import { useKlinechartsUI } from "@/core/headless"
import { useLivePrice } from "@/features/chart/hooks/use-live-price"

const PaperTradingPanel = lazy(() =>
  import("@/features/trading").then((module) => ({
    default: module.PaperTradingPanel,
  })),
)

const LiquidationsPanel = lazy(() =>
  import("@/features/liquidations").then((module) => ({
    default: module.LiquidationsPanel,
  })),
)

const BacktestingLabPanel = lazy(() =>
  import("@/features/backtesting").then((module) => ({
    default: module.BacktestingLabPanel,
  })),
)

function PanelLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
      {label}
    </div>
  )
}

function PaperTradingTab() {
  const { state } = useKlinechartsUI()
  const { last } = useLivePrice()
  const symbol = state.symbol?.ticker ?? "BTCUSDT"

  return (
    <Suspense fallback={<PanelLoading label="Loading paper trading…" />}>
      <PaperTradingPanel
        symbol={symbol}
        symbolInfo={state.symbol ?? null}
        currentPrice={state.replay.isReplaying ? undefined : (last ?? undefined)}
      />
    </Suspense>
  )
}

function LiquidationsTab() {
  return (
    <Suspense fallback={<PanelLoading label="Loading liquidation monitor…" />}>
      <LiquidationsPanel className="h-full min-h-0 rounded-none border-0" />
    </Suspense>
  )
}

function BacktestingTab() {
  const { state } = useKlinechartsUI()
  const symbol = state.symbol?.ticker ?? "symbol"
  const period = state.period?.label ?? "period"
  const dataKey = `${symbol}:${period}`

  const loadCandles = useCallback(() => {
    const chart = state.chart
    if (!chart) throw new Error("Chart is not ready yet.")
    return chart.getDataList().map((candle) => ({
      timestamp: candle.timestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
    }))
  }, [state.chart])

  return (
    <Suspense fallback={<PanelLoading label="Loading backtesting workbench…" />}>
      <BacktestingLabPanel
        loadCandles={loadCandles}
        symbol={symbol}
        period={period}
        resetKey={dataKey}
      />
    </Suspense>
  )
}

const PANELS: BottomDockPanel[] = [
  {
    id: "paper-trading",
    label: "Paper Trading",
    icon: CircleDollarSign,
    status: "local",
    render: () => <PaperTradingTab />,
  },
  {
    id: "backtesting",
    label: "Backtesting",
    icon: FlaskConical,
    status: "beta",
    render: () => <BacktestingTab />,
  },
  {
    id: "liquidations",
    label: "Liquidations",
    icon: Activity,
    status: "beta",
    render: () => <LiquidationsTab />,
  },
]

/** Bottom workstation dock for terminal-wide intelligence and trading panels. */
export function TerminalBottomDock() {
  return (
    <BottomDock
      panels={PANELS}
      storageKey="terminal.bottomdock"
      defaultPanel="paper-trading"
      defaultHeight={420}
    />
  )
}
