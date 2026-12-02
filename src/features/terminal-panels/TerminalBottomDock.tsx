import { Activity } from "lucide-react"
import { LiquidationsPanel } from "@/features/liquidations"
import { BottomDock, type BottomDockPanel } from "./BottomDock"

const PANELS: BottomDockPanel[] = [
  {
    id: "liquidations",
    label: "Liquidations",
    icon: Activity,
    status: "beta",
    render: () => (
      <LiquidationsPanel className="h-full min-h-0 rounded-none border-0" />
    ),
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
