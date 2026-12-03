import type { LineAttrs, OverlayFigure, OverlayTemplate } from "klinecharts";
import {
  computePitchforkSegments,
  type PitchforkVariant,
} from "./pitchforkGeometry";

function segmentAttrs(
  segments: ReturnType<typeof computePitchforkSegments>,
  predicate: (kind: string) => boolean,
): LineAttrs[] {
  return segments
    .filter((segment) => predicate(segment.kind))
    .map((segment) => ({
      coordinates: [segment.start, segment.end],
    }));
}

export function createPitchforkOverlay(
  name: string,
  variant: PitchforkVariant,
): OverlayTemplate {
  return {
    name,
    // Three anchor points (plus klinecharts' terminal step sentinel).
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    styles: {
      line: {
        color: "#2962ff",
        size: 1,
        style: "solid",
      },
    },
    createPointFigures: ({ coordinates, bounding }) => {
      if (coordinates.length === 0) return [];
      if (coordinates.length < 3) {
        return [
          {
            type: "line",
            attrs: { coordinates },
            styles: { style: "dashed" },
          },
        ];
      }

      const segments = computePitchforkSegments(
        coordinates[0],
        coordinates[1],
        coordinates[2],
        bounding,
        variant,
      );
      if (segments.length === 0) return [];

      const solid = segmentAttrs(
        segments,
        (kind) => kind === "median" || kind === "outer",
      );
      const inner = segmentAttrs(segments, (kind) => kind === "inner");
      const handle = segmentAttrs(segments, (kind) => kind === "handle");
      const figures: OverlayFigure[] = [];
      if (solid.length > 0) figures.push({ type: "line", attrs: solid });
      if (inner.length > 0) {
        figures.push({
          type: "line",
          attrs: inner,
          styles: { style: "dashed", dashedValue: [4, 4] },
        });
      }
      if (handle.length > 0) {
        figures.push({
          type: "line",
          attrs: handle,
          styles: { style: "dashed", dashedValue: [3, 3], color: "#8c939f" },
        });
      }
      return figures;
    },
  };
}

/** Classic Andrews pitchfork. */
const pitchfork = createPitchforkOverlay("pitchfork", "original");

export default pitchfork;
