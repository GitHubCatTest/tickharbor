import { useEffect, useRef } from "react";
import type { Chart, Coordinate, Point } from "klinecharts";
import type { TerminalPeriod } from "../data/periods";
import type { PartialSymbolInfo } from "../provider/types";
import { useWorkspace } from "./WorkspaceContext";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";

export interface UseChartSyncOptions {
  /** This cell's id; must match a cell in the workspace state. */
  cellId: string;
}

/** klinecharts' main pane id (`PaneIdConstants.CANDLE`). */
const CANDLE_PANE_ID = "candle_pane";

function sameSymbol(a: PartialSymbolInfo, b: PartialSymbolInfo): boolean {
  return (
    a.ticker === b.ticker &&
    Object.is(a.name, b.name) &&
    Object.is(a.source, b.source) &&
    Object.is(a.exchange, b.exchange) &&
    a.pricePrecision === b.pricePrecision &&
    a.volumePrecision === b.volumePrecision
  );
}

function samePeriod(a: TerminalPeriod, b: TerminalPeriod): boolean {
  return a.span === b.span && a.type === b.type;
}

/**
 * Pixel → time: the timestamp of the bar under `x` on `chart`'s own scale.
 *
 * `onCrosshairChange` hands subscribers the RAW crosshair (`{ x, y, paneId }`):
 * `ChartImp.executeAction` calls `setCrosshair(data, { notExecuteAction: true })`
 * and the store re-emits the argument it received, not its enriched internal
 * crosshair. `timestamp`/`dataIndex`/`kLineData` are therefore always
 * `undefined` on the mouse path, even though `Crosshair` declares them.
 */
function crosshairTimestamp(
  chart: Chart,
  x: number,
  paneId: string,
): number | null {
  const converted = chart.convertFromPixel([{ x }], { paneId });
  const point = (Array.isArray(converted) ? converted[0] : converted) as
    | Partial<Point>
    | undefined;
  const timestamp = point?.timestamp;
  return typeof timestamp === "number" && Number.isFinite(timestamp)
    ? timestamp
    : null;
}

/** Time → pixel: the x coordinate of `timestamp` on `chart`'s own scale. */
function timestampToX(
  chart: Chart,
  timestamp: number,
  paneId: string,
): number | null {
  const converted = chart.convertToPixel({ timestamp }, { paneId });
  const coordinate = (Array.isArray(converted) ? converted[0] : converted) as
    | Partial<Coordinate>
    | undefined;
  const x = coordinate?.x;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
}

/**
 * Timestamp of the right-most visible bar — the anchor used for scroll sync.
 *
 * `VisibleRange.realTo` is a BAR INDEX (exclusive upper bound), not a
 * timestamp. Passing it straight to `scrollToTimestamp` binary-searches the
 * data list for a timestamp equal to that small integer and always lands on
 * the first bar, scrolling every sibling to the start of loaded history.
 */
function rightEdgeTimestamp(chart: Chart): number | null {
  const range = chart.getVisibleRange();
  if (!range || !Number.isFinite(range.realTo)) return null;
  const dataList = chart.getDataList();
  if (dataList.length === 0) return null;
  const index = Math.min(
    Math.max(Math.round(range.realTo) - 1, 0),
    dataList.length - 1,
  );
  const timestamp = dataList[index]?.timestamp;
  return typeof timestamp === "number" ? timestamp : null;
}

/**
 * Bridge hook: call this inside a `<KlinechartsUIProvider>` (typically via a
 * `<ChartSyncBridge cellId={...} />` component). It registers the provider's
 * chart with the workspace registry and mirrors viewport/crosshair/zoom events
 * to the other registered charts, and keeps the workspace's notion of this
 * cell's symbol/period up to date.
 *
 * Mirroring uses only the PUBLIC klinecharts API (`executeAction`,
 * `convertFromPixel`/`convertToPixel`, `scrollToTimestamp`, `setBarSpace`), not
 * internal `_chartStore` fields, so it survives klinecharts version upgrades.
 * A re-entrancy guard (`broadcastingRef`) prevents feedback loops.
 *
 * Both X-axis channels are mirrored through TIME, never through pixels or bar
 * indices: the source converts its pixel/data index to a timestamp and every
 * target maps that timestamp back onto its own scale. That is what keeps
 * charts with a different scroll position, zoom, timeframe or symbol on the
 * same moment instead of on the same pixel.
 *
 * Limitations: klinecharts has no `setVisibleRange`, so scroll sync aligns the
 * right edge via `scrollToTimestamp(rightEdgeTimestamp)` — close but not
 * pixel-exact (`scrollToDataIndex` preserves the target's own right-side
 * offset, so blank space to the right of the last bar is not reproduced).
 */
export function useChartSync({ cellId }: UseChartSyncOptions): void {
  const {
    chartsRef,
    broadcastingRef,
    sync,
    state: workspaceState,
    dispatch: workspaceDispatch,
  } = useWorkspace();
  const { state, dispatch: terminalDispatch } = useKlinechartsUI();
  const chart = state.chart;

  // A provider change is reported to the workspace in an effect, but the
  // workspace reducer re-render arrives later. These guards prevent the inward
  // mirror in that intermediate commit from reverting the user's fresh change.
  const pendingSymbolReportRef = useRef(false);
  const pendingPeriodReportRef = useRef(false);
  const previousSymbolRef = useRef(state.symbol);
  const previousPeriodRef = useRef(state.period);

  // Register/unregister this provider's chart instance with the workspace.
  useEffect(() => {
    if (!chart) return;
    chartsRef.current.set(cellId, chart);
    return () => {
      chartsRef.current.delete(cellId);
    };
  }, [chart, cellId, chartsRef]);

  // Mirror crosshair / scroll / zoom to siblings. Subscribed once the chart is
  // ready; cleaned up on chart change/unmount.
  useEffect(() => {
    if (!chart) return;

    const broadcast = (fn: (target: Chart) => void) => {
      if (broadcastingRef.current) return;
      broadcastingRef.current = true;
      try {
        chartsRef.current.forEach((target, id) => {
          if (id !== cellId) {
            try {
              fn(target);
            } catch {
              // a sibling chart may be mid-teardown; skip it
            }
          }
        });
      } finally {
        broadcastingRef.current = false;
      }
    };

    // Crosshair syncs by TIME, not by pixel. Forwarding the raw crosshair
    // object would mirror a pixel offset: `setCrosshair` recomputes
    // dataIndex/kLineData/timestamp from `x` on the RECEIVING chart's scale,
    // so any sibling with a different scroll, zoom, timeframe or symbol would
    // land on a different bar. Convert the source pixel to a timestamp and
    // let every target map that timestamp back to its own pixel.
    const onCrosshairChange = (data?: unknown) => {
      if (!sync.crosshair) return;
      const crosshair = data as
        | (Partial<Coordinate> & { paneId?: string })
        | undefined;
      const x = crosshair?.x;
      if (typeof x !== "number" || !Number.isFinite(x)) return;
      const paneId = crosshair?.paneId ?? CANDLE_PANE_ID;
      let timestamp: number | undefined;
      try {
        timestamp = crosshairTimestamp(chart, x, paneId) ?? undefined;
      } catch {
        return;
      }
      if (timestamp == null) return;
      const ts = timestamp;
      broadcast((target) => {
        // `y` is deliberately dropped: a foreign instrument's price is
        // meaningless on this scale, and klinecharts only draws the horizontal
        // line when `y` is present.
        let targetPaneId = paneId;
        let targetX: number | undefined;
        try {
          targetX = timestampToX(target, ts, targetPaneId) ?? undefined;
          if (targetX == null && targetPaneId !== CANDLE_PANE_ID) {
            // sibling has no pane with that id (different indicators)
            targetPaneId = CANDLE_PANE_ID;
            targetX = timestampToX(target, ts, targetPaneId) ?? undefined;
          }
        } catch {
          return;
        }
        if (targetX == null) return;
        target.executeAction("onCrosshairChange", {
          x: targetX,
          paneId: targetPaneId,
        });
      });
    };

    const onScroll = () => {
      if (!sync.scroll) return;
      let timestamp: number | undefined;
      try {
        timestamp = rightEdgeTimestamp(chart) ?? undefined;
      } catch {
        return;
      }
      if (timestamp == null) return;
      const ts = timestamp;
      broadcast((target) => target.scrollToTimestamp(ts, 0));
    };

    const onZoom = () => {
      if (!sync.zoom) return;
      let bar = 0;
      try {
        bar = chart.getBarSpace().bar;
      } catch {
        return;
      }
      broadcast((target) => target.setBarSpace(bar));
    };

    chart.subscribeAction("onCrosshairChange", onCrosshairChange);
    chart.subscribeAction("onScroll", onScroll);
    chart.subscribeAction("onZoom", onZoom);

    // klinecharts never emits onCrosshairChange when the cursor LEAVES the
    // chart: the leave path calls setCrosshair() without a paneId and the
    // store's emit gate requires a string paneId — so without this patch the
    // siblings keep a frozen crosshair line forever. Patch at the DOM level,
    // the same gap useCrosshair patches for the local legend.
    const dom = chart.getDom() as HTMLElement | null;
    const onLeave = () => {
      if (!sync.crosshair) return;
      broadcast((target) => {
        // setCrosshair({}) (via executeAction, notExecuteAction) drops the
        // paneId, so the target's crosshair figures clear on the redraw; no
        // action is re-emitted, hence no echo.
        target.executeAction("onCrosshairChange", {});
      });
    };
    dom?.addEventListener("mouseleave", onLeave);

    return () => {
      chart.unsubscribeAction("onCrosshairChange", onCrosshairChange);
      chart.unsubscribeAction("onScroll", onScroll);
      chart.unsubscribeAction("onZoom", onZoom);
      dom?.removeEventListener("mouseleave", onLeave);
    };
  }, [
    chart,
    cellId,
    chartsRef,
    broadcastingRef,
    sync.crosshair,
    sync.scroll,
    sync.zoom,
  ]);

  // Symbol/period linking is last-change-wins. A genuine provider change is
  // first written into this cell's workspace entry, then copied into sibling
  // entries; the inward effects below apply those sibling entries to their
  // providers. `providerChanged` refs distinguish user/local changes from a
  // workspace-originated mismatch, which is what prevents echo loops while
  // still letting sibling cells converge.
  useEffect(() => {
    const previousSymbol = previousSymbolRef.current;
    previousSymbolRef.current = state.symbol;
    if (!state.symbol) return;
    const nextSymbol = state.symbol;
    const providerChanged =
      previousSymbol == null || !sameSymbol(previousSymbol, nextSymbol);
    if (!providerChanged) return;

    const cellSymbol = workspaceState.cells.find((c) => c.id === cellId)?.symbol;
    if (!cellSymbol || sameSymbol(cellSymbol, nextSymbol)) return;

    pendingSymbolReportRef.current = true;
    workspaceDispatch({
      type: "SET_CELL_SYMBOL",
      id: cellId,
      symbol: nextSymbol,
    });
    // Symbol linking is last-change-wins. Copy the changed value into the
    // workspace model for sibling cells; their inward mirror below then
    // applies it to their own providers exactly once. The providerChanged
    // check is essential: a sibling receiving that workspace update must not
    // mistake it for a local user edit and suppress its inward mirror.
    if (sync.symbol) {
      workspaceState.cells.forEach((cell) => {
        if (cell.id !== cellId) {
          workspaceDispatch({
            type: "SET_CELL_SYMBOL",
            id: cell.id,
            symbol: nextSymbol,
          });
        }
      });
    }
    // cellId is a dep on purpose: without it a cell whose id prop changes
    // keeps dispatching symbol updates for the OLD id (workspaceDispatch is
    // the stable useReducer dispatch).
  }, [state.symbol, cellId, workspaceDispatch, workspaceState.cells, sync.symbol]);

  useEffect(() => {
    const previousPeriod = previousPeriodRef.current;
    previousPeriodRef.current = state.period;
    const providerChanged = !samePeriod(previousPeriod, state.period);
    if (!providerChanged) return;

    const cellPeriod = workspaceState.cells.find((c) => c.id === cellId)?.period;
    if (cellPeriod && samePeriod(cellPeriod, state.period)) return;

    pendingPeriodReportRef.current = true;
    workspaceDispatch({
      type: "SET_CELL_PERIOD",
      id: cellId,
      period: state.period,
    });
    if (sync.period) {
      workspaceState.cells.forEach((cell) => {
        if (cell.id !== cellId) {
          workspaceDispatch({
            type: "SET_CELL_PERIOD",
            id: cell.id,
            period: state.period,
          });
        }
      });
    }
  }, [state.period, cellId, workspaceDispatch, workspaceState.cells, sync.period]);

  // Inward mirrors: apply workspace-model symbol/period changes caused by a
  // sibling cell. The pending-report guards only protect the originating cell
  // for the one commit in which its own outward dispatch has not rendered yet.
  useEffect(() => {
    if (!sync.symbol || !state.symbol) return;
    const cellSymbol = workspaceState.cells.find((c) => c.id === cellId)?.symbol;
    if (!cellSymbol) return;
    const matches =
      cellSymbol.ticker === state.symbol.ticker &&
      Object.is(cellSymbol.name, state.symbol.name) &&
      Object.is(cellSymbol.source, state.symbol.source) &&
      Object.is(cellSymbol.exchange, state.symbol.exchange) &&
      cellSymbol.pricePrecision === state.symbol.pricePrecision &&
      cellSymbol.volumePrecision === state.symbol.volumePrecision;
    if (matches) {
      pendingSymbolReportRef.current = false;
      return;
    }
    if (pendingSymbolReportRef.current) return;
    terminalDispatch({ type: "SET_SYMBOL", symbol: cellSymbol });
  }, [state.symbol, cellId, terminalDispatch, workspaceState.cells, sync.symbol]);

  useEffect(() => {
    if (!sync.period) return;
    const cellPeriod = workspaceState.cells.find((c) => c.id === cellId)?.period;
    if (!cellPeriod) return;
    const matches =
      cellPeriod.span === state.period.span && cellPeriod.type === state.period.type;
    if (matches) {
      pendingPeriodReportRef.current = false;
      return;
    }
    if (pendingPeriodReportRef.current) return;
    terminalDispatch({ type: "SET_PERIOD", period: cellPeriod });
  }, [state.period, cellId, terminalDispatch, workspaceState.cells, sync.period]);
}
