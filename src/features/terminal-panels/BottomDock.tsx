import { useMemo, type ReactNode } from "react"
import { ChevronDown, ChevronUp, type LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ResizeHandle } from "@/components/ui/resize-handle"
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state"
import { cn } from "@/lib/utils"

export interface BottomDockPanel {
  id: string
  label: string
  icon?: LucideIcon
  render: () => ReactNode
  /** Optional small status text shown in the tab after the label. */
  status?: string
}

const MIN_HEIGHT = 160
const MAX_HEIGHT = 560

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max))

/**
 * Generic resizable bottom workstation dock. Feature modules register panels
 * here without owning the central terminal layout, keeping trading, strategy,
 * and intelligence modules independently integrable.
 */
export function BottomDock({
  panels,
  storageKey = "bottomdock",
  defaultPanel,
  defaultHeight = 260,
  className,
}: {
  panels: BottomDockPanel[]
  storageKey?: string
  defaultPanel?: string
  defaultHeight?: number
  className?: string
}) {
  const firstPanel = panels[0]?.id ?? ""
  const [activePanel, setActivePanel] = usePersistentState(
    `${storageKey}.active`,
    defaultPanel ?? firstPanel,
  )
  const [collapsed, setCollapsed] = usePersistentState(`${storageKey}.collapsed`, true)
  const [height, setHeight] = usePersistentState(`${storageKey}.height`, defaultHeight)

  const active = useMemo(() => {
    const found = panels.find((panel) => panel.id === activePanel)
    if (found) return found
    return panels.find((panel) => panel.id === defaultPanel) ?? panels[0]
  }, [activePanel, defaultPanel, panels])

  if (panels.length === 0 || !active) return null

  const selectPanel = (id: string) => {
    setActivePanel(id)
    setCollapsed(false)
  }

  return (
    <section
      aria-label="Terminal workspace panels"
      className={cn(
        "relative flex shrink-0 flex-col border-t border-border bg-card",
        className,
      )}
    >
      {!collapsed && (
        <ResizeHandle
          axis="y"
          onDelta={(delta) => setHeight((current) => clamp(current - delta, MIN_HEIGHT, MAX_HEIGHT))}
        />
      )}
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border px-1">
        <div role="tablist" aria-label="Workspace panel tabs" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {panels.map((panel) => {
            const selected = panel.id === active.id && !collapsed
            const Icon = panel.icon
            return (
              <button
                key={panel.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`bottomdock-panel-${panel.id}`}
                id={`bottomdock-tab-${panel.id}`}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors",
                  "hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected && "bg-accent text-foreground",
                )}
                onClick={() => selectPanel(panel.id)}
              >
                {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
                <span className="truncate">{panel.label}</span>
                {panel.status ? <span className="text-[10px] text-muted-foreground/80">{panel.status}</span> : null}
              </button>
            )
          })}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={collapsed ? "Expand workspace panel" : "Collapse workspace panel"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </Button>
      </div>
      {!collapsed && (
        <div
          key={active.id}
          id={`bottomdock-panel-${active.id}`}
          role="tabpanel"
          aria-labelledby={`bottomdock-tab-${active.id}`}
          className="min-h-0 overflow-hidden"
          style={{ height }}
        >
          {active.render()}
        </div>
      )}
    </section>
  )
}
