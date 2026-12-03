import type { OverlayTemplate } from "klinecharts";
import {
  closeTextDrawingEditor,
  createTextDrawingExtendData,
  handleTextDrawingDoubleClick,
  layoutTextDrawingBlock,
  resolveTextDrawingFontInput,
  resolveTextDrawingText,
} from "./textDrawing";

/**
 * TradingView-style anchored text: one persistent time/price anchor plus a
 * serializable text payload. The text block is hit-testable and draggable; the
 * point handle remains available for precise repositioning.
 */
const anchoredText: OverlayTemplate = {
  name: "anchoredText",
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  extendData: createTextDrawingExtendData(),
  styles: {
    text: {
      color: "#d1d5dc",
      size: 12,
      weight: "normal",
      paddingLeft: 0,
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
      borderSize: 0,
      backgroundColor: "rgba(0, 0, 0, 0)",
    },
  },
  createPointFigures: ({ coordinates, overlay }) => {
    if (coordinates.length === 0) return [];
    const font = resolveTextDrawingFontInput(overlay);
    const { attrs } = layoutTextDrawingBlock(
      resolveTextDrawingText(overlay.extendData),
      {
        x: coordinates[0].x,
        y: coordinates[0].y,
        align: "center",
        baseline: "middle",
      },
      font,
    );
    return [{ type: "text", attrs }];
  },
  onDoubleClick: handleTextDrawingDoubleClick,
  onRemoved: (event) => closeTextDrawingEditor(event.overlay.id, false),
};

export default anchoredText;
