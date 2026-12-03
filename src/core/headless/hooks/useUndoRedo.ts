import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { Chart, OverlayMode } from "klinecharts";
import { useKlinechartsUI, useKlinechartsUIDispatch } from "../provider/ChartTerminalContext";
import {
  getOverlaysScoped,
  overrideOverlayScoped,
  removeOverlayScoped,
} from "../utils/overlays";
import {
  cloneOverlayDataValue,
  registerOverlayExtendDataUndoRecorder,
  type OverlayExtendDataPatch,
} from "../overlays/overlayEditUndo";
import type {
  UndoRedoAction,
  UndoRedoInstance,
  UndoRedoListener,
} from "../provider/types";

// The action types live in provider/types.ts (the provider-owned undo/redo
// store is typed in terms of them) and are re-exported here for the public API.
export type { UndoRedoAction, UndoRedoActionType } from "../provider/types";

export interface UseUndoRedoReturn {
  /** Whether there are actions to undo */
  canUndo: boolean;
  /** Whether there are actions to redo */
  canRedo: boolean;
  /** Undo the last action */
  undo: () => void;
  /** Redo the last undone action */
  redo: () => void;
  /** Push a new action onto the undo stack (clears redo stack) */
  pushAction: (action: UndoRedoAction) => void;
  /** Clear all undo/redo history */
  clear: () => void;
}

const DRAWING_GROUP_ID = "drawing_tools";

interface OverlayStyleSnapshot {
  /**
   * Presence-checked at apply time (`in` operator): style patches always
   * carry the key (possibly null), while visibility/lock/z-order patches omit
   * it entirely so undoing them never rewrites the overlay's styles.
   */
  styles?: unknown;
  mode?: OverlayMode;
  /** Optional visibility capture for flag patches (bulk hide/show). */
  visible?: boolean;
  /** Optional lock capture for flag patches (bulk lock/unlock). */
  lock?: boolean;
  /** Optional stacking capture for z-order patches (bring front/send back). */
  zLevel?: number;
}

interface OverlayStylePatchEntry {
  id: string;
  before: OverlayStyleSnapshot;
  after: OverlayStyleSnapshot;
}

function cloneStyleValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneStyleValue(item)) as T;
  if (typeof value === "object" && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, cloneStyleValue(child)]),
    ) as T;
  }
  return value;
}

/**
 * Restore a style snapshot by replacing the overlay's style object, then use a
 * scoped override as the chart-store update signal. klinecharts merges style
 * patches and cannot clear old keys through the public API, so replacement is
 * necessary for exact undo semantics; an empty object is the semantic equivalent
 * of the initial null style override.
 */
export function applyOverlayStyleSnapshotForUndo(
  chart: Chart,
  id: string,
  snapshot: OverlayStyleSnapshot,
): boolean {
  const target = getOverlaysScoped<{ id: string; groupId?: string; styles?: unknown; mode?: OverlayMode }>(
    chart,
    { id, groupId: DRAWING_GROUP_ID },
  )[0];
  if (!target) return false;
  // Style patches always carry the `styles` key (null when the overlay had no
  // custom styles). Flag/z-order patches omit it, and their undo must not
  // wipe the overlay's styles — only replace when the key is present.
  if ("styles" in snapshot) {
    target.styles = cloneStyleValue(snapshot.styles ?? {});
  }
  return overrideOverlayScoped(chart, {
    id,
    groupId: DRAWING_GROUP_ID,
    mode: snapshot.mode ?? target.mode ?? "normal",
    ...(snapshot.visible !== undefined ? { visible: snapshot.visible } : {}),
    ...(snapshot.lock !== undefined ? { lock: snapshot.lock } : {}),
    ...(snapshot.zLevel !== undefined ? { zLevel: snapshot.zLevel } : {}),
  });
}

/**
 * Restore an exact extendData snapshot. klinecharts' override API merges plain
 * objects recursively, so replacing the live value first is required to drop
 * keys absent from the snapshot; the scoped override then serves as the chart
 * store update signal and never leaks outside the drawing group.
 */
export function applyOverlayExtendDataSnapshotForUndo(
  chart: Chart,
  id: string,
  extendData: unknown,
): boolean {
  const target = getOverlaysScoped<{
    id: string;
    groupId?: string;
    extendData?: unknown;
  }>(chart, { id, groupId: DRAWING_GROUP_ID })[0];
  if (!target) return false;
  target.extendData = cloneOverlayDataValue(extendData);
  return overrideOverlayScoped(chart, {
    id,
    groupId: DRAWING_GROUP_ID,
    extendData: cloneOverlayDataValue(extendData),
  });
}

/**
 * Headless hook for undo/redo of drawing overlays and indicator toggles.
 *
 * The history is owned by the provider (`undoRedoStoreRef`), so every instance
 * mounted under one provider shares the same stacks — instance #2 used to keep
 * its own empty copy forever, because only the owning instance receives
 * recorded actions and the hotkeys.
 *
 * Keyboard shortcuts (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z) are wired once by the
 * provider and drive the owning instance.
 */
export function useUndoRedo(): UseUndoRedoReturn {
  const { state, dispatch } = useKlinechartsUI();
  const { undoRedoListenerRef, undoRedoInstancesRef, undoRedoStoreRef } =
    useKlinechartsUIDispatch();
  const store = undoRedoStoreRef.current;
  const undoStack = useSyncExternalStore(
    store.subscribe,
    store.getUndoStack,
    store.getUndoStack,
  );
  const redoStack = useSyncExternalStore(
    store.subscribe,
    store.getRedoStack,
    store.getRedoStack,
  );

  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;

  const pushAction = useCallback(
    (action: UndoRedoAction) => {
      store.pushAction(action);
    },
    [store],
  );

  // NOTE: provider-listener registration lives further down — it needs
  // undo/redo to exist first.

  const clear = useCallback(() => {
    store.clear();
  }, [store]);

  const undo = useCallback(() => {
    if (!state.chart) return;
    // Guard re-entry (shared with every instance) so rapid key auto-repeat
    // within one frame cannot pop the same action twice.
    if (!store.beginProcessing()) return;
    const action = store.popUndo();
    if (!action) {
      store.endProcessing();
      return;
    }

    try {
      switch (action.type) {
        case "overlay_added": {
          // Remove the overlay that was added — scoped to the drawing group:
          // klinecharts v10 ignores groupId when id is set, so a bare {id}
          // could delete a foreign overlay on an id collision.
          const { id, overlayData } = action.data;
          removeOverlayScoped(state.chart, { id, groupId: DRAWING_GROUP_ID });
          store.appendRedo({
            type: "overlay_added",
            data: { id, overlayData },
          });
          break;
        }
        case "overlays_added": {
          // Undo of a batch creation (duplicate): remove every created copy.
          // Scoped removals — see overlay_added above.
          const { overlays } = action.data as {
            overlays: Array<{ id?: unknown; overlayData: Record<string, unknown> }>;
          };
          for (const entry of overlays) {
            if (typeof entry.id !== "string") continue;
            removeOverlayScoped(state.chart, { id: entry.id, groupId: DRAWING_GROUP_ID });
          }
          store.appendRedo({
            type: "overlays_added",
            data: { overlays },
          });
          break;
        }
        case "overlays_removed": {
          // Restore all overlays that were removed
          const { overlays } = action.data;
          // Zip in the loop: createOverlay returns null when the overlay
          // template is not registered, and the previous map-by-index put
          // undefined ids into the redo payload — redo then called
          // removeOverlay({ id: undefined }), an empty filter that matches
          // EVERY overlay in the chart (including alert/order lines).
          const restored: Array<Record<string, unknown> & { id: string }> = [];
          for (const overlay of overlays) {
            const newId = state.chart.createOverlay({
              ...overlay,
              groupId: DRAWING_GROUP_ID,
            });
            if (typeof newId === "string") {
              restored.push({ ...overlay, id: newId });
            }
          }
          store.appendRedo({
            type: "overlays_removed",
            data: { overlays: restored },
          });
          break;
        }
        case "overlays_style_patched": {
          const { overlays } = action.data as { overlays: OverlayStylePatchEntry[] };
          for (const entry of overlays) {
            applyOverlayStyleSnapshotForUndo(state.chart!, entry.id, entry.before);
          }
          store.appendRedo({
            type: "overlays_style_patched",
            data: { overlays },
          });
          break;
        }
        case "overlays_data_patched": {
          const { overlays } = action.data as { overlays: OverlayExtendDataPatch[] };
          for (const entry of overlays) {
            applyOverlayExtendDataSnapshotForUndo(state.chart!, entry.id, entry.before);
          }
          store.appendRedo({
            type: "overlays_data_patched",
            data: { overlays },
          });
          break;
        }
        case "indicator_toggled": {
          const { name, wasActive, isMain, paneId, yAxisId, calcParams, visible, styles } = action.data;
          const id = isMain ? `main_${name}` : `sub_${name}`;
          if (wasActive) {
            // It was active before, so re-add it (preserving its axis binding).
            if (isMain) {
              state.chart.createIndicator(
                {
                  name,
                  id,
                  paneId: "candle_pane",
                  ...(yAxisId ? { yAxisId } : {}),
                  ...(calcParams ? { calcParams } : {}),
                  ...(styles ? { styles } : {}),
                  ...(visible === false ? { visible: false } : {}),
                },
                true,
              );
              dispatch({
                type: "SET_MAIN_INDICATORS",
                indicators: [...state.mainIndicators, name],
              });
            } else {
              state.chart.createIndicator(
                {
                  name,
                  id,
                  ...(yAxisId ? { yAxisId } : {}),
                  ...(calcParams ? { calcParams } : {}),
                  ...(styles ? { styles } : {}),
                  ...(visible === false ? { visible: false } : {}),
                },
                false,
              );
              const newPaneId =
                state.chart.getIndicators({ id })?.[0]?.paneId ?? "";
              dispatch({
                type: "SET_SUB_INDICATORS",
                indicators: {
                  ...state.subIndicators,
                  [name]: newPaneId,
                },
              });
            }
            if (yAxisId) {
              dispatch({
                type: "SET_INDICATOR_AXES",
                axes: { ...state.indicatorAxes, [id]: yAxisId },
              });
            }
            if (visible === false) {
              // Mirror the restored hidden state into the sparse visibility
              // map so isIndicatorVisible agrees with the chart.
              dispatch({
                type: "SET_INDICATOR_VISIBILITY",
                visibility: { ...state.indicatorVisibility, [id]: false },
              });
            }
          } else {
            // It was not active before, so remove it
            state.chart.removeIndicator({ id });
            if (isMain) {
              dispatch({
                type: "SET_MAIN_INDICATORS",
                indicators: state.mainIndicators.filter(
                  (n) => n !== name,
                ),
              });
            } else {
              const newSub = { ...state.subIndicators };
              delete newSub[name];
              dispatch({
                type: "SET_SUB_INDICATORS",
                indicators: newSub,
              });
            }
            if (state.indicatorAxes[id]) {
              const nextAxes = { ...state.indicatorAxes };
              delete nextAxes[id];
              dispatch({ type: "SET_INDICATOR_AXES", axes: nextAxes });
            }
            if (id in state.indicatorVisibility) {
              // Mirror removeMain/removeSubIndicator: the re-add path above
              // can write [id]: false into the sparse map; drop it on remove
              // so a later fresh add starts clean.
              const nextVisibility = { ...state.indicatorVisibility };
              delete nextVisibility[id];
              dispatch({
                type: "SET_INDICATOR_VISIBILITY",
                visibility: nextVisibility,
              });
            }
          }
          store.appendRedo({
            type: "indicator_toggled",
            data: {
              name,
              wasActive: !wasActive,
              isMain,
              paneId,
              yAxisId,
              calcParams,
              visible,
              styles,
            },
          });
          break;
        }
      }
    } finally {
      // One notification for the whole batch (pop + push), so subscribers
      // never render an intermediate state.
      store.endProcessing();
      store.notify();
    }
  }, [state.chart, state.mainIndicators, state.subIndicators, state.indicatorAxes, state.indicatorVisibility, dispatch, store]);

  const redo = useCallback(() => {
    if (!state.chart) return;
    // Guard re-entry (see undo for rationale).
    if (!store.beginProcessing()) return;
    const action = store.popRedo();
    if (!action) {
      store.endProcessing();
      return;
    }

    try {
      switch (action.type) {
        case "overlay_added": {
          // Re-create the overlay
          const { overlayData } = action.data;
          const newId = state.chart.createOverlay({
            ...overlayData,
            groupId: DRAWING_GROUP_ID,
          });
          store.appendUndo({
            type: "overlay_added",
            data: {
              id: typeof newId === "string" ? newId : action.data.id,
              overlayData,
            },
          });
          break;
        }
        case "overlays_added": {
          // Redo of a batch creation: re-create every copy from its captured
          // payload. Ids are re-minted by klinecharts, so the undo payload is
          // rewritten with the new ids — the same zip-in-the-loop discipline
          // as overlays_removed, otherwise a second undo would target dead ids.
          const { overlays } = action.data as {
            overlays: Array<{ id?: unknown; overlayData: Record<string, unknown> }>;
          };
          const recreated: Array<{ id: string; overlayData: Record<string, unknown> }> = [];
          for (const entry of overlays) {
            const newId = state.chart.createOverlay({
              ...entry.overlayData,
              groupId: DRAWING_GROUP_ID,
            } as Parameters<Chart["createOverlay"]>[0]);
            if (typeof newId === "string") {
              recreated.push({ id: newId, overlayData: entry.overlayData });
            }
          }
          store.appendUndo({
            type: "overlays_added",
            data: { overlays: recreated },
          });
          break;
        }
        case "overlays_removed": {
          // Remove all the restored overlays
          const { overlays } = action.data;
          const snapshotOverlays = overlays.map((o: any) => {
            const allOverlays = getOverlaysScoped<any>(state.chart!, {
              id: o.id,
              groupId: DRAWING_GROUP_ID,
            });
            const actual = allOverlays?.[0];
            return actual
              ? {
                  name: actual.name,
                  points: actual.points,
                  styles: actual.styles,
                  extendData: actual.extendData,
                  // Re-snapshot the flags too, so a second undo/redo cycle does
                  // not silently unlock/unhide the restored drawings.
                  lock: actual.lock,
                  visible: actual.visible,
                  mode: actual.mode,
                  // pane/stacking complete the capture — without them a redo
                  // after a z-order edit would resurrect the drawing on the
                  // candle pane at the default stacking position.
                  paneId: actual.paneId,
                  zLevel: actual.zLevel,
                }
              : o;
          });
          for (const overlay of overlays) {
            // Defense in depth: a payload entry without a valid id must never
            // reach removeOverlay — an empty filter matches every overlay.
            if (typeof (overlay as { id?: unknown }).id !== "string") continue;
            removeOverlayScoped(state.chart, {
              id: overlay.id,
              groupId: DRAWING_GROUP_ID,
            });
          }
          store.appendUndo({
            type: "overlays_removed",
            data: { overlays: snapshotOverlays },
          });
          break;
        }
        case "overlays_style_patched": {
          const { overlays } = action.data as { overlays: OverlayStylePatchEntry[] };
          for (const entry of overlays) {
            applyOverlayStyleSnapshotForUndo(state.chart!, entry.id, entry.after);
          }
          store.appendUndo({
            type: "overlays_style_patched",
            data: { overlays },
          });
          break;
        }
        case "overlays_data_patched": {
          const { overlays } = action.data as { overlays: OverlayExtendDataPatch[] };
          for (const entry of overlays) {
            applyOverlayExtendDataSnapshotForUndo(state.chart!, entry.id, entry.after);
          }
          store.appendUndo({
            type: "overlays_data_patched",
            data: { overlays },
          });
          break;
        }
        case "indicator_toggled": {
          const { name, wasActive, isMain, paneId, yAxisId, calcParams, visible, styles } = action.data;
          const id = isMain ? `main_${name}` : `sub_${name}`;
          if (wasActive) {
            if (isMain) {
              state.chart.createIndicator(
                {
                  name,
                  id,
                  paneId: "candle_pane",
                  ...(yAxisId ? { yAxisId } : {}),
                  ...(calcParams ? { calcParams } : {}),
                  ...(styles ? { styles } : {}),
                  ...(visible === false ? { visible: false } : {}),
                },
                true,
              );
              dispatch({
                type: "SET_MAIN_INDICATORS",
                indicators: [...state.mainIndicators, name],
              });
            } else {
              state.chart.createIndicator(
                {
                  name,
                  id,
                  ...(yAxisId ? { yAxisId } : {}),
                  ...(calcParams ? { calcParams } : {}),
                  ...(styles ? { styles } : {}),
                  ...(visible === false ? { visible: false } : {}),
                },
                false,
              );
              const newPaneId =
                state.chart.getIndicators({ id })?.[0]?.paneId ?? "";
              dispatch({
                type: "SET_SUB_INDICATORS",
                indicators: {
                  ...state.subIndicators,
                  [name]: newPaneId,
                },
              });
            }
            if (yAxisId) {
              dispatch({
                type: "SET_INDICATOR_AXES",
                axes: { ...state.indicatorAxes, [id]: yAxisId },
              });
            }
            if (visible === false) {
              // Mirror the restored hidden state into the sparse visibility
              // map so isIndicatorVisible agrees with the chart.
              dispatch({
                type: "SET_INDICATOR_VISIBILITY",
                visibility: { ...state.indicatorVisibility, [id]: false },
              });
            }
          } else {
            state.chart.removeIndicator({ id });
            if (isMain) {
              dispatch({
                type: "SET_MAIN_INDICATORS",
                indicators: state.mainIndicators.filter(
                  (n) => n !== name,
                ),
              });
            } else {
              const newSub = { ...state.subIndicators };
              delete newSub[name];
              dispatch({
                type: "SET_SUB_INDICATORS",
                indicators: newSub,
              });
            }
            if (state.indicatorAxes[id]) {
              const nextAxes = { ...state.indicatorAxes };
              delete nextAxes[id];
              dispatch({ type: "SET_INDICATOR_AXES", axes: nextAxes });
            }
            if (id in state.indicatorVisibility) {
              // Mirror removeMain/removeSubIndicator: the re-add path above
              // can write [id]: false into the sparse map; drop it on remove
              // so a later fresh add starts clean.
              const nextVisibility = { ...state.indicatorVisibility };
              delete nextVisibility[id];
              dispatch({
                type: "SET_INDICATOR_VISIBILITY",
                visibility: nextVisibility,
              });
            }
          }
          store.appendUndo({
            type: "indicator_toggled",
            data: {
              name,
              wasActive: !wasActive,
              isMain,
              paneId,
              yAxisId,
              calcParams,
              visible,
              styles,
            },
          });
          break;
        }
      }
    } finally {
      // One notification for the whole batch (see undo).
      store.endProcessing();
      store.notify();
    }
  }, [state.chart, state.mainIndicators, state.subIndicators, state.indicatorAxes, state.indicatorVisibility, dispatch, store]);

  // Stable per-instance handle in the provider's registry. Fields are kept
  // current on every render so the registry always calls fresh closures.
  const instanceHandleRef = useRef<UndoRedoInstance | null>(null);
  if (instanceHandleRef.current === null) {
    instanceHandleRef.current = {
      pushAction: pushAction as unknown as UndoRedoListener,
      undo,
      redo,
    };
  }
  useEffect(() => {
    instanceHandleRef.current!.pushAction = pushAction as unknown as UndoRedoListener;
    instanceHandleRef.current!.undo = undo;
    instanceHandleRef.current!.redo = redo;
  });

  // Multi-instance ownership: the FIRST mounted instance claims the single-slot
  // provider listener (`undoRedoListenerRef`) and is the one the provider's
  // global hotkeys drive. The old registration was last-writer-wins — with two
  // instances mounted, one stack recorded actions while BOTH instances hijacked
  // Ctrl+Z (each driving its own stack: one keystroke, two undos), and any
  // instance unmounting nulled the shared ref, silently stopping recording for
  // the survivor. When the owner unmounts, the next instance in the registry is
  // promoted automatically. The registry is per-provider, so independent charts
  // each get their own owner.
  //
  // Ownership now only decides WHO answers; the history they all read and write
  // is the provider's shared store, so a non-owner instance still reports the
  // real canUndo/canRedo and undoes the real last action.
  useEffect(() => {
    const handle = instanceHandleRef.current!;
    const registry = undoRedoInstancesRef.current;
    registry.push(handle);
    const syncOwner = () => {
      undoRedoListenerRef.current = registry[0]?.pushAction ?? null;
    };
    syncOwner();
    return () => {
      const idx = registry.indexOf(handle);
      if (idx !== -1) registry.splice(idx, 1);
      syncOwner();
    };
  }, [undoRedoListenerRef, undoRedoInstancesRef]);

  // Canvas-native overlay data edits (currently editable text drawings) cannot
  // capture this hook's React closure from a globally registered template. The
  // per-chart bridge records exact before/after snapshots into the same shared
  // provider history as toolbar-driven drawing operations.
  useEffect(() => {
    const chart = state.chart;
    if (!chart) return;
    return registerOverlayExtendDataUndoRecorder(chart, (patch) => {
      store.pushAction({
        type: "overlays_data_patched",
        data: { overlays: [patch] },
      });
    });
  }, [state.chart, store]);

  // NOTE: the Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z shortcuts are wired once by the
  // provider (one window listener per chart, driving registry[0]). Per-instance
  // listeners used to mean N handlers of which N-1 immediately bailed out.

  return {
    canUndo,
    canRedo,
    undo,
    redo,
    pushAction,
    clear,
  };
}
