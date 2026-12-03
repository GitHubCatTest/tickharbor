import type { LineAttrs, OverlayFigure, OverlayTemplate, TextAttrs } from "klinecharts";
import { computeFibonacciTimeZoneLines } from "./fibonacciTimeGeometry";

/**
 * Fibonacci time zones projected from a two-click base interval. The anchors
 * are persisted timestamps; every render recomputes their pane x coordinates,
 * so the projection stays bar-accurate across zoom/scroll/layout restore.
 */
const fibonacciTimeZone: OverlayTemplate = {
  name: "fibonacciTimeZone",
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: false,
  styles: {
    line: {
      color: "#2962ff",
      size: 1,
      style: "solid",
    },
    text: {
      color: "#8c939f",
      size: 10,
      weight: "normal",
      paddingLeft: 2,
      paddingTop: 1,
      paddingRight: 2,
      paddingBottom: 1,
      borderSize: 0,
      backgroundColor: "rgba(0, 0, 0, 0)",
    },
  },
  createPointFigures: ({ coordinates, bounding }) => {
    if (coordinates.length === 0) return [];
    if (coordinates.length < 2) {
      return [
        {
          type: "line",
          attrs: { coordinates },
          styles: { style: "dashed" },
        },
      ];
    }

    const projected = computeFibonacciTimeZoneLines(
      coordinates[0].x,
      coordinates[1].x,
      bounding,
    );
    const anchorLines: LineAttrs[] = [];
    const projectedLines: LineAttrs[] = [];
    const labels: TextAttrs[] = [];
    for (const line of projected) {
      const attrs = {
        coordinates: [
          { x: line.x, y: 0 },
          { x: line.x, y: bounding.height },
        ],
      };
      if (line.anchor) anchorLines.push(attrs);
      else projectedLines.push(attrs);
      labels.push({
        x: line.x,
        y: 4,
        text: String(line.ratio),
        align: "center",
        baseline: "top",
      });
    }

    const figures: OverlayFigure[] = [
      {
        type: "line",
        attrs: { coordinates },
        styles: { style: "dashed", color: "#8c939f" },
      },
    ];
    if (anchorLines.length > 0) {
      figures.push({
        type: "line",
        attrs: anchorLines,
        styles: { size: 1.5 },
      });
    }
    if (projectedLines.length > 0) {
      figures.push({
        type: "line",
        attrs: projectedLines,
        styles: { style: "dashed", dashedValue: [4, 4] },
      });
    }
    if (labels.length > 0) {
      // Labels document the ratio sequence but must not enlarge the hit area:
      // the vertical lines are the interaction surface.
      figures.push({ type: "text", attrs: labels, ignoreEvent: true });
    }
    return figures;
  },
};

export default fibonacciTimeZone;
