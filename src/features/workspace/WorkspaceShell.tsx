import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import {
  loadPersisted,
  savePersisted,
  usePersistentState,
} from "@/features/chart/hooks/use-persistent-state";
import { resolveChartPeriod } from "@/features/chart/utils/chart-url-state";
import { ensureChartSymbolSource } from "@/features/chart/utils/chart-symbol-url";
import { cn } from "@/lib/utils";
import { WorkspaceCell } from "./WorkspaceCell";
import { WorkspaceGridSeparator } from "./WorkspaceGridSeparator";
import { WorkspaceLayoutMenu } from "./WorkspaceLayoutMenu";
import { isWorkspaceMaximizeKeypress } from "./workspace-keyboard-routing";
import {
  DEFAULT_WORKSPACE_SYNC_SETTINGS,
  adjustWorkspaceTrackRatios,
  buildWorkspaceGridTemplate,
  createEqualWorkspaceTrackRatios,
  createWorkspaceCells,
  getAdjacentWorkspaceCellId,
  getWorkspaceLayout,
  normalizeWorkspaceCellSnapshot,
  normalizeWorkspaceRatiosSnapshot,
  normalizeWorkspaceSyncSettings,
  resolveWorkspaceLayoutRatios,
  workspaceTrackRatiosEqual,
  type WorkspaceCellSeed,
  type WorkspaceGridRatios,
  type WorkspaceLayoutId,
  type WorkspaceNavigationDirection,
  type WorkspaceRatiosSnapshot,
  type WorkspaceSyncSettings,
} from "./workspace-layout";

const ARROW_DIRECTIONS: Record<string, WorkspaceNavigationDirection> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

const WORKSPACE_RATIOS_STORAGE_KEY = "workspace.grid-ratios";
const WORKSPACE_SEPARATOR_SIZE_PX = 8;
const DESKTOP_GRID_QUERY = "(min-width: 768px)";

type WorkspaceRatiosUpdater = (
  current: WorkspaceGridRatios,
) => WorkspaceGridRatios;

type WorkspaceRatiosChangeHandler = (
  layoutId: WorkspaceLayoutId,
  updater: WorkspaceRatiosUpdater,
) => void;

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

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }
      const media = window.matchMedia(query);
      media.addEventListener("change", onStoreChange);
      return () => media.removeEventListener("change", onStoreChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
    () => false,
  );
}

function withResizedTracks(
  current: WorkspaceGridRatios,
  axis: "columns" | "rows",
  nextTracks: readonly number[],
): WorkspaceGridRatios {
  return workspaceTrackRatiosEqual(current[axis], nextTracks)
    ? current
    : { ...current, [axis]: [...nextTracks] };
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
  const [ratioSnapshot, setRatioSnapshot] = useState(() =>
    normalizeWorkspaceRatiosSnapshot(
      loadPersisted(WORKSPACE_RATIOS_STORAGE_KEY, {}),
    ),
  );
  const ratioSnapshotRef = useRef(ratioSnapshot);

  useEffect(() => {
    ratioSnapshotRef.current = ratioSnapshot;
  }, [ratioSnapshot]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      savePersisted(WORKSPACE_RATIOS_STORAGE_KEY, ratioSnapshot);
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [ratioSnapshot]);

  useEffect(
    () => () => {
      savePersisted(WORKSPACE_RATIOS_STORAGE_KEY, ratioSnapshotRef.current);
    },
    [],
  );

  const updateSyncSetting = useCallback(
    (key: keyof WorkspaceSyncSettings, enabled: boolean) => {
      setStoredSync((previous: unknown) => ({
        ...normalizeWorkspaceSyncSettings(previous),
        [key]: enabled,
      }));
    },
    [setStoredSync],
  );

  const updateLayoutRatios = useCallback<WorkspaceRatiosChangeHandler>(
    (layoutId, updater) => {
      setRatioSnapshot((previous) => {
        const current = resolveWorkspaceLayoutRatios(previous, layoutId);
        const next = updater(current);
        if (next === current) return previous;
        return { ...previous, [layoutId]: next };
      });
    },
    [],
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
        ratioSnapshot={ratioSnapshot}
        onUpdateRatios={updateLayoutRatios}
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
  ratioSnapshot,
  onUpdateRatios,
  className,
}: WorkspaceShellProps & {
  seed: WorkspaceCellSeed;
  syncSettings: WorkspaceSyncSettings;
  onSyncSettingChange: (key: keyof WorkspaceSyncSettings, enabled: boolean) => void;
  ratioSnapshot: WorkspaceRatiosSnapshot;
  onUpdateRatios: WorkspaceRatiosChangeHandler;
}) {
  const { state, dispatch } = useWorkspace();
  const cellCacheRef = useRef(new Map<string, ChartCell>());
  const cellElementsRef = useRef(new Map<string, HTMLElement>());
  const isDesktopGrid = useMediaQuery(DESKTOP_GRID_QUERY);
  const layoutDefinition = getWorkspaceLayout(layout);
  const ratios = useMemo(
    () => resolveWorkspaceLayoutRatios(ratioSnapshot, layout),
    [ratioSnapshot, layout],
  );
  const gridTemplateColumns = useMemo(
    () => buildWorkspaceGridTemplate(ratios.columns, WORKSPACE_SEPARATOR_SIZE_PX),
    [ratios.columns],
  );
  const gridTemplateRows = useMemo(
    () => buildWorkspaceGridTemplate(ratios.rows, WORKSPACE_SEPARATOR_SIZE_PX),
    [ratios.rows],
  );
  const maximizedCellId = state.maximizedCellId ?? null;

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

  const handleColumnDragResize = useCallback(
    (separatorIndex: number, startRatios: readonly number[], delta: number) => {
      onUpdateRatios(layout, (current) =>
        withResizedTracks(
          current,
          "columns",
          adjustWorkspaceTrackRatios(startRatios, separatorIndex, delta),
        ),
      );
    },
    [layout, onUpdateRatios],
  );

  const handleRowDragResize = useCallback(
    (separatorIndex: number, startRatios: readonly number[], delta: number) => {
      onUpdateRatios(layout, (current) =>
        withResizedTracks(
          current,
          "rows",
          adjustWorkspaceTrackRatios(startRatios, separatorIndex, delta),
        ),
      );
    },
    [layout, onUpdateRatios],
  );

  const handleColumnKeyboardResize = useCallback(
    (separatorIndex: number, delta: number) => {
      onUpdateRatios(layout, (current) =>
        withResizedTracks(
          current,
          "columns",
          adjustWorkspaceTrackRatios(current.columns, separatorIndex, delta),
        ),
      );
    },
    [layout, onUpdateRatios],
  );

  const handleRowKeyboardResize = useCallback(
    (separatorIndex: number, delta: number) => {
      onUpdateRatios(layout, (current) =>
        withResizedTracks(
          current,
          "rows",
          adjustWorkspaceTrackRatios(current.rows, separatorIndex, delta),
        ),
      );
    },
    [layout, onUpdateRatios],
  );

  const resetColumnRatios = useCallback(() => {
    onUpdateRatios(layout, (current) => {
      const columns = createEqualWorkspaceTrackRatios(current.columns.length);
      return workspaceTrackRatiosEqual(current.columns, columns)
        ? current
        : { ...current, columns };
    });
  }, [layout, onUpdateRatios]);

  const resetRowRatios = useCallback(() => {
    onUpdateRatios(layout, (current) => {
      const rows = createEqualWorkspaceTrackRatios(current.rows.length);
      return workspaceTrackRatiosEqual(current.rows, rows)
        ? current
        : { ...current, rows };
    });
  }, [layout, onUpdateRatios]);

  const setCellElement = useCallback((id: string, element: HTMLElement | null) => {
    if (element) {
      cellElementsRef.current.set(id, element);
    } else {
      cellElementsRef.current.delete(id);
    }
  }, []);

  const focusCellElement = useCallback((id: string) => {
    window.requestAnimationFrame(() => {
      cellElementsRef.current.get(id)?.focus({ preventScroll: true });
    });
  }, []);

  const focusCell = useCallback(
    (id: string) => {
      dispatch({ type: "SET_ACTIVE_CELL", id });
      focusCellElement(id);
    },
    [dispatch, focusCellElement],
  );

  const activateCell = useCallback(
    (id: string) => {
      dispatch({ type: "SET_ACTIVE_CELL", id });
    },
    [dispatch],
  );

  const toggleMaximizedCell = useCallback(
    (id: string) => {
      dispatch({ type: "TOGGLE_MAXIMIZED_CELL", id });
    },
    [dispatch],
  );

  const handleCellKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, id: string) => {
      if (event.target !== event.currentTarget) return;

      // Bare `M` belongs to the chart measure shortcut inside the cell. The
      // workspace-level maximize command therefore lives in a separate
      // modifier scope instead of competing with terminal keyboard workflow.
      if (isWorkspaceMaximizeKeypress(event)) {
        event.preventDefault();
        event.stopPropagation();
        dispatch({ type: "TOGGLE_MAXIMIZED_CELL", id });
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      if (event.key === "Escape" && maximizedCellId) {
        event.preventDefault();
        // One Escape press must perform exactly one cascade step. When the
        // workspace consumes it to restore the grid, the active cell's chart
        // cascade (cancel tool / exit replay / clear focus) must not also run.
        event.stopPropagation();
        dispatch({ type: "SET_MAXIMIZED_CELL", id: null });
        return;
      }

      const direction = ARROW_DIRECTIONS[event.key];
      if (!direction) return;
      const nextId = getAdjacentWorkspaceCellId(layout, id, direction);
      if (!nextId) return;

      event.preventDefault();
      event.stopPropagation();
      if (maximizedCellId) {
        dispatch({ type: "SET_MAXIMIZED_CELL", id: nextId });
        focusCellElement(nextId);
      } else {
        focusCell(nextId);
      }
    },
    [dispatch, focusCell, focusCellElement, layout, maximizedCellId],
  );

  const activeIndex = state.cells.findIndex((cell) => cell.id === state.activeCellId);
  const hasMaximizedCell = maximizedCellId !== null;
  const gridStyle = isDesktopGrid
    ? {
        gridTemplateColumns,
        gridTemplateRows,
      }
    : undefined;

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
            Focus a chart cell, then use arrow keys to switch · Ctrl/Cmd+Enter maximizes · drag separators to resize
          </span>
          <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline" aria-live="polite">
            Chart {activeIndex + 1} of {state.cells.length}
          </span>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-background md:overflow-hidden">
        <div
          className={cn(
            "relative grid min-h-full grid-cols-1 gap-px bg-border p-px md:h-full md:min-h-0 md:gap-0",
            hasMaximizedCell
              ? "h-full auto-rows-[minmax(0,1fr)]"
              : "auto-rows-[24rem] md:auto-rows-auto",
          )}
          style={gridStyle}
        >
          {state.cells.map((cell, index) => {
            const isActive = cell.id === state.activeCellId;
            const isMaximized = cell.id === maximizedCellId;
            const row = Math.floor(index / layoutDefinition.columns);
            const column = index % layoutDefinition.columns;
            return (
              <WorkspaceCell
                key={cell.id}
                cell={cell}
                index={index}
                isActive={isActive}
                isMaximized={isMaximized}
                isHidden={hasMaximizedCell && !isMaximized}
                preserveHiddenLayout={isDesktopGrid}
                gridColumn={
                  isDesktopGrid
                    ? isMaximized
                      ? "1 / -1"
                      : String(column * 2 + 1)
                    : undefined
                }
                gridRow={
                  isDesktopGrid
                    ? isMaximized
                      ? "1 / -1"
                      : String(row * 2 + 1)
                    : undefined
                }
                onRegisterElement={setCellElement}
                onCellKeyDown={handleCellKeyDown}
                onActivateCell={activateCell}
                onToggleMaximized={toggleMaximizedCell}
              />
            );
          })}

          {isDesktopGrid && !hasMaximizedCell
            ? Array.from({ length: layoutDefinition.columns - 1 }, (_, index) => {
                const before = Math.round((ratios.columns[index] ?? 0) * 100);
                const after = Math.round((ratios.columns[index + 1] ?? 0) * 100);
                return (
                  <WorkspaceGridSeparator
                    key={`column-separator-${index}`}
                    orientation="vertical"
                    index={index}
                    ratios={ratios.columns}
                    gridColumn={String(index * 2 + 2)}
                    gridRow="1 / -1"
                    label={`Resize columns ${index + 1} and ${index + 2}`}
                    valueText={`Column ${index + 1} width ${before} percent, column ${index + 2} width ${after} percent`}
                    separatorSizePx={WORKSPACE_SEPARATOR_SIZE_PX}
                    onDragResize={handleColumnDragResize}
                    onKeyboardResize={handleColumnKeyboardResize}
                    onReset={resetColumnRatios}
                  />
                );
              })
            : null}

          {isDesktopGrid && !hasMaximizedCell
            ? Array.from({ length: layoutDefinition.rows - 1 }, (_, index) => {
                const before = Math.round((ratios.rows[index] ?? 0) * 100);
                const after = Math.round((ratios.rows[index + 1] ?? 0) * 100);
                return (
                  <WorkspaceGridSeparator
                    key={`row-separator-${index}`}
                    orientation="horizontal"
                    index={index}
                    ratios={ratios.rows}
                    gridColumn="1 / -1"
                    gridRow={String(index * 2 + 2)}
                    label={`Resize rows ${index + 1} and ${index + 2}`}
                    valueText={`Row ${index + 1} height ${before} percent, row ${index + 2} height ${after} percent`}
                    separatorSizePx={WORKSPACE_SEPARATOR_SIZE_PX}
                    onDragResize={handleRowDragResize}
                    onKeyboardResize={handleRowKeyboardResize}
                    onReset={resetRowRatios}
                  />
                );
              })
            : null}
        </div>
      </div>
    </div>
  );
}
