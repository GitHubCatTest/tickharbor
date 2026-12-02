import { lazy, Suspense, useEffect, useState } from "react"
import { Activity, CircleDollarSign, FlaskConical } from "lucide-react"
import { BottomDock, type BottomDockPanel } from "./BottomDock"
import { useKlinechartsUI } from "@/core/headless"
import { useLivePrice } from "@/features/chart/hooks/use-live-price"
import { Button } from "@/components/ui/button"
import type { BacktestResult } from "@/features/backtesting/engine"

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

const BacktestingResultsPanel = lazy(() =>
  import("@/features/backtesting").then((module) => ({
    default: module.BacktestingResultsPanel,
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
      <PaperTradingPanel symbol={symbol} currentPrice={last ?? undefined} />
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

type BacktestStrategyId = "sma-cross" | "ema-cross" | "rsi-mean-reversion"

const STRATEGY_OPTIONS: Array<{ id: BacktestStrategyId; label: string }> = [
  { id: "sma-cross", label: "SMA 10/30 crossover" },
  { id: "ema-cross", label: "EMA 12/26 crossover" },
  { id: "rsi-mean-reversion", label: "RSI 14 mean reversion" },
]

function BacktestingTab() {
  const { state } = useKlinechartsUI()
  const [strategyId, setStrategyId] = useState<BacktestStrategyId>("sma-cross")
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const symbol = state.symbol?.ticker ?? "symbol"
  const period = state.period?.label ?? "period"
  const dataKey = `${symbol}:${period}`

  useEffect(() => {
    setResult(null)
    setError(null)
  }, [dataKey])

  const run = async () => {
    const chart = state.chart
    if (!chart) {
      setError("Chart is not ready yet.")
      return
    }
    setRunning(true)
    setError(null)
    try {
      const candles = chart.getDataList().map((candle) => ({
        timestamp: candle.timestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: candle.volume,
      }))
      if (candles.length < 40) {
        throw new Error("At least 40 loaded candles are recommended for a meaningful example backtest.")
      }
      const backtesting = await import("@/features/backtesting")
      const strategy =
        strategyId === "ema-cross"
          ? backtesting.createEmaCrossoverStrategy({ fastPeriod: 12, slowPeriod: 26 })
          : strategyId === "rsi-mean-reversion"
            ? backtesting.createRsiMeanReversionStrategy()
            : backtesting.createSmaCrossoverStrategy({ fastPeriod: 10, slowPeriod: 30 })
      setResult(
        backtesting.runBacktest(candles, strategy, {
          initialCash: 10_000,
          feeRate: 0.0005,
          slippageRate: 0.0002,
          allowShort: true,
          closeOnEnd: true,
        }),
      )
    } catch (cause) {
      setResult(null)
      setError(cause instanceof Error ? cause.message : "Unable to run backtest.")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <label htmlFor="backtest-strategy" className="text-xs text-muted-foreground">
          Strategy
        </label>
        <select
          id="backtest-strategy"
          value={strategyId}
          onChange={(event) => setStrategyId(event.target.value as BacktestStrategyId)}
          className="h-7 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          {STRATEGY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
        <Button type="button" size="sm" className="h-7" onClick={() => void run()} disabled={running}>
          {running ? "Running…" : "Run backtest"}
        </Button>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          Uses currently loaded {symbol} {period} candles; entries execute at the next candle open.
        </span>
      </div>
      <div aria-live="polite" className="sr-only">{error}</div>
      {error && (
        <div className="border-b border-border px-3 py-2 text-xs text-bear">{error}</div>
      )}
      <div className="min-h-0 flex-1">
        {result ? (
          <Suspense fallback={<PanelLoading label="Loading backtest report…" />}>
            <BacktestingResultsPanel result={result} className="border-0" />
          </Suspense>
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
            Choose an example strategy and run it against the candles currently loaded in this chart.
            Results are educational simulations, not investment advice.
          </div>
        )}
      </div>
    </div>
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
