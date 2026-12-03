import type { Chart } from "klinecharts";

export interface OverlayExtendDataPatch {
  id: string;
  before: unknown;
  after: unknown;
}

type ExtendDataPatchRecorder = (patch: OverlayExtendDataPatch) => void;

interface RecorderEntry {
  count: number;
  recorder: ExtendDataPatchRecorder;
}

const recorders = new WeakMap<Chart, RecorderEntry>();

/** Deep-copy JSON-like overlay data without sharing nested mutable objects. */
export function cloneOverlayDataValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneOverlayDataValue(item)) as T;
  }
  if (typeof value === "object" && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        cloneOverlayDataValue(child),
      ]),
    ) as T;
  }
  return value;
}

/**
 * Register the provider/chart undo recorder used by canvas-native overlay
 * edits. Overlay templates are registered globally and cannot capture React
 * hook closures, so this small per-chart bridge is the only dependency shared
 * with useUndoRedo. Ref-counting mirrors multi-instance hook ownership: extra
 * registrations cannot duplicate history entries, and the bridge disappears
 * only after the last instance unmounts.
 */
export function registerOverlayExtendDataUndoRecorder(
  chart: Chart,
  recorder: ExtendDataPatchRecorder,
): () => void {
  const existing = recorders.get(chart);
  if (existing) {
    existing.count += 1;
  } else {
    recorders.set(chart, { count: 1, recorder });
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const entry = recorders.get(chart);
    if (!entry) return;
    entry.count -= 1;
    if (entry.count <= 0) recorders.delete(chart);
  };
}

/** Record one exact before/after extendData patch if undo/redo is mounted. */
export function recordOverlayExtendDataPatch(
  chart: Chart,
  patch: OverlayExtendDataPatch,
): void {
  recorders.get(chart)?.recorder({
    id: patch.id,
    before: cloneOverlayDataValue(patch.before),
    after: cloneOverlayDataValue(patch.after),
  });
}
