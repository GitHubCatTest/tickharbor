import { useEffect } from "react";
import type { OverlayMode } from "klinecharts";
import { useKlinechartsUI } from "@/core/headless";
import { DRAWING_GROUP_ID } from "@/core/headless/provider/drawingOverlays";
import { serializeChartDrawings } from "@/core/headless/provider/layouts";
import { registerLiveDrawingCollector } from "@/core/headless/utils/liveDrawingRegistry";
import {
  clearPendingSharedDrawings,
  peekPendingSharedDrawings,
} from "./live-drawings";

/**
 * Owns the exact synchronous live-drawing handoff used by share links.
 *
 * Registration lets the synchronous share-link builder serialize the current
 * chart at click time. Restoration consumes only a context-matching one-shot
 * handoff after the chart has data, so a share cannot resurrect drawings onto
 * the wrong symbol/period or have them wiped by the initial resetData load.
 */
export function useSharedDrawingHandoff(): void {
  const { state, refreshDrawingOverlays } = useKlinechartsUI();
  const ticker = state.symbol?.ticker;
  const source = typeof state.symbol?.source === "string" ? state.symbol.source : undefined;
  const period = state.period;

  useEffect(() => {
    const chart = state.chart;
    if (!chart || !ticker || !period) return;
    return registerLiveDrawingCollector(
      { ticker, source, period },
      () => serializeChartDrawings(chart),
    );
  }, [state.chart, ticker, source, period]);

  useEffect(() => {
    const chart = state.chart;
    if (!chart || !ticker || !period || state.isLoading) return;
    let dataLength = 0;
    try {
      dataLength = chart.getDataList().length;
    } catch {
      return;
    }
    if (dataLength === 0) return;

    const drawings = peekPendingSharedDrawings({ ticker, source, period });
    if (!drawings) return;

    try {
      chart.removeOverlay({ groupId: DRAWING_GROUP_ID });
      for (const drawing of drawings) {
        chart.createOverlay({
          name: drawing.name,
          points: drawing.points,
          styles: drawing.styles as never,
          extendData: drawing.extendData as never,
          groupId: DRAWING_GROUP_ID,
          ...(drawing.lock !== undefined ? { lock: drawing.lock } : {}),
          ...(drawing.visible !== undefined ? { visible: drawing.visible } : {}),
          ...(drawing.mode !== undefined ? { mode: drawing.mode as OverlayMode } : {}),
          ...(drawing.paneId !== undefined ? { paneId: drawing.paneId } : {}),
          ...(drawing.zLevel !== undefined ? { zLevel: drawing.zLevel } : {}),
        });
      }
    } catch {
      // Validated portable drawings should instantiate, but a handoff must
      // never become a retry loop that duplicates partially restored overlays.
    } finally {
      clearPendingSharedDrawings();
      refreshDrawingOverlays();
    }
  }, [state.chart, state.isLoading, ticker, source, period, refreshDrawingOverlays]);
}
