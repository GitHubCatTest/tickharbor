import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  Clock3,
  Crosshair,
  LayoutGrid,
  Link2,
  ZoomIn,
} from "lucide-react";
import {
  DEFAULT_PERIODS,
  WorkspaceProvider,
  useWorkspace,
  type ChartCell,
} from "@/core/headless";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  defaultSymbol,
  type PartialSymbolInfo,
} from "@/features/chart/datafeed";
import { TradingTerminal } from "@/features/chart/components/TradingTerminal";
import {
  loadPersisted,
  savePersisted,
  usePersistentState,
} from "@/features/chart/hooks/use-persistent-state";
import { resolveChartPeriod } from "@/features/chart/utils/chart-url-state";
import { ensureChartSymbolSource } from "@/features/chart/utils/chart-symbol-url";
import { cn } from "@/lib/utils";
import { WorkspaceLayoutMenu } from "./WorkspaceLayoutMenu";
import {
  DEFAULT_WORKSPACE_SYNC_SETTINGS,
  createWorkspaceCells,
  getAdjacentWorkspaceCellId,
  normalizeWorkspaceCellSnapshot,
  normalizeWorkspaceSyncSettings,
  type WorkspaceCellSeed,
  type WorkspaceLayoutId,
  type WorkspaceNavigationDirection,
  type WorkspaceSyncSettings,
} from "./workspace-layout";

const GRID_CLASSES: Record<WorkspaceLayoutId, string> = {
  "1x1": "md:grid-cols-1 md:grid-rows-1",
  "2x1": "md:grid-cols-2 md:grid-rows-1",
  "2x2": "md:grid-cols-2 md:grid-rows-2",
};

const ARROW_DIRECTIONS: Record<string, WorkspaceNavigationDirection> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

function readWorkspaceSeed(): WorkspaceCellSeed {
  const persisted = loadPersisted<PartialSymbolInfo>("symbol", defaultSymbol);
  const symbol =
    persisted && typeof persisted.ticker === "string" && persisted.ticker
      ? persisted
      : defaultSymbol;

  return {
    symbol: ensureChartSymbolSource(symbol),
    period: resolveChartPeriod(),
    periods: DEFAULT_PERIODS,
  };
}

function SyncToggleButton({
  icon,
  label,
  description,
  pressed,
  onPressedChange,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
}) {
  return (
    <Button
      type="button"
      variant={pressed ? "secondary" : "ghost"}
      size="sm"
      aria-label={`${label} synchronization`}
      aria-pressed={pressed}
      title={description}
      onClick={() => onPressedChange(!pressed)}
      className="h-7 shrink-0 gap-1 px-2"
    >
      {icon}
      <span className="hidden whitespace-nowrap lg:inline">{label}</span>
    </Button>
  );
}

interface WorkspaceShellProps {
  layout: WorkspaceLayoutId;
  onLayoutChange: (layout: WorkspaceLayoutId) => void;
  className?: string;
}

export function WorkspaceShell({
  layout,
  onLayoutChange,
  className,
}: WorkspaceShellProps) {
  const [seed] = useState(readWorkspaceSeed);
  const [initialCells] = useState(() =>
    createWorkspaceCells(
      layout,
      normalizeWorkspaceCellSnapshot(loadPersisted("workspace.cells", [])),
      seed,
    ),
  );
  const [storedSync, setStoredSync] = usePersistentState<unknown>(
    "workspace.sync",
    DEFAULT_WORKSPACE_SYNC_SETTINGS,
  );
  const syncSettings = normalizeWorkspaceSyncSettings(storedSync);

  const updateSyncSetting = useCallback(
    (key: keyof WorkspaceSyncSettings, enabled: boolean) => {
      setStoredSync((previous: unknown) => ({
        ...normalizeWorkspaceSyncSettings(previous),
        [key]: enabled,
      }));
    },
    [setStoredSync],
  );

  return (
    <WorkspaceProvider
      defaultCells={initialCells}
      sync={{
        crosshair: syncSettings.crosshair,
        scroll: syncSettings.range,
        zoom: syncSettings.zoom,
        symbol: syncSettings.symbol,
        period: syncSettings.interval,
      }}
    >
      <WorkspaceShellContent
        layout={layout}
        onLayoutChange={onLayoutChange}
        seed={seed}
        syncSettings={syncSettings}
        onSyncSettingChange={updateSyncSetting}
        className={className}
      />
    </WorkspaceProvider>
  );
}

function WorkspaceShellContent({
  layout,
  onLayoutChange,
  seed,
  syncSettings,
  onSyncSettingChange,
  className,
}: WorkspaceShellProps & {
  seed: WorkspaceCellSeed;
  syncSettings: WorkspaceSyncSettings;
  onSyncSettingChange: (key: keyof WorkspaceSyncSettings, enabled: boolean) => void;
}) {
  const { state, dispatch } = useWorkspace();
  const cellCacheRef = useRef(new Map<string, ChartCell>());
  const cellElementsRef = useRef(new Map<string, HTMLElement>());

  // Keep the last known configuration of every cell, including cells removed
  // by a smaller layout, so returning to a larger layout restores them.
  useEffect(() => {
    state.cells.forEach((cell) => {
      cellCacheRef.current.set(cell.id, cell);
    });
  }, [state.cells]);

  // Persist the workspace cells themselves, then mirror the active cell into
  // the single-chart keys. Compact cells intentionally do not write those keys
  // individually; this workspace-level effect is what makes returning to the
  // 1×1 terminal restore the chart the user was actually focused on.
  useEffect(() => {
    savePersisted("workspace.cells", state.cells);
  }, [state.cells]);

  useEffect(() => {
    const active =
      state.cells.find((cell) => cell.id === state.activeCellId) ?? state.cells[0];
    if (!active) return;
    savePersisted("symbol", active.symbol);
    savePersisted("period", active.period.label);
  }, [state.cells, state.activeCellId]);

  // Reconcile layout-driven cell membership without resetting the providers
  // of cells that exist in both layouts.
  useEffect(() => {
    const knownCells = Array.from(cellCacheRef.current.values());
    dispatch({
      type: "SET_CELLS",
      cells: createWorkspaceCells(layout, knownCells, seed),
    });
  }, [layout, dispatch, seed]);

  // When a link channel is enabled, converge once around the active cell's
  // current workspace value. Thereafter useChartSync applies the most recent
  // per-cell edit to its siblings. The workspace model is kept current even
  // while a channel is off, so this canonical value is not stale.
  useEffect(() => {
    if (!syncSettings.symbol) return;
    const canonical = state.cells.find((cell) => cell.id === state.activeCellId) ?? state.cells[0];
    if (!canonical) return;
    state.cells.forEach((cell) => {
      if (cell.id !== canonical.id) {
        dispatch({ type: "SET_CELL_SYMBOL", id: cell.id, symbol: canonical.symbol });
      }
    });
    // This is an enable-edge reconciliation, not a continuous override.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncSettings.symbol]);

  useEffect(() => {
    if (!syncSettings.interval) return;
    const canonical = state.cells.find((cell) => cell.id === state.activeCellId) ?? state.cells[0];
    if (!canonical) return;
    state.cells.forEach((cell) => {
      if (cell.id !== canonical.id) {
        dispatch({ type: "SET_CELL_PERIOD", id: cell.id, period: canonical.period });
      }
    });
    // This is an enable-edge reconciliation, not a continuous override.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncSettings.interval]);


  const setCellElement = useCallback((id: string, element: HTMLElement | null) => {
    if (element) {
      cellElementsRef.current.set(id, element);
    } else {
      cellElementsRef.current.delete(id);
    }
  }, []);

  const focusCell = useCallback(
    (id: string) => {
      dispatch({ type: "SET_ACTIVE_CELL", id });
      window.requestAnimationFrame(() => {
        cellElementsRef.current.get(id)?.focus({ preventScroll: true });
      });
    },
    [dispatch],
  );

  const handleCellKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, id: string) => {
      if (event.target !== event.currentTarget) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const direction = ARROW_DIRECTIONS[event.key];
      if (!direction) return;
      const nextId = getAdjacentWorkspaceCellId(layout, id, direction);
      if (!nextId) return;

      event.preventDefault();
      focusCell(nextId);
    },
    [focusCell, layout],
  );

  const activeIndex = state.cells.findIndex((cell) => cell.id === state.activeCellId);

  return (
    <div
      className={cn(
        "flex h-svh w-screen flex-col overflow-hidden bg-background text-foreground",
        className,
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/80 bg-card/60 px-2">
        <div className="flex shrink-0 items-center gap-1.5">
          <LayoutGrid className="size-4 text-primary" />
          <span className="text-sm font-semibold max-md:hidden">Workspace</span>
        </div>
        <WorkspaceLayoutMenu value={layout} onValueChange={onLayoutChange} />

        <Separator orientation="vertical" className="h-6" />

        <div className="flex items-center gap-0.5" role="group" aria-label="Chart synchronization">
          <span className="mr-0.5 hidden text-xs text-muted-foreground sm:inline">Sync</span>
          <SyncToggleButton
            icon={<Crosshair className="size-3.5" />}
            label="Crosshair"
            description="Mirror the crosshair across charts"
            pressed={syncSettings.crosshair}
            onPressedChange={(enabled) => onSyncSettingChange("crosshair", enabled)}
          />
          <SyncToggleButton
            icon={<ArrowLeftRight className="size-3.5" />}
            label="Range"
            description="Keep the visible time range aligned"
            pressed={syncSettings.range}
            onPressedChange={(enabled) => onSyncSettingChange("range", enabled)}
          />
          <SyncToggleButton
            icon={<ZoomIn className="size-3.5" />}
            label="Zoom"
            description="Use the same zoom level on every chart"
            pressed={syncSettings.zoom}
            onPressedChange={(enabled) => onSyncSettingChange("zoom", enabled)}
          />
          <SyncToggleButton
            icon={<Link2 className="size-3.5" />}
            label="Symbol"
            description="Apply the last symbol change to every chart"
            pressed={syncSettings.symbol}
            onPressedChange={(enabled) => onSyncSettingChange("symbol", enabled)}
          />
          <SyncToggleButton
            icon={<Clock3 className="size-3.5" />}
            label="Interval"
            description="Apply the last timeframe change to every chart"
            pressed={syncSettings.interval}
            onPressedChange={(enabled) => onSyncSettingChange("interval", enabled)}
          />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-3">
          <span className="hidden text-xs text-muted-foreground xl:inline">
            Focus a chart cell, then use arrow keys to switch
          </span>
          <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline" aria-live="polite">
            Chart {activeIndex + 1} of {state.cells.length}
          </span>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-background md:overflow-hidden">
        <div
          className={cn(
            "grid min-h-full grid-cols-1 auto-rows-[24rem] gap-px bg-border p-px md:h-full md:min-h-0 md:auto-rows-auto",
            GRID_CLASSES[layout],
          )}
        >
          {state.cells.map((cell, index) => {
            const isActive = cell.id === state.activeCellId;
            return (
              <section
                key={cell.id}
                ref={(element) => setCellElement(cell.id, element)}
                tabIndex={0}
                aria-label={`Chart ${index + 1}${isActive ? ", active" : ""}`}
                onFocus={() => dispatch({ type: "SET_ACTIVE_CELL", id: cell.id })}
                onPointerDown={() => dispatch({ type: "SET_ACTIVE_CELL", id: cell.id })}
                onKeyDown={(event) => handleCellKeyDown(event, cell.id)}
                className={cn(
                  "relative min-h-0 min-w-0 overflow-hidden bg-background outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isActive && "z-10 ring-2 ring-inset ring-primary/70",
                )}
              >
                <TradingTerminal
                  compact
                  workspaceCellId={cell.id}
                  initialSymbol={cell.symbol}
                  initialPeriod={cell.period}
                  appName="TickHarbor"
                  className="h-full min-h-0"
                />
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
