import {
  useReducer,
  useMemo,
  useRef,
  type ReactNode,
  type Dispatch,
} from "react";
import type { Chart } from "klinecharts";
import { WorkspaceContext } from "./WorkspaceContext";
import type {
  ChartCell,
  WorkspaceAction,
  WorkspaceContextValue,
  SyncConfig,
  SyncChannel,
} from "./types";
import { DEFAULT_SYNC_CONFIG } from "./types";
import { workspaceReducer } from "./reducer";

export interface WorkspaceProviderProps {
  /** Initial chart cells for the grid. */
  defaultCells: ChartCell[];
  /** Per-channel sync enable/disable. Defaults to all channels on. */
  sync?: SyncConfig;
  children: ReactNode;
}

/**
 * Coordinator above a grid of `<KlinechartsUIProvider>` trees. Holds the
 * workspace layout state (cells, active cell), a chart-instance registry that
 * `useChartSync` populates, and the sync configuration. Charts stay isolated
 * per provider — alerts/replay/drawings are per-cell in this foundation.
 */
export function WorkspaceProvider({
  defaultCells,
  sync,
  children,
}: WorkspaceProviderProps): ReactNode {
  const [state, dispatch] = useReducer(workspaceReducer, defaultCells, (cells) => ({
    cells,
    activeCellId: cells[0]?.id ?? null,
    maximizedCellId: null,
  }));

  // Mutable registry — chart instances come and go as cells mount/unmount.
  const chartsRef = useRef<Map<string, Chart>>(new Map());
  // Re-entrancy guard so mirroring doesn't feedback-loop.
  const broadcastingRef = useRef(false);

  // Depend on the channel booleans rather than the `sync` object reference:
  // an inline consumer `sync={{...}}` object must not churn the resolved
  // config, while runtime toggle changes still reach every useChartSync cell.
  const resolvedSync = useMemo<Record<SyncChannel, boolean>>(
    () => ({ ...DEFAULT_SYNC_CONFIG, ...sync }),
    [
      sync?.crosshair,
      sync?.scroll,
      sync?.zoom,
      sync?.symbol,
      sync?.period,
    ],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      state,
      dispatch: dispatch as Dispatch<WorkspaceAction>,
      chartsRef,
      broadcastingRef,
      sync: resolvedSync,
    }),
    [state, resolvedSync],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}
