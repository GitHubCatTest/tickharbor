import { useEffect } from "react";
import { useChartDrawingTools } from "@/features/chart/context/chart-drawing-tools-context";
import { usePresetSnapshot } from "./store";
import { drawingStyleToTemplate } from "./drawing-style";

/**
 * Keep the headless drawing-tool template aligned with the library's active
 * drawing preset. Mounted once near the chart chrome so activation survives
 * dialog close/open cycles.
 */
export function useDrawingPresetTemplateSync(): void {
  const library = usePresetSnapshot();
  const { setDrawingTemplate } = useChartDrawingTools();
  const active = library.drawing.find((preset) => preset.id === library.activeDrawingPresetId) ?? null;

  useEffect(() => {
    setDrawingTemplate(active ? drawingStyleToTemplate(active.style) : null);
    return () => setDrawingTemplate(null);
  }, [active, setDrawingTemplate]);
}
