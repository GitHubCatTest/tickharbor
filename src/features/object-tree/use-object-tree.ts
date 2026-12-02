import { useCallback, useEffect, useMemo, useState } from "react";
import type { Chart } from "klinecharts";
import { useDrawingTools, useKlinechartsUI } from "@/core/headless";
import { DRAWING_GROUP_ID } from "@/core/headless/provider/drawingOverlays";
import {
  getOverlaysScoped,
  overrideOverlayScoped,
  removeOverlayScoped,
} from "@/core/headless/utils/overlays";
import {
  buildObjectTreeGroups,
  writeObjectTreeLabel,
  type ObjectTreeGroup,
} from "./model";


// Object-tree metadata does not affect visibility/lock and therefore cannot be
// diffed by the provider's drawing snapshot without making the core aware of a
// feature-specific extendData namespace. This tiny per-chart notification bus
// keeps simultaneous useObjectTree instances synchronized while remaining
// scoped to this feature.
type ObjectTreeLabelListener = (chart: Chart) => void;
const objectTreeLabelListeners = new Set<ObjectTreeLabelListener>();

function publishObjectTreeLabelChange(chart: Chart): void {
  for (const listener of objectTreeLabelListeners) listener(chart);
}

function subscribeObjectTreeLabelChanges(
  chart: Chart | null,
  listener: () => void,
): () => void {
  if (!chart) return () => {};
  const wrapped: ObjectTreeLabelListener = (changedChart) => {
    if (changedChart === chart) listener();
  };
  objectTreeLabelListeners.add(wrapped);
  return () => {
    objectTreeLabelListeners.delete(wrapped);
  };
}

export interface UseObjectTreeOptions {
  /** Optional localized/custom overlay type formatter (integration seam). */
  formatTypeLabel?: (overlayName: string) => string;
  /** Optional localized/custom category formatter (integration seam). */
  formatCategoryLabel?: (categoryKey: string) => string;
}

export interface UseObjectTreeReturn {
  groups: ObjectTreeGroup[];
  totalCount: number;
  visibleCount: number;
  hiddenCount: number;
  lockedCount: number;
  symbolTicker?: string;
  setObjectVisible: (id: string, visible: boolean) => void;
  setObjectLocked: (id: string, locked: boolean) => void;
  /** Returns false when the object is missing or its existing extendData cannot safely hold a label. */
  renameObject: (id: string, label: string) => boolean;
  /** Returns whether the object existed in the drawing-tools group and was removed. */
  removeObject: (id: string) => boolean;
  /**
   * Batch removal recorded as ONE `overlays_removed` undo action. This is the
   * same payload shape used by the drawing toolbar's clear-all path, so one
   * Ctrl+Z restores the complete object set instead of replaying N row deletes.
   */
  removeObjects: (ids: readonly string[]) => number;
  /** Remove every currently visible drawing object. Hidden objects are left untouched. */
  clearVisibleObjects: () => number;
}

interface OverlaySnapshotSource {
  id: string;
  name: string;
  points?: unknown;
  styles?: unknown;
  extendData?: unknown;
  lock?: boolean;
  visible?: boolean;
  mode?: unknown;
}

function snapshotOverlayForUndo(overlay: OverlaySnapshotSource) {
  return {
    name: overlay.name,
    id: overlay.id,
    points: overlay.points,
    styles: overlay.styles,
    extendData: overlay.extendData,
    lock: overlay.lock,
    visible: overlay.visible,
    mode: overlay.mode,
  };
}

/**
 * Connected object-tree state for the current `KlinechartsUIProvider` chart.
 *
 * The reactive object list is the provider-owned drawing snapshot already used
 * by `useDrawingTools`; this hook only enriches those rows with each live
 * overlay's extendData for display labels. klinecharts v10 has no overlay
 * add/remove/change event, so direct external extendData edits do not invalidate
 * that snapshot. All object-tree writes go through this hook and refresh the
 * shared snapshot immediately.
 *
 * Rename seam: klinecharts' `name` is the overlay template/type, not a display
 * title. Labels are therefore stored in the documented arbitrary `extendData`
 * channel under a namespaced key. The payload is included in TickHarbor's
 * existing drawing undo snapshots and layout serialization.
 *
 * Sources:
 * - https://klinecharts.com/en-US/api/instance/overrideOverlay (lock, visible,
 *   extendData are overrideable overlay attributes)
 * - https://klinecharts.com/en-US/guide/overlay (name identifies a registered
 *   overlay template; grouped overlays are managed with groupId filters)
 */
export function useObjectTree(
  options: UseObjectTreeOptions = {},
): UseObjectTreeReturn {
  const {
    state,
    undoRedoListenerRef,
    refreshDrawingOverlays,
  } = useKlinechartsUI();
  const drawingTools = useDrawingTools();
  // Labels live inside extendData, which the provider snapshot deliberately does
  // not diff. Renames made through any instance of this hook publish a feature-
  // scoped revision; structural and visibility/lock changes still arrive through
  // the shared snapshot.
  const [labelRevision, setLabelRevision] = useState(0);

  useEffect(
    () =>
      subscribeObjectTreeLabelChanges(state.chart, () =>
        setLabelRevision((revision) => revision + 1),
      ),
    [state.chart],
  );

  // The provider poller refreshes on chart creation and then once per second.
  // Force one scoped read when this consumer mounts/switches chart so the dock
  // does not render a stale empty tree for the first polling interval.
  useEffect(() => {
    refreshDrawingOverlays();
  }, [state.chart, refreshDrawingOverlays]);

  const groups = useMemo(() => {
    void labelRevision;
    const liveOverlays = state.chart?.getOverlays({ groupId: DRAWING_GROUP_ID }) ?? [];
    const liveById = new Map(liveOverlays.map((overlay) => [overlay.id, overlay]));
    const overlays = drawingTools.overlays.map((overlay) => ({
      ...overlay,
      extendData: liveById.get(overlay.id)?.extendData,
    }));
    return buildObjectTreeGroups(overlays, {
      formatTypeLabel: options.formatTypeLabel,
      formatCategoryLabel: options.formatCategoryLabel,
    });
  }, [
    drawingTools.overlays,
    state.chart,
    labelRevision,
    options.formatTypeLabel,
    options.formatCategoryLabel,
  ]);

  const counts = useMemo(() => {
    let totalCount = 0;
    let visibleCount = 0;
    let lockedCount = 0;
    for (const group of groups) {
      totalCount += group.totalCount;
      visibleCount += group.visibleCount;
      lockedCount += group.lockedCount;
    }
    return {
      totalCount,
      visibleCount,
      hiddenCount: totalCount - visibleCount,
      lockedCount,
    };
  }, [groups]);

  const renameObject = useCallback(
    (id: string, label: string): boolean => {
      const chart = state.chart;
      if (!chart) return false;
      const target = getOverlaysScoped<OverlaySnapshotSource & { groupId?: string }>(
        chart,
        { id, groupId: DRAWING_GROUP_ID },
      )[0];
      if (!target) {
        refreshDrawingOverlays();
        return false;
      }

      const write = writeObjectTreeLabel(target.extendData, label);
      if (!write.supported) return false;
      if (write.changed) {
        // Scoped helper is required because klinecharts v10's id filter
        // short-circuits groupId; never merge drawing metadata into a foreign
        // overlay that happens to collide on id.
        overrideOverlayScoped(chart, {
          id,
          groupId: DRAWING_GROUP_ID,
          extendData: write.extendData,
        });
      }
      refreshDrawingOverlays();
      publishObjectTreeLabelChange(chart);
      return true;
    },
    [state.chart, refreshDrawingOverlays],
  );

  const removeObjects = useCallback(
    (ids: readonly string[]): number => {
      const chart = state.chart;
      if (!chart) return 0;
      const uniqueIds = [...new Set(ids)];
      const snapshots: ReturnType<typeof snapshotOverlayForUndo>[] = [];

      for (const id of uniqueIds) {
        const target = getOverlaysScoped<OverlaySnapshotSource & { groupId?: string }>(
          chart,
          { id, groupId: DRAWING_GROUP_ID },
        )[0];
        if (target) snapshots.push(snapshotOverlayForUndo(target));
      }

      if (snapshots.length === 0) {
        refreshDrawingOverlays();
        return 0;
      }

      undoRedoListenerRef.current?.({
        type: "overlays_removed",
        data: { overlays: snapshots },
      });

      let removed = 0;
      for (const snapshot of snapshots) {
        if (
          removeOverlayScoped(chart, {
            id: snapshot.id,
            groupId: DRAWING_GROUP_ID,
          })
        ) {
          removed += 1;
        }
      }
      refreshDrawingOverlays();
      return removed;
    },
    [state.chart, undoRedoListenerRef, refreshDrawingOverlays],
  );

  const removeObject = useCallback(
    (id: string): boolean => {
      const chart = state.chart;
      if (!chart) return false;
      const exists =
        getOverlaysScoped(chart, { id, groupId: DRAWING_GROUP_ID }).length > 0;
      if (!exists) {
        refreshDrawingOverlays();
        return false;
      }
      // Single-row deletes use the drawing hook's canonical undo-aware removal
      // path. The batch implementation below exists only because clear-visible
      // must restore as one undo step.
      drawingTools.removeDrawing(id);
      return true;
    },
    [state.chart, drawingTools.removeDrawing, refreshDrawingOverlays],
  );

  const clearVisibleObjects = useCallback((): number => {
    const chart = state.chart;
    if (!chart) return 0;
    // Read live state at invocation time rather than the last rendered tree:
    // visibility changes are applied synchronously to klinecharts before React
    // commits the refreshed snapshot.
    const ids = (chart.getOverlays({ groupId: DRAWING_GROUP_ID }) ?? [])
      .filter((overlay) => overlay.visible !== false)
      .map((overlay) => overlay.id);
    return removeObjects(ids);
  }, [state.chart, removeObjects]);

  return {
    groups,
    totalCount: counts.totalCount,
    visibleCount: counts.visibleCount,
    hiddenCount: counts.hiddenCount,
    lockedCount: counts.lockedCount,
    symbolTicker: state.symbol?.ticker,
    setObjectVisible: drawingTools.setDrawingVisible,
    setObjectLocked: drawingTools.setDrawingLocked,
    renameObject,
    removeObject,
    removeObjects,
    clearVisibleObjects,
  };
}
