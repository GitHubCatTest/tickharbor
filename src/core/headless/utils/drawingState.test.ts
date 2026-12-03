import { describe, expect, it } from "vitest";
import {
  MAX_PORTABLE_DRAWINGS,
  normalizePortableDrawingEntries,
  normalizePortableDrawingEntry,
} from "./drawingState";

function validDrawing() {
  return {
    name: "segment",
    points: [
      { timestamp: 1_700_000_000_000, value: 100 },
      { timestamp: 1_700_000_600_000, value: 120 },
    ],
    styles: { line: { color: "#fff", size: 2 } },
    lock: false,
    visible: true,
    paneId: "candle_pane",
    zLevel: 3,
  };
}

describe("portable drawing state validation", () => {
  it("accepts and copies a valid drawing exactly", () => {
    const input = validDrawing();
    expect(normalizePortableDrawingEntry(input)).toEqual(input);
  });

  it("rejects unknown drawing tools, malformed points, and extra top-level keys", () => {
    expect(normalizePortableDrawingEntry({ ...validDrawing(), name: "not_a_tool" })).toBeNull();
    expect(
      normalizePortableDrawingEntry({
        ...validDrawing(),
        points: [{ timestamp: Number.NaN, value: 1 }],
      }),
    ).toBeNull();
    expect(normalizePortableDrawingEntry({ ...validDrawing(), id: "injected" })).toBeNull();
  });

  it("rejects prototype-polluting and non-JSON nested values", () => {
    const prototypePayload = JSON.parse(
      '{"name":"segment","points":[{"timestamp":1,"value":2}],"styles":{"__proto__":{"polluted":true}}}',
    );
    expect(normalizePortableDrawingEntry(prototypePayload)).toBeNull();
    expect(
      normalizePortableDrawingEntry({
        ...validDrawing(),
        styles: { callback: () => true },
      }),
    ).toBeNull();
  });

  it("validates lists wholesale and enforces count limits", () => {
    expect(normalizePortableDrawingEntries([validDrawing()])).toHaveLength(1);
    expect(normalizePortableDrawingEntries([validDrawing(), { bad: true }])).toBeNull();
    expect(
      normalizePortableDrawingEntries(Array.from({ length: MAX_PORTABLE_DRAWINGS + 1 }, validDrawing)),
    ).toBeNull();
  });
});
