import { useCallback } from "react";
import { useKlinechartsUI } from "@/core/headless";
import { DRAWING_GROUP_ID } from "@/core/headless/provider/drawingOverlays";
import {
  getOverlaysScoped,
  overrideOverlayScoped,
} from "@/core/headless/utils/overlays";
import {
  buildObjectTreeDuplicateCreate,
  computeObjectTreeZOrderPatches,
  computeObjectTreeZOrderStepPatches,
} from "./model";
import {
  captureDrawingForClipboard,
  readDrawingClipboard,
  writeDrawingClipboard,
} from "@/features/chart/lib/drawing-clipboard";

/**
 * Lightweight undo-aware mutation operations over drawing-group overlays.
 *
 * This is the shared engine behind BOTH the object-tree panel (bulk,
 * multi-selection) and the single-object context menu / clipboard hotkeys.
 * It deliberately carries no tree-view state (no label subscriptions, no
 * polling ticks) so chrome surfaces like the context menu can mount it
 * without paying for the tree's metadata tracking.
 *
 * Every mutation is scoped to the drawing-tools group (klinecharts v10
 * ignores groupId when an id filter is set, so unscoped writes could hit
 * foreign overlays on an id collision) and recorded as ONE undoable batch
 * with exact before/after captures.
 */

export type ObjectZOrderDirection = "front" | "back" | "forward" | "backward";

export interface ObjectFlagPatch {
  id: string;
  visible?: boolean;
  lock?: boolean;
  zLevel?: number;
}

interface OverlayOperationSource {
  id: string;
  name: string;
  paneId?: string;
  points?: unknown;
  styles?: unknown;
  extendData?: unknown;
  lock?: boolean;
  visible?: boolean;
  mode?: unknown;
  zLevel?: number;
}

export interface UseObjectOperationsReturn {
  /**
   * Batch visibility/lock/zLevel patches recorded as ONE undoable
   * `overlays_style_patched` action carrying exact before/after flags.
   * Entries already in the target state are dropped, so repeated gestures do
   * not pile up empty history. Returns the number actually changed.
   */
  applyObjectFlagPatches: (patches: readonly ObjectFlagPatch[]) => number;
  setObjectsVisible: (ids: readonly string[], visible: boolean) => number;
  setObjectsLocked: (ids: readonly string[], locked: boolean) => number;
  /**
   * Duplicate drawing objects in place. Each copy is an exact clone (points,
   * styles, extendData including the object-tree label, lock/visible/mode)
   * created on the same pane and stacked on top; no geometry offset is
   * invented. The whole batch is ONE undoable `overlays_added` action.
   * Returns the ids of the created copies in input order.
   */
  duplicateObjects: (ids: readonly string[]) => string[];
  /**
   * Copy drawing objects into the session clipboard (frozen deep-cloned
   * snapshots; no live references). Returns the number actually captured —
   * objects missing a usable template/pane are skipped. A copy of zero
   * objects leaves the previous clipboard untouched.
   */
  copyObjects: (ids: readonly string[]) => number;
  /**
   * Paste the session clipboard onto this chart. Each entry becomes an exact
   * clone on its original pane, recorded as ONE undoable `overlays_added`
   * batch. Returns the created overlay ids, empty when the clipboard is
   * empty or nothing could be created.
   */
  pasteObjects: () => string[];
  /**
   * Reorder objects in their pane. `front`/`back` jump past every non-target
   * overlay; `forward`/`backward` cross exactly one stacking position (see
   * computeObjectTreeZOrderStepPatches for the honest step semantics).
   * Everything is one undoable zLevel batch — no overlay is recreated.
   */
  reorderObjects: (ids: readonly string[], direction: ObjectZOrderDirection) => number;
  bringObjectsToFront: (ids: readonly string[]) => number;
  sendObjectsToBack: (ids: readonly string[]) => number;
  bringObjectsForward: (ids: readonly string[]) => number;
  sendObjectsBackward: (ids: readonly string[]) => number;
}

export function useObjectOperations(): UseObjectOperationsReturn {
  const { state, undoRedoListenerRef, refreshDrawingOverlays } = useKlinechartsUI();

  // Shared batch engine for visibility/lock/z-order patches. Entries whose
  // values already match are dropped, so the recorded undo action contains
  // only real changes — a repeated bulk-hide does not pile up empty history.
  const applyObjectFlagPatches = useCallback(
    (patches: readonly ObjectFlagPatch[]): number => {
      const chart = state.chart;
      if (!chart || patches.length === 0) return 0;
      const entries: {
        id: string;
        before: Record<string, unknown>;
        after: Record<string, unknown>;
      }[] = [];

      for (const patch of patches) {
        const target = getOverlaysScoped<OverlayOperationSource & { groupId?: string }>(
          chart,
          { id: patch.id, groupId: DRAWING_GROUP_ID },
        )[0];
        if (!target) continue;
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        const overridePayload: Record<string, unknown> = {};
        if (patch.visible !== undefined && patch.visible !== (target.visible !== false)) {
          before.visible = target.visible !== false;
          after.visible = patch.visible;
          overridePayload.visible = patch.visible;
        }
        if (patch.lock !== undefined && patch.lock !== !!target.lock) {
          before.lock = !!target.lock;
          after.lock = patch.lock;
          overridePayload.lock = patch.lock;
        }
        if (
          patch.zLevel !== undefined &&
          typeof target.zLevel === "number" &&
          patch.zLevel !== target.zLevel
        ) {
          before.zLevel = target.zLevel;
          after.zLevel = patch.zLevel;
          overridePayload.zLevel = patch.zLevel;
        }
        if (Object.keys(overridePayload).length === 0) continue;
        if (
          overrideOverlayScoped(chart, {
            id: patch.id,
            groupId: DRAWING_GROUP_ID,
            ...overridePayload,
          })
        ) {
          entries.push({ id: patch.id, before, after });
        }
      }

      if (entries.length === 0) {
        refreshDrawingOverlays();
        return 0;
      }
      undoRedoListenerRef.current?.({
        type: "overlays_style_patched",
        data: { overlays: entries },
      });
      refreshDrawingOverlays();
      return entries.length;
    },
    [state.chart, undoRedoListenerRef, refreshDrawingOverlays],
  );

  const setObjectsVisible = useCallback(
    (ids: readonly string[], visible: boolean): number =>
      applyObjectFlagPatches([...new Set(ids)].map((id) => ({ id, visible }))),
    [applyObjectFlagPatches],
  );

  const setObjectsLocked = useCallback(
    (ids: readonly string[], locked: boolean): number =>
      applyObjectFlagPatches([...new Set(ids)].map((id) => ({ id, lock: locked }))),
    [applyObjectFlagPatches],
  );

  const duplicateObjects = useCallback(
    (ids: readonly string[]): string[] => {
      const chart = state.chart;
      if (!chart) return [];
      const created: { id: string; overlayData: Record<string, unknown> }[] = [];
      for (const id of [...new Set(ids)]) {
        const target = getOverlaysScoped<OverlayOperationSource & { groupId?: string }>(
          chart,
          { id, groupId: DRAWING_GROUP_ID },
        )[0];
        if (!target) continue;
        const create = buildObjectTreeDuplicateCreate(target);
        if (!create) continue;
        const newId = chart.createOverlay({
          ...create,
          groupId: DRAWING_GROUP_ID,
        } as Parameters<typeof chart.createOverlay>[0]);
        if (typeof newId === "string") {
          created.push({ id: newId, overlayData: create });
        }
      }
      if (created.length === 0) {
        refreshDrawingOverlays();
        return [];
      }
      // One batch undo entry: a single Ctrl+Z removes every copy made by this
      // gesture, mirroring how removals restore as one step.
      undoRedoListenerRef.current?.({
        type: "overlays_added",
        data: { overlays: created },
      });
      refreshDrawingOverlays();
      return created.map((entry) => entry.id);
    },
    [state.chart, undoRedoListenerRef, refreshDrawingOverlays],
  );

  const copyObjects = useCallback(
    (ids: readonly string[]): number => {
      const chart = state.chart;
      if (!chart) return 0;
      const entries: Record<string, unknown>[] = [];
      for (const id of [...new Set(ids)]) {
        const target = getOverlaysScoped<OverlayOperationSource & { groupId?: string }>(
          chart,
          { id, groupId: DRAWING_GROUP_ID },
        )[0];
        if (!target) continue;
        const entry = captureDrawingForClipboard(target);
        if (entry) entries.push(entry);
      }
      // A copy gesture that captured nothing must not wipe a previous
      // clipboard — the user may have mis-clicked an uncopyable object.
      if (entries.length === 0) return 0;
      writeDrawingClipboard(entries);
      return entries.length;
    },
    [state.chart],
  );

  const pasteObjects = useCallback((): string[] => {
    const chart = state.chart;
    if (!chart) return [];
    // Fresh clones per paste: the same clipboard can be pasted repeatedly
    // (and into several workspace cells) without the copies ever sharing
    // mutable point/style data with each other or the stored snapshot.
    const entries = readDrawingClipboard();
    if (entries.length === 0) return [];
    const created: { id: string; overlayData: Record<string, unknown> }[] = [];
    for (const entry of entries) {
      const newId = chart.createOverlay({
        ...entry,
        groupId: DRAWING_GROUP_ID,
      } as Parameters<typeof chart.createOverlay>[0]);
      if (typeof newId === "string") {
        created.push({ id: newId, overlayData: entry });
      }
    }
    if (created.length === 0) {
      refreshDrawingOverlays();
      return [];
    }
    // Same one-batch undo contract as duplicateObjects: one Ctrl+Z removes
    // every drawing this paste created.
    undoRedoListenerRef.current?.({
      type: "overlays_added",
      data: { overlays: created },
    });
    refreshDrawingOverlays();
    return created.map((entry) => entry.id);
  }, [state.chart, undoRedoListenerRef, refreshDrawingOverlays]);

  const reorderObjects = useCallback(
    (ids: readonly string[], direction: ObjectZOrderDirection): number => {
      const chart = state.chart;
      if (!chart) return 0;
      const targetIds = [...new Set(ids)];
      if (targetIds.length === 0) return 0;
      // Stacking competes against EVERY overlay in the pane (order lines,
      // alert lines included), not just drawings — the boundary must be read
      // from the unfiltered list. Only the targets themselves are overridden,
      // and those are scoped to the drawing group inside applyObjectFlagPatches.
      const all = (chart.getOverlays() ?? []) as unknown as {
        id: string;
        paneId: string;
        zLevel: number;
      }[];
      const zOrdered = all.filter((overlay) => typeof overlay.zLevel === "number");
      const patches =
        direction === "front" || direction === "back"
          ? computeObjectTreeZOrderPatches(zOrdered, targetIds, direction)
          : computeObjectTreeZOrderStepPatches(zOrdered, targetIds, direction);
      if (patches.length === 0) return 0;
      return applyObjectFlagPatches(patches);
    },
    [state.chart, applyObjectFlagPatches],
  );

  const bringObjectsToFront = useCallback(
    (ids: readonly string[]): number => reorderObjects(ids, "front"),
    [reorderObjects],
  );

  const sendObjectsToBack = useCallback(
    (ids: readonly string[]): number => reorderObjects(ids, "back"),
    [reorderObjects],
  );

  const bringObjectsForward = useCallback(
    (ids: readonly string[]): number => reorderObjects(ids, "forward"),
    [reorderObjects],
  );

  const sendObjectsBackward = useCallback(
    (ids: readonly string[]): number => reorderObjects(ids, "backward"),
    [reorderObjects],
  );

  return {
    applyObjectFlagPatches,
    setObjectsVisible,
    setObjectsLocked,
    duplicateObjects,
    copyObjects,
    pasteObjects,
    reorderObjects,
    bringObjectsToFront,
    sendObjectsToBack,
    bringObjectsForward,
    sendObjectsBackward,
  };
}
