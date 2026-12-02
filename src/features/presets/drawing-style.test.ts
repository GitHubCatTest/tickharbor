import { describe, expect, it } from "vitest";
import {
  drawingStyleToOverlayPatch,
  drawingStyleToTemplate,
  extractDrawingStyleFromOverlay,
} from "./drawing-style";
import type { DrawingPresetStyle } from "./types";

const style: DrawingPresetStyle = {
  lineColor: "#123456",
  lineWidth: 2,
  lineStyle: "dashed",
  fillColor: "rgba(18, 52, 86, 0.2)",
  fillStyle: "stroke_fill",
  backgroundColor: "#000000",
  textColor: "#ffffff",
  textSize: 13,
  textFontFamily: "Inter",
  textWeight: "600",
  overlayMode: "strong_magnet",
};

describe("drawingStyleToOverlayPatch", () => {
  it("maps line, fill, text, and background fields into overlay style groups", () => {
    const patch = drawingStyleToOverlayPatch(style) as Record<string, any>;
    expect(patch.line).toMatchObject({ color: "#123456", size: 2, style: "dashed" });
    expect(patch.arc).toMatchObject({ color: "#123456", size: 2, style: "dashed" });
    expect(patch.polygon).toMatchObject({
      color: "rgba(18, 52, 86, 0.2)",
      style: "stroke_fill",
      borderColor: "#123456",
      borderSize: 2,
      borderStyle: "dashed",
    });
    expect(patch.circle).toEqual(patch.polygon);
    expect(patch.rect).toEqual(patch.polygon);
    expect(patch.text).toMatchObject({
      color: "#ffffff",
      size: 13,
      family: "Inter",
      weight: "600",
      backgroundColor: "#000000",
    });
  });

  it("omits groups that have no overridden properties", () => {
    const patch = drawingStyleToOverlayPatch({ overlayMode: "normal" }) as Record<string, unknown>;
    expect(patch).toEqual({});
    expect(drawingStyleToTemplate({ overlayMode: "normal" })).toEqual({ mode: "normal" });
  });
});

describe("extractDrawingStyleFromOverlay", () => {
  it("extracts the supported JSON-safe subset from nested overlay styles", () => {
    const extracted = extractDrawingStyleFromOverlay({
      mode: "weak_magnet",
      styles: {
        line: { color: "#111111", size: 1.5, style: "solid" },
        polygon: { color: "#222222", style: "fill", borderColor: "#333333" },
        text: { color: "#eeeeee", size: 12, family: "Arial", weight: "bold", backgroundColor: "transparent" },
      },
    });
    expect(extracted).toEqual({
      lineColor: "#111111",
      lineWidth: 1.5,
      lineStyle: "solid",
      fillColor: "#222222",
      fillStyle: "fill",
      textColor: "#eeeeee",
      textSize: 12,
      textFontFamily: "Arial",
      textWeight: "bold",
      backgroundColor: "transparent",
      overlayMode: "weak_magnet",
    });
  });

  it("falls back through fill border styles and ignores non-string gradient fills", () => {
    const extracted = extractDrawingStyleFromOverlay({
      styles: {
        rect: { color: { gradient: true }, borderColor: "#444444", borderSize: 3, borderStyle: "dashed" },
      },
    });
    expect(extracted.fillColor).toBeUndefined();
    expect(extracted.lineColor).toBe("#444444");
    expect(extracted.lineWidth).toBe(3);
    expect(extracted.lineStyle).toBe("dashed");
  });
});
