import {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  useSyncExternalStore,
} from "react";
import type { DeepPartial, OverlayMode, OverlayStyle } from "klinecharts";
import { useKlinechartsUI, useKlinechartsUIDispatch } from "../provider/ChartTerminalContext";
import { DRAWING_CATEGORIES, type MagnetMode } from "../data/drawings";
import {
  DRAWING_GROUP_ID,
  type DrawingOverlayInfo,
} from "../provider/drawingOverlays";
import type { SharedState } from "../provider/types";
import {
  getOverlaysScoped,
  overrideOverlayScoped,
  removeOverlayScoped,
} from "../utils/overlays";

// `DrawingOverlayInfo` moved to the provider (the overlay snapshot is shared by
// every hook instance, so its type lives next to the store that owns it).
// Re-exported so existing `import { type DrawingOverlayInfo } from
// "react-klinecharts-ui"` keeps working.
export type { DrawingOverlayInfo };

export interface DrawingToolItem {
  name: string;
  localeKey: string;
}

export interface DrawingCategoryItem {
  key: string;
  tools: DrawingToolItem[];
}

/**
 * Style/mode template applied to subsequently created drawing overlays. The
 * feature layer owns preset persistence and validation; the headless hook only
 * accepts an already-normalized klinecharts style patch.
 */
export interface DrawingTemplate {
  styles?: DeepPartial<OverlayStyle>;
  mode?: OverlayMode;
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

export interface UseDrawingToolsReturn {
  categories: DrawingCategoryItem[];
  activeTool: string | null;
  magnetMode: MagnetMode;
  isLocked: boolean;
  isVisible: boolean;
  /** Whether drawing tools auto-retrigger after completing a shape. Default: true. */
  autoRetrigger: boolean;
  /** Template currently applied to newly created drawings, or null for library defaults. */
  drawingTemplate: DrawingTemplate | null;
  /**
   * Per-tool templates applied to subsequently created drawings. Resolution
   * at creation time is most-specific-first: a tool-specific template shadows
   * the global `drawingTemplate`, which in turn shadows library defaults.
   * The feature layer owns persistence and validation of these templates.
   */
  toolTemplates: Readonly<Record<string, DrawingTemplate>>;
  /**
   * Реактивный список рисунков группы `drawing_tools`. Обновляется при
   * добавлении/удалении/изменении свойств как через сам хук, так и при
   * внешних изменениях (клавиша Delete, undo/redo) — см. polling-fallback.
   */
  overlays: DrawingOverlayInfo[];
  selectTool: (name: string) => void;
  clearActiveTool: () => void;
  setMagnetMode: (mode: MagnetMode) => void;
  toggleLock: () => void;
  toggleVisibility: () => void;
  removeAllDrawings: () => void;
  /** Enable/disable auto-retrigger mode. */
  setAutoRetrigger: (enabled: boolean) => void;
  /** Удалить один рисунок по id. No-op если id нет в группе drawing_tools. */
  removeDrawing: (id: string) => void;
  /** Скрыть/показать один рисунок. */
  setDrawingVisible: (id: string, visible: boolean) => void;
  /** Заблокировать/разблокировать один рисунок. */
  setDrawingLocked: (id: string, locked: boolean) => void;
  /** Set/clear the style template used by subsequently created drawings. */
  setDrawingTemplate: (template: DrawingTemplate | null) => void;
  /**
   * Set/clear the template used by subsequently created drawings of ONE tool
   * (pass null to clear). Resolved synchronously inside creation, so unlike
   * an effect-driven global template swap it cannot race `selectTool` — the
   * overlay for a freshly selected tool already sees its own template.
   */
  setToolTemplate: (name: string, template: DrawingTemplate | null) => void;
  /**
   * Apply a style template to existing drawings in the drawing-tools group.
   * Returns the number of matched drawings. Successful patches are recorded as
   * one undoable batch with exact before/after style and mode snapshots.
   */
  applyDrawingTemplate: (ids: string | string[], template: DrawingTemplate) => number;
}

/**
 * Lookup-таблица имя-инструмента → localeKey, построенная один раз из
 * `DRAWING_CATEGORIES`. Используется `drawingLabel()`.
 */
const DRAWING_NAME_TO_LOCALE_KEY: ReadonlyMap<string, string> = new Map(
  DRAWING_CATEGORIES.flatMap((cat) =>
    cat.tools.map((tool) => [tool.name, tool.localeKey] as const),
  ),
);

/**
 * Вернуть localeKey для имени инструмента (напр. "segment" → "segment",
 * "fibonacciLine" → "fibonacci_line"). Если имя не найдено в
 * `DRAWING_CATEGORIES` — вернуть само имя как fallback, чтобы потребитель
 * всегда получал человекочитаемую строку без дублирования таблицы категорий.
 */
export function drawingLabel(name: string): string {
  return DRAWING_NAME_TO_LOCALE_KEY.get(name) ?? name;
}

export function useDrawingTools(): UseDrawingToolsReturn {
  const { state } = useKlinechartsUI();
  const {
    undoRedoListenerRef,
    drawingOverlaysStore,
    subscribeDrawingOverlays,
    refreshDrawingOverlays,
  } = useKlinechartsUIDispatch();
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [magnetMode, setMagnetModeState] = useState<MagnetMode>("normal");
  const [isLocked, setIsLocked] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [autoRetrigger, setAutoRetrigger] = useState(true);
  const [drawingTemplate, setDrawingTemplateState] = useState<DrawingTemplate | null>(null);
  const [toolTemplates, setToolTemplatesState] = useState<Readonly<Record<string, DrawingTemplate>>>({});

  // Refs to capture latest state for the onDrawEnd closure. Mutating a ref
  // during render is not allowed by React 19, so the sync happens in a
  // commit-phase effect below.
  const activeToolRef = useRef(activeTool);
  const autoRetriggerRef = useRef(autoRetrigger);
  const isLockedRef = useRef(isLocked);
  const isVisibleRef = useRef(isVisible);
  const magnetModeRef = useRef(magnetMode);
  const drawingTemplateRef = useRef(drawingTemplate);
  const toolTemplatesRef = useRef(toolTemplates);

  useEffect(() => {
    activeToolRef.current = activeTool;
    autoRetriggerRef.current = autoRetrigger;
    isLockedRef.current = isLocked;
    isVisibleRef.current = isVisible;
    magnetModeRef.current = magnetMode;
    drawingTemplateRef.current = drawingTemplate;
    toolTemplatesRef.current = toolTemplates;
  });

  // ─── Per-drawing API: реактивный snapshot overlays ───────────────────────
  //
  // В klinecharts v10 нет overlay-событий в ActionType, поэтому список
  // рисунков выкачивается из `chart.getOverlays({ groupId })`. Сам список
  // живёт в ПРОВАЙДЕРЕ (`drawingOverlaysStore`) и опрашивается ОДНИМ
  // интервалом на чарт, который работает пока смонтирован хотя бы один
  // потребитель — раньше каждый экземпляр хука держал свой setInterval и
  // N тулбаров означали N getOverlays() в секунду.
  //
  // Точечные обновления (после create/remove/override в любом хуке) делаются
  // через `refreshDrawingOverlays()` — тот же путь, что и polling.
  const overlaysStore = drawingOverlaysStore as unknown as SharedState<
    DrawingOverlayInfo[]
  >;
  const overlays = useSyncExternalStore(
    overlaysStore.subscribe,
    overlaysStore.get,
    overlaysStore.get,
  );

  // Indirection ref (тот же паттерн, что `createOverlayForToolRef`): позволяет
  // долгоживущим замыканиям (onDrawEnd) и batch-операциям дернуть актуальный
  // refresh без добавления его в их dep-массивы.
  const refreshOverlaysRef = useRef<() => void>(() => {});
  useEffect(() => {
    refreshOverlaysRef.current = refreshDrawingOverlays;
  }, [refreshDrawingOverlays]);

  // Держим провайдерский polling включённым, пока смонтирован этот хук
  // (refcount в провайдере: первый подписчик запускает интервал, последний
  // unsubscribe — останавливает).
  useEffect(() => subscribeDrawingOverlays(), [subscribeDrawingOverlays]);
  // ─────────────────────────────────────────────────────────────────────────

  const categories = useMemo(
    () =>
      DRAWING_CATEGORIES.map((cat) => ({
        key: cat.key,
        tools: cat.tools.map((tool) => ({
          name: tool.name,
          localeKey: tool.localeKey,
        })),
      })),
    []
  );

  // Indirection ref so `createOverlayForTool` can reference itself from inside
  // its own `onDrawEnd` closure (auto-retrigger) without referring to the
  // `const` before its declaration.
  const createOverlayForToolRef = useRef<(name: string) => void>(() => {});

  // Pending auto-retrigger frame. Tracked so it can be cancelled on unmount /
  // tool switch — an orphaned frame used to create an overlay after the hook
  // (or the chart) was already gone.
  const autoRetriggerRafRef = useRef<number | null>(null);
  const cancelAutoRetrigger = useCallback(() => {
    if (autoRetriggerRafRef.current !== null) {
      cancelAnimationFrame(autoRetriggerRafRef.current);
      autoRetriggerRafRef.current = null;
    }
  }, []);
  useEffect(() => cancelAutoRetrigger, [cancelAutoRetrigger]);

  const createOverlayForTool = useCallback(
    (name: string) => {
      const mode =
        magnetModeRef.current === "strong"
          ? "strong_magnet"
          : magnetModeRef.current === "weak"
            ? "weak_magnet"
            : "normal";
      // Most-specific-first resolution: the tool's own remembered template
      // shadows the global (preset-driven) template, which shadows library
      // defaults. Both refs are written synchronously by their setters, so a
      // template assigned immediately before selectTool already applies here.
      const template = toolTemplatesRef.current[name] ?? drawingTemplateRef.current;
      state.chart?.createOverlay({
        name,
        groupId: DRAWING_GROUP_ID,
        lock: isLockedRef.current,
        visible: isVisibleRef.current,
        mode: (template?.mode ?? mode) as any,
        ...(template?.styles ? { styles: template.styles } : {}),
        onDrawEnd: (event: any) => {
          const o = event.overlay;
          undoRedoListenerRef.current?.({
            type: "overlay_added",
            data: {
              id: o.id,
              overlayData: {
                name: o.name,
                points: o.points,
                styles: o.styles,
                extendData: o.extendData,
                // lock/visible/mode ride along so undo/redo re-creates the
                // overlay with the flags it had at draw time (a shape drawn
                // while the tool was locked came back unlocked otherwise).
                lock: o.lock,
                visible: o.visible,
                mode: o.mode,
                // paneId/zLevel ride along too: undo restores the drawing on
                // its original pane at its original stacking position instead
                // of defaulting both (a sub-pane shape used to reappear on the
                // candle pane, stacked on top of everything).
                paneId: o.paneId,
                zLevel: o.zLevel,
              },
            },
          });
          // Новый overlay уже добавлен в chart синхронно до onDrawEnd —
          // обновляем snapshot, чтобы потребитель увидел его сразу.
          refreshOverlaysRef.current();
          // Auto-retrigger: immediately start another overlay of the same type
          if (autoRetriggerRef.current && activeToolRef.current === name) {
            cancelAutoRetrigger();
            autoRetriggerRafRef.current = requestAnimationFrame(() => {
              autoRetriggerRafRef.current = null;
              createOverlayForToolRef.current(name);
            });
          }
        },
      });
    },
    [state.chart, undoRedoListenerRef, cancelAutoRetrigger],
  );

  // Keep the indirection ref in sync in the commit phase (not during render).
  useEffect(() => {
    createOverlayForToolRef.current = createOverlayForTool;
  });

  const selectTool = useCallback(
    (name: string) => {
      setActiveTool(name);
      createOverlayForTool(name);
    },
    [createOverlayForTool],
  );

  const clearActiveTool = useCallback(() => {
    setActiveTool(null);
    // Drop a queued auto-retrigger: it would start a new overlay for a tool
    // the user just deselected.
    cancelAutoRetrigger();
  }, [cancelAutoRetrigger]);

  const setMagnetMode = useCallback(
    (mode: MagnetMode) => {
      setMagnetModeState(mode);
      const overlays = state.chart?.getOverlays({ groupId: DRAWING_GROUP_ID });
      if (overlays) {
        const overlayMode =
          mode === "strong"
            ? "strong_magnet"
            : mode === "weak"
              ? "weak_magnet"
              : "normal";
        overlays.forEach((overlay: any) => {
          state.chart?.overrideOverlay({
            id: overlay.id,
            mode: overlayMode as any,
          });
        });
      }
      refreshOverlaysRef.current();
    },
    [state.chart]
  );

  const toggleLock = useCallback(() => {
    const newLocked = !isLocked;
    setIsLocked(newLocked);
    const overlays = state.chart?.getOverlays({ groupId: DRAWING_GROUP_ID });
    if (overlays) {
      overlays.forEach((overlay: any) => {
        state.chart?.overrideOverlay({
          id: overlay.id,
          lock: newLocked,
        });
      });
    }
    refreshOverlaysRef.current();
  }, [state.chart, isLocked]);

  const toggleVisibility = useCallback(() => {
    const newVisible = !isVisible;
    setIsVisible(newVisible);
    const overlays = state.chart?.getOverlays({ groupId: DRAWING_GROUP_ID });
    if (overlays) {
      overlays.forEach((overlay: any) => {
        state.chart?.overrideOverlay({
          id: overlay.id,
          visible: newVisible,
        });
      });
    }
    refreshOverlaysRef.current();
  }, [state.chart, isVisible]);

  const removeAllDrawings = useCallback(() => {
    const overlays = state.chart?.getOverlays({ groupId: DRAWING_GROUP_ID });
    if (overlays && overlays.length > 0) {
      const snapshot = overlays.map((o: any) => ({
        name: o.name,
        id: o.id,
        points: o.points,
        styles: o.styles,
        extendData: o.extendData,
        // Same quintet as in onDrawEnd — undo restores the drawings with
        // their lock/visible/mode/pane/stacking instead of silently
        // resetting them.
        lock: o.lock,
        visible: o.visible,
        mode: o.mode,
        paneId: o.paneId,
        zLevel: o.zLevel,
      }));
      undoRedoListenerRef.current?.({
        type: "overlays_removed",
        data: { overlays: snapshot },
      });
    }
    state.chart?.removeOverlay({ groupId: DRAWING_GROUP_ID });
    setActiveTool(null);
    refreshOverlaysRef.current();
  }, [state.chart, undoRedoListenerRef]);

  // ─── Per-drawing операции ──────────────────────────────────────────────
  //
  // Все три: no-op при `state.chart === null` (не throw), идемпотентны,
  // ограничены группой `drawing_tools` (не трогают чужие overlays), после
  // успеха обновляют локальный snapshot через `refreshOverlaysRef`.

  const removeDrawing = useCallback(
    (id: string) => {
      const chart = state.chart;
      if (!chart) return;
      // klinecharts v10 ignores groupId when id is set (see utils/overlays) —
      // resolve through the scoped lookup so an id collision with a foreign
      // overlay (orderLine, alertLine, …) can never delete the wrong object.
      const target = getOverlaysScoped(chart, {
        id,
        groupId: DRAWING_GROUP_ID,
      })[0];
      if (!target) {
        refreshOverlaysRef.current();
        return;
      }
      // Record for undo — same payload shape as removeAllDrawings, single
      // entry. Before the fix only the bulk path was undoable, so a drawing
      // deleted via the list/Delete key was unrecoverable.
      const o = target as any;
      undoRedoListenerRef.current?.({
        type: "overlays_removed",
        data: {
          overlays: [
            {
              name: o.name,
              id: o.id,
              points: o.points,
              styles: o.styles,
              extendData: o.extendData,
              lock: o.lock,
              visible: o.visible,
              mode: o.mode,
              paneId: o.paneId,
              zLevel: o.zLevel,
            },
          ],
        },
      });
      removeOverlayScoped(chart, { id, groupId: DRAWING_GROUP_ID });
      refreshOverlaysRef.current();
    },
    [state.chart, undoRedoListenerRef],
  );

  // Shared engine for single-drawing visibility/lock flips. The patch is
  // recorded as one undoable `overlays_style_patched` entry whose snapshots
  // carry ONLY the changed flag — undo must never rewrite styles (the undo
  // pipeline keys that behavior off the presence of the `styles` key). A flip
  // to the value the overlay already has is a no-op and records nothing.
  const applyDrawingFlagPatch = useCallback(
    (id: string, patch: { visible?: boolean; lock?: boolean }) => {
      const chart = state.chart;
      if (!chart) return;
      // Scoped (see removeDrawing): a bare {id} override would flip a foreign
      // overlay on an id collision and merge our groupId into it.
      const target = getOverlaysScoped<{ id: string; visible?: boolean; lock?: boolean }>(chart, {
        id,
        groupId: DRAWING_GROUP_ID,
      })[0];
      if (!target) {
        refreshOverlaysRef.current();
        return;
      }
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
      if (Object.keys(overridePayload).length === 0) {
        refreshOverlaysRef.current();
        return;
      }
      if (!overrideOverlayScoped(chart, { id, groupId: DRAWING_GROUP_ID, ...overridePayload })) {
        refreshOverlaysRef.current();
        return;
      }
      undoRedoListenerRef.current?.({
        type: "overlays_style_patched",
        data: { overlays: [{ id, before, after }] },
      });
      refreshOverlaysRef.current();
    },
    [state.chart, undoRedoListenerRef],
  );

  const setDrawingVisible = useCallback(
    (id: string, visible: boolean) => {
      applyDrawingFlagPatch(id, { visible });
    },
    [applyDrawingFlagPatch],
  );

  const setDrawingLocked = useCallback(
    (id: string, locked: boolean) => {
      applyDrawingFlagPatch(id, { lock: locked });
    },
    [applyDrawingFlagPatch],
  );

  const setDrawingTemplate = useCallback((template: DrawingTemplate | null) => {
    setDrawingTemplateState(template);
    drawingTemplateRef.current = template;
  }, []);

  const setToolTemplate = useCallback((name: string, template: DrawingTemplate | null) => {
    // Ref-first update (same contract as setDrawingTemplate): creation reads
    // refs, and a setter call immediately followed by selectTool must not wait
    // for the commit-phase effect to become visible. The ref is the source of
    // truth for the merge so rapid successive writes cannot lose each other.
    const next = { ...toolTemplatesRef.current };
    if (template) next[name] = template;
    else delete next[name];
    toolTemplatesRef.current = next;
    setToolTemplatesState(next);
  }, []);

  const applyDrawingTemplate = useCallback(
    (ids: string | string[], template: DrawingTemplate) => {
      const chart = state.chart;
      if (!chart) return 0;
      const patch: Record<string, unknown> = {};
      if (template.styles) patch.styles = template.styles;
      if (template.mode) patch.mode = template.mode;
      if (Object.keys(patch).length === 0) return 0;

      const uniqueIds = [...new Set(Array.isArray(ids) ? ids : [ids])];
      const patched: {
        id: string;
        before: { styles: unknown; mode?: OverlayMode };
        after: { styles: unknown; mode?: OverlayMode };
      }[] = [];
      for (const id of uniqueIds) {
        const beforeTarget = getOverlaysScoped<{ id: string; groupId?: string; [key: string]: any }>(chart, {
          id,
          groupId: DRAWING_GROUP_ID,
        })[0];
        if (!beforeTarget) continue;
        const before = {
          styles: cloneStyleValue(beforeTarget.styles ?? null),
          mode: beforeTarget.mode as OverlayMode | undefined,
        };
        if (
          overrideOverlayScoped(chart, {
            id,
            groupId: DRAWING_GROUP_ID,
            ...patch,
          })
        ) {
          const afterTarget = getOverlaysScoped<{ id: string; groupId?: string; [key: string]: any }>(chart, {
            id,
            groupId: DRAWING_GROUP_ID,
          })[0];
          patched.push({
            id,
            before,
            after: {
              styles: cloneStyleValue(afterTarget?.styles ?? null),
              mode: afterTarget?.mode as OverlayMode | undefined,
            },
          });
        }
      }
      if (patched.length > 0) {
        undoRedoListenerRef.current?.({
          type: "overlays_style_patched",
          data: { overlays: patched },
        });
        refreshOverlaysRef.current();
      }
      return patched.length;
    },
    [state.chart, undoRedoListenerRef],
  );

  return {
    categories,
    activeTool,
    magnetMode,
    isLocked,
    isVisible,
    autoRetrigger,
    drawingTemplate,
    toolTemplates,
    overlays,
    selectTool,
    clearActiveTool,
    setMagnetMode,
    toggleLock,
    toggleVisibility,
    removeAllDrawings,
    setAutoRetrigger,
    removeDrawing,
    setDrawingVisible,
    setDrawingLocked,
    setDrawingTemplate,
    setToolTemplate,
    applyDrawingTemplate,
  };
}
