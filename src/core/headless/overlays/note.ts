import type { OverlayFigure, OverlayTemplate } from "klinecharts";
import {
  anchoredTextDrawingRect,
  computeNoteBubblePlacement,
  closeTextDrawingEditor,
  createTextDrawingExtendData,
  handleTextDrawingDoubleClick,
  layoutMeasuredTextDrawingBlock,
  measureTextDrawingBlock,
  resolveTextDrawingFontInput,
  resolveTextDrawingText,
} from "./textDrawing";

/**
 * Anchored note bubble. The first click fixes the time/price pin; the bubble
 * is offset diagonally and flips direction near pane edges. Text is stored in
 * extendData (JSON-serializable) and can be edited with a double click.
 */
const note: OverlayTemplate = {
  name: "note",
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  extendData: createTextDrawingExtendData("Note"),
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
      borderRadius: 4,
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
  createPointFigures: ({ coordinates, bounding, overlay }) => {
    if (coordinates.length === 0) return [];
    const anchor = coordinates[0];
    const font = resolveTextDrawingFontInput(overlay);
    const block = measureTextDrawingBlock(
      resolveTextDrawingText(overlay.extendData),
      font,
    );
    const bubbleAnchor = computeNoteBubblePlacement(anchor, block, bounding);
    const rect = anchoredTextDrawingRect(
      bubbleAnchor,
      block.width,
      block.height,
    );
    const textAttrs = layoutMeasuredTextDrawingBlock(block, bubbleAnchor, font);

    const figures: OverlayFigure[] = [
      {
        type: "line",
        attrs: {
          coordinates: [
            { x: anchor.x, y: anchor.y },
            { x: bubbleAnchor.x, y: bubbleAnchor.y },
          ],
        },
      },
      { type: "rect", attrs: rect },
      { type: "text", attrs: textAttrs },
      {
        type: "circle",
        attrs: { x: anchor.x, y: anchor.y, r: 3 },
        styles: { color: "#7588a3", style: "fill" },
      },
    ];
    return figures;
  },
  onDoubleClick: handleTextDrawingDoubleClick,
  onRemoved: (event) => closeTextDrawingEditor(event.overlay.id, false),
};

export default note;
