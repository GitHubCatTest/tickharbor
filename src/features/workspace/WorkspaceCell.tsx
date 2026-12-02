import {
  memo,
  useCallback,
  useMemo,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import type { ChartCell } from "@/core/headless";
import { TradingTerminal } from "@/features/chart/components/TradingTerminal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WorkspaceCellProps {
  cell: ChartCell;
  index: number;
  isActive: boolean;
  isMaximized: boolean;
  isHidden: boolean;
  preserveHiddenLayout: boolean;
  gridColumn?: string;
  gridRow?: string;
  onRegisterElement: (id: string, element: HTMLElement | null) => void;
  onCellKeyDown: (event: ReactKeyboardEvent<HTMLElement>, id: string) => void;
  onActivateCell: (id: string) => void;
  onToggleMaximized: (id: string) => void;
}

export const WorkspaceCell = memo(function WorkspaceCell({
  cell,
  index,
  isActive,
  isMaximized,
  isHidden,
  preserveHiddenLayout,
  gridColumn,
  gridRow,
  onRegisterElement,
  onCellKeyDown,
  onActivateCell,
  onToggleMaximized,
}: WorkspaceCellProps) {
  const chartNumber = index + 1;
  const style = useMemo<CSSProperties | undefined>(() => {
    if (!gridColumn || !gridRow) return undefined;
    return { gridColumn, gridRow };
  }, [gridColumn, gridRow]);
  const registerElement = useCallback(
    (element: HTMLElement | null) => onRegisterElement(cell.id, element),
    [cell.id, onRegisterElement],
  );
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => onCellKeyDown(event, cell.id),
    [cell.id, onCellKeyDown],
  );
  const label = `Chart ${chartNumber}${isActive ? ", active" : ""}${isMaximized ? ", maximized" : ""}`;
  const toggleLabel = isMaximized
    ? `Restore chart ${chartNumber}`
    : `Maximize chart ${chartNumber}`;

  const useHiddenAttribute = isHidden && !preserveHiddenLayout;

  return (
    <section
      ref={registerElement}
      hidden={useHiddenAttribute}
      inert={isHidden && preserveHiddenLayout}
      tabIndex={0}
      aria-label={label}
      onFocus={() => onActivateCell(cell.id)}
      onPointerDown={() => onActivateCell(cell.id)}
      onKeyDown={handleKeyDown}
      className={cn(
        "relative min-h-0 min-w-0 overflow-hidden bg-background outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isActive && "z-10 ring-2 ring-inset ring-primary/70",
        isMaximized && "z-30",
        isHidden && preserveHiddenLayout && "invisible pointer-events-none",
      )}
      style={style}
    >
      <TradingTerminal
        compact
        workspaceCellId={cell.id}
        initialSymbol={cell.symbol}
        initialPeriod={cell.period}
        appName="TickHarbor"
        className="h-full min-h-0"
      />
      <Button
        type="button"
        variant="secondary"
        size="icon-xs"
        aria-label={toggleLabel}
        aria-pressed={isMaximized}
        title={toggleLabel}
        onClick={() => onToggleMaximized(cell.id)}
        className="absolute right-1 top-1 z-40 border border-border/70 bg-background/90 shadow-sm backdrop-blur-sm hover:bg-muted"
      >
        {isMaximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
      </Button>
    </section>
  );
});
