import { lazy, Suspense } from "react"
import { Activity } from "lucide-react"
import { BottomDock, type BottomDockPanel } from "./BottomDock"

const LiquidationsPanel = lazy(() =>
  import("@/features/liquidations").then((module) => ({
    default: module.LiquidationsPanel,
  })),
)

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
      defaultPanel="liquidations"
      defaultHeight={420}
    />
  )
}
