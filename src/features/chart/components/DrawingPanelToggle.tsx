import { PanelLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip"
import { useChartT } from "@/features/chart/hooks/use-chart-t"
import { cn } from "@/lib/utils"

interface DrawingPanelToggleProps {
  showDrawing: boolean
  onToggleDrawing: () => void
}

export function DrawingPanelToggle({
  showDrawing,
  onToggleDrawing,
}: DrawingPanelToggleProps) {
  const { t } = useChartT()

  return (
    <Tooltip content={t("toolbar.drawingTools")} side="bottom">
      <Button
        variant={showDrawing ? "secondary" : "ghost"}
        size="icon-sm"
        className={cn(
          "size-7 shrink-0 overflow-hidden p-0",
          !showDrawing && "text-muted-foreground hover:text-foreground",
        )}
        onClick={onToggleDrawing}
        aria-label={t("toolbar.drawingTools")}
        aria-pressed={showDrawing}
      >
        <PanelLeft className="size-4" />
      </Button>
    </Tooltip>
  )
}
