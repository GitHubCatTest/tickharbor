import { beforeEach, describe, expect, it } from "vitest";
import {
  captureDrawingForClipboard,
  hasDrawingClipboard,
  readDrawingClipboard,
  resetDrawingClipboardForTests,
  writeDrawingClipboard,
} from "./drawing-clipboard";

beforeEach(() => {
  resetDrawingClipboardForTests();
});

function sourceOverlay() {
  return {
    name: "segment",
    paneId: "candle_pane",
    points: [{ timestamp: 1000, value: 42.5 }],
    styles: { line: { color: "#ff0000", size: 2 } },
    extendData: { objectTree: { label: "breakout" } },
    lock: false,
    visible: true,
    mode: "normal",
  };
}

describe("drawing clipboard capture", () => {
  it("captures a complete drawing payload as a deep clone", () => {
    const source = sourceOverlay();
    const entry = captureDrawingForClipboard(source);
    expect(entry).toMatchObject({
      name: "segment",
      paneId: "candle_pane",
      lock: false,
      visible: true,
      mode: "normal",
    });
    expect(entry).not.toHaveProperty("id");
    expect(entry).not.toHaveProperty("groupId");
    expect(entry!.points).toEqual(source.points);
    expect(entry!.points).not.toBe(source.points);
    expect(entry!.styles).not.toBe(source.styles);
    expect(entry!.extendData).not.toBe(source.extendData);
  });

  it("refuses overlays without a usable template name or pane", () => {
    expect(captureDrawingForClipboard({ name: "", paneId: "candle_pane" })).toBeNull();
    expect(captureDrawingForClipboard({ name: "segment" })).toBeNull();
  });

  it("freezes the snapshot at copy time — later source mutation cannot leak in", () => {
    const source = sourceOverlay();
    const entry = captureDrawingForClipboard(source)!;
    (source.points[0] as { value: number }).value = 999;
    (source.styles.line as { color: string }).color = "#00ff00";
    expect((entry.points as { value: number }[])[0].value).toBe(42.5);
    expect((entry.styles as { line: { color: string } }).line.color).toBe("#ff0000");
  });
});

describe("drawing clipboard store", () => {
  it("is empty before the first copy", () => {
    expect(hasDrawingClipboard()).toBe(false);
    expect(readDrawingClipboard()).toEqual([]);
  });

  it("round-trips entries and hands out independent clones per read", () => {
    const entry = captureDrawingForClipboard(sourceOverlay())!;
    writeDrawingClipboard([entry]);
    expect(hasDrawingClipboard()).toBe(true);

    const first = readDrawingClipboard();
    const second = readDrawingClipboard();
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    // Mutating one paste payload must not corrupt the stored snapshot.
    (first[0].points as { value: number }[])[0].value = -1;
    expect((readDrawingClipboard()[0].points as { value: number }[])[0].value).toBe(42.5);
  });

  it("isolates the stored snapshot from later mutations of the copied entry", () => {
    const entry = captureDrawingForClipboard(sourceOverlay())!;
    writeDrawingClipboard([entry]);
    (entry.points as { value: number }[])[0].value = 7;
    expect((readDrawingClipboard()[0].points as { value: number }[])[0].value).toBe(42.5);
  });
});
