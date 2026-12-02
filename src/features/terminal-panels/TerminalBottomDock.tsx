import { lazy, Suspense } from "react"
import { Activity, CircleDollarSign } from "lucide-react"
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


function PaperTradingTab() {
  const { state } = useKlinechartsUI()
  const { last } = useLivePrice()
  const symbol = state.symbol?.ticker ?? "BTCUSDT"

  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
          Loading paper trading…
        </div>
      }
    >
      <PaperTradingPanel symbol={symbol} currentPrice={last ?? undefined} />
    </Suspense>
  )
}

function LiquidationsTab() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
          Loading liquidation monitor…
        </div>
      }
    >
      <LiquidationsPanel className="h-full min-h-0 rounded-none border-0" />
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
