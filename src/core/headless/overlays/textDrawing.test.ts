import { describe, expect, it } from "vitest";
import {
  anchoredTextDrawingRect,
  applyTextDrawingTextEdit,
  computeCalloutLeaderEnd,
  computeNoteBubblePlacement,
  createTextDrawingExtendData,
  isTextDrawingExtendData,
  layoutTextDrawingBlock,
  MAX_TEXT_DRAWING_LENGTH,
  measureTextDrawingBlock,
  normalizeTextDrawingText,
  resolveTextDrawingText,
  writeTextDrawingText,
  type TextDrawingFontInput,
} from "./textDrawing";

const testFont: TextDrawingFontInput = {
  size: 10,
  weight: "normal",
  paddingLeft: 2,
  paddingTop: 1,
  paddingRight: 3,
  paddingBottom: 4,
};
const decimalMeasure = (text: string) => text.length * 10;

describe("text drawing normalization, layout and serialization", () => {
  it("normalizes line endings, trims outer whitespace and preserves interior blank rows", () => {
    expect(normalizeTextDrawingText("  first\r\n\r\nsecond\r\n")).toBe(
      "first\n\nsecond",
    );
    expect(normalizeTextDrawingText("   ", "Fallback")).toBe("Fallback");
    expect(normalizeTextDrawingText(undefined, "Fallback")).toBe("Fallback");
    expect(normalizeTextDrawingText("x".repeat(MAX_TEXT_DRAWING_LENGTH + 5))).toHaveLength(
      MAX_TEXT_DRAWING_LENGTH,
    );
  });

  it("validates and JSON-round-trips serializable extendData", () => {
    const data = createTextDrawingExtendData(" breakout\nwait for close ");
    const roundTripped = JSON.parse(JSON.stringify(data)) as unknown;
    expect(isTextDrawingExtendData(roundTripped)).toBe(true);
    expect(resolveTextDrawingText(roundTripped)).toBe("breakout\nwait for close");

    expect(isTextDrawingExtendData({ text: 4 })).toBe(false);
    expect(isTextDrawingExtendData(["text"])).toBe(false);
    expect(isTextDrawingExtendData("text")).toBe(false);
    // Legacy/hand-authored string extendData remains readable, but new writes
    // use the object form so metadata can coexist with content.
    expect(resolveTextDrawingText("legacy note")).toBe("legacy note");
  });

  it("writes replacement text without dropping unrelated serializable metadata", () => {
    const original = {
      text: "before",
      objectTree: { label: "Custom label" },
      userSetting: { color: "red" },
    };
    const next = writeTextDrawingText(original, "  after  ");
    expect(next).toEqual({
      text: "after",
      objectTree: { label: "Custom label" },
      userSetting: { color: "red" },
    });
    expect(original.text).toBe("before");
  });

  it("measures multiline blocks deterministically and creates exact hit-test attrs", () => {
    const block = measureTextDrawingBlock("ab\n\nabcd", testFont, decimalMeasure);
    expect(block).toEqual({
      lines: ["ab", " ", "abcd"],
      textWidth: 40,
      width: 45,
      lineHeight: 15,
      height: 45,
    });

    const layout = layoutTextDrawingBlock(
      "ab\n\nabcd",
      { x: 100, y: 50, align: "center", baseline: "middle" },
      testFont,
      decimalMeasure,
    );
    expect(layout.rect).toEqual({ x: 77.5, y: 27.5, width: 45, height: 45 });
    expect(layout.attrs).toEqual([
      { x: 77.5, y: 27.5, text: "ab", width: 45, height: 15, align: "left", baseline: "top" },
      { x: 77.5, y: 42.5, text: " ", width: 45, height: 15, align: "left", baseline: "top" },
      { x: 77.5, y: 57.5, text: "abcd", width: 45, height: 15, align: "left", baseline: "top" },
    ]);
  });

  it("resolves anchored rectangles for every alignment axis", () => {
    expect(
      anchoredTextDrawingRect(
        { x: 10, y: 20, align: "left", baseline: "top" },
        30,
        10,
      ),
    ).toEqual({ x: 10, y: 20, width: 30, height: 10 });
    expect(
      anchoredTextDrawingRect(
        { x: 10, y: 20, align: "center", baseline: "middle" },
        30,
        10,
      ),
    ).toEqual({ x: -5, y: 15, width: 30, height: 10 });
    expect(
      anchoredTextDrawingRect(
        { x: 10, y: 20, align: "right", baseline: "bottom" },
        30,
        10,
      ),
    ).toEqual({ x: -20, y: 10, width: 30, height: 10 });
  });

  it("flips note bubbles at pane edges", () => {
    expect(
      computeNoteBubblePlacement(
        { x: 20, y: 40 },
        { width: 50, height: 20 },
        { width: 200, height: 100 },
      ),
    ).toEqual({ x: 28, y: 32, align: "left", baseline: "bottom" });

    expect(
      computeNoteBubblePlacement(
        { x: 190, y: 10 },
        { width: 50, height: 20 },
        { width: 200, height: 100 },
      ),
    ).toEqual({ x: 182, y: 18, align: "right", baseline: "top" });
  });

  it("intersects callout leaders with the bubble edge and suppresses internal leaders", () => {
    expect(
      computeCalloutLeaderEnd(
        { x: 150, y: 50 },
        { x: 100, y: 50 },
        { width: 40, height: 20 },
      ),
    ).toEqual({ x: 120, y: 50 });
    expect(
      computeCalloutLeaderEnd(
        { x: 100, y: 10 },
        { x: 100, y: 50 },
        { width: 40, height: 20 },
      ),
    ).toEqual({ x: 100, y: 40 });
    expect(
      computeCalloutLeaderEnd(
        { x: 105, y: 50 },
        { x: 100, y: 50 },
        { width: 40, height: 20 },
      ),
    ).toBeNull();
  });

  it("applies text edits through overrideOverlay and rejects no-op edits", () => {
    const calls: unknown[] = [];
    const chart = {
      overrideOverlay: (value: unknown) => {
        calls.push(value);
        return true;
      },
    };
    const overlay = {
      id: "drawing-1",
      extendData: { text: "before", objectTree: { label: "kept" } },
    };

    expect(applyTextDrawingTextEdit(chart, overlay, " after ")).toBe(true);
    expect(calls).toEqual([
      {
        id: "drawing-1",
        extendData: { text: "after", objectTree: { label: "kept" } },
      },
    ]);
    expect(applyTextDrawingTextEdit(chart, overlay, "before")).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
