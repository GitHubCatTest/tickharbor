import { useEffect, useRef } from "react";
import { useChartDrawingTools } from "@/features/chart/context/chart-drawing-tools-context";
import { useDrawingToolDefaults } from "./drawing-tool-defaults";
import { drawingStyleToTemplate } from "./drawing-style";

/**
 * Push the persisted per-tool drawing defaults into the headless drawing
 * hook's per-tool template map. Mounted once near the chart chrome (next to
 * `useDrawingPresetTemplateSync`) so newly created overlays pick up their
 * tool's remembered style from the first click — resolution happens inside
 * the creation path itself, so there is no effect-ordering race with
 * `selectTool`.
 *
 * The reconcile is exact: the ref tracks every key this instance ever
 * pushed, so a default removed from the store is cleared in the hook and a
 * final cleanup on unmount (chart switch) leaves no stale templates behind.
 */
export function useDrawingToolDefaultsSync(): void {
  const defaults = useDrawingToolDefaults();
  const { setToolTemplate } = useChartDrawingTools();
  const pushedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const pushed = pushedKeysRef.current;
    const nextKeys = new Set(Object.keys(defaults));
    for (const [tool, style] of Object.entries(defaults)) {
      setToolTemplate(tool, drawingStyleToTemplate(style));
    }
    for (const key of pushed) {
      if (!nextKeys.has(key)) setToolTemplate(key, null);
    }
    pushedKeysRef.current = nextKeys;
  }, [defaults, setToolTemplate]);

  useEffect(() => {
    return () => {
      // Read the ref at cleanup time: the reconcile effect REPLACES the set,
      // so capturing it at mount would iterate the original empty instance.
      for (const key of pushedKeysRef.current) setToolTemplate(key, null);
      pushedKeysRef.current.clear();
    };
  }, [setToolTemplate]);
}
