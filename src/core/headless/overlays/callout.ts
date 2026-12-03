import type { OverlayFigure, OverlayTemplate } from "klinecharts";
import {
  anchoredTextDrawingRect,
  computeCalloutLeaderEnd,
  closeTextDrawingEditor,
  createTextDrawingExtendData,
  handleTextDrawingDoubleClick,
  layoutMeasuredTextDrawingBlock,
  measureTextDrawingBlock,
  resolveTextDrawingFontInput,
  resolveTextDrawingText,
} from "./textDrawing";

/**
 * Two-point callout: point one is the market/price target, point two is the
 * center of the editable text bubble. Both points remain independently editable
 * and are persisted as time/value coordinates.
 */
const callout: OverlayTemplate = {
  name: "callout",
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  extendData: createTextDrawingExtendData("Callout"),
  styles: {
    line: {
      color: "#8c939f",
      size: 1,
      style: "solid",
    },
    rect: {
      style: "stroke_fill",
      color: "rgba(30, 34, 45, 0.92)",
      borderColor: "#7588a3",
      borderSize: 1,
      borderStyle: "solid",
      borderRadius: 5,
    },
    circle: {
      style: "fill",
      color: "#7588a3",
      borderColor: "#7588a3",
      borderSize: 1,
    },
    text: {
      color: "#f0f3fa",
      size: 12,
      weight: "normal",
      paddingLeft: 7,
      paddingTop: 5,
      paddingRight: 7,
      paddingBottom: 5,
      borderSize: 0,
      backgroundColor: "rgba(0, 0, 0, 0)",
    },
  },
  createPointFigures: ({ coordinates, overlay }) => {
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

    const [target, center] = coordinates;
    const font = resolveTextDrawingFontInput(overlay);
    const block = measureTextDrawingBlock(
      resolveTextDrawingText(overlay.extendData),
      font,
    );
    const bubbleAnchor = {
      x: center.x,
      y: center.y,
      align: "center" as const,
      baseline: "middle" as const,
    };
    const rect = anchoredTextDrawingRect(
      bubbleAnchor,
      block.width,
      block.height,
    );
    const leaderEnd = computeCalloutLeaderEnd(target, center, block);
    const textAttrs = layoutMeasuredTextDrawingBlock(block, bubbleAnchor, font);

    const figures: OverlayFigure[] = [];
    if (leaderEnd) {
      figures.push({
        type: "line",
        attrs: {
          coordinates: [
            { x: target.x, y: target.y },
            leaderEnd,
          ],
        },
      });
    }
    figures.push(
      { type: "rect", attrs: rect },
      { type: "text", attrs: textAttrs },
      {
        type: "circle",
        attrs: { x: target.x, y: target.y, r: 3.5 },
      },
    );
    return figures;
  },
  onDoubleClick: handleTextDrawingDoubleClick,
  onRemoved: (event) => closeTextDrawingEditor(event.overlay.id, false),
};

export default callout;
