import { beforeEach, describe, expect, it } from "vitest";
import {
  createDrawingPreset,
  createIndicatorPreset,
  deletePreset,
  exportPresetLibraryJson,
  getPresetSnapshot,
  importPresetLibraryJson,
  renamePreset,
  resetPresetStoreForTests,
  setActiveDrawingPreset,
  updateDrawingPreset,
  updateIndicatorPreset,
} from "./store";
import { createPresetExportJson } from "./import-export";

beforeEach(() => {
  resetPresetStoreForTests();
});

describe("drawing preset store operations", () => {
  it("creates, renames, updates, activates, and deletes drawing presets", () => {
    const created = createDrawingPreset(" Trend ", { lineColor: "#fff", lineWidth: 1 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.name).toBe("Trend");
    expect(getPresetSnapshot().drawing).toHaveLength(1);

    const renamed = renamePreset("drawing", created.value.id, "Breakout");
    expect(renamed.ok).toBe(true);
    expect(getPresetSnapshot().drawing[0].name).toBe("Breakout");

    const updated = updateDrawingPreset(created.value.id, { lineColor: "#ff0000", lineStyle: "dashed" });
    expect(updated.ok).toBe(true);
    expect(getPresetSnapshot().drawing[0].style).toEqual({ lineColor: "#ff0000", lineStyle: "dashed" });

    setActiveDrawingPreset(created.value.id);
    expect(getPresetSnapshot().activeDrawingPresetId).toBe(created.value.id);

    const deleted = deletePreset("drawing", created.value.id);
    expect(deleted.ok).toBe(true);
    expect(getPresetSnapshot().drawing).toHaveLength(0);
    expect(getPresetSnapshot().activeDrawingPresetId).toBeNull();
  });

  it("rejects duplicate drawing names case-insensitively and invalid updates", () => {
    expect(createDrawingPreset("Setup", { lineColor: "#fff" }).ok).toBe(true);
    expect(createDrawingPreset(" setup ", { lineColor: "#000" }).ok).toBe(false);
    expect(updateDrawingPreset("missing", { lineColor: "#fff" }).ok).toBe(false);
    const existing = getPresetSnapshot().drawing[0];
    expect(updateDrawingPreset(existing.id, { lineWidth: -1 }).ok).toBe(false);
  });
});

describe("indicator preset store operations", () => {
  it("validates exact built-in parameter lengths", () => {
    expect(createIndicatorPreset("RSI fast", "RSI", [5, 9, 14]).ok).toBe(true);
    expect(createIndicatorPreset("RSI bad", "RSI", [14]).ok).toBe(false);
    expect(createIndicatorPreset("Unknown", "NO_SUCH_INDICATOR", []).ok).toBe(false);
  });

  it("validates enum options for custom indicator schemas", () => {
    expect(createIndicatorPreset("VPVR left", "VPVR", [48, 70, 1, 0]).ok).toBe(true);
    expect(createIndicatorPreset("VPVR invalid", "VPVR", [48, 70, 2, 0]).ok).toBe(false);
  });

  it("updates params and styles and removes a style object when omitted", () => {
    const created = createIndicatorPreset("RSI", "RSI", [5, 9, 14], {
      lines: [{ color: "#ffffff", size: 2, style: "solid" }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(getPresetSnapshot().indicator[0].styles).toBeDefined();

    const updated = updateIndicatorPreset(created.value.id, [6, 12, 24]);
    expect(updated.ok).toBe(true);
    expect(getPresetSnapshot().indicator[0].calcParams).toEqual([6, 12, 24]);
    expect(getPresetSnapshot().indicator[0].styles).toBeUndefined();
  });

  it("scopes duplicate names per indicator rather than globally", () => {
    expect(createIndicatorPreset("Default", "RSI", [6, 12, 24]).ok).toBe(true);
    expect(createIndicatorPreset("Default", "EMA", [6, 12, 20]).ok).toBe(true);
    expect(createIndicatorPreset(" default ", "RSI", [6, 12, 24]).ok).toBe(false);
  });
});

describe("preset import/export through the store", () => {
  it("round-trips presets with fresh imported ids and deduplicated names", () => {
    const created = createDrawingPreset("Setup", { lineColor: "#fff" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const exported = exportPresetLibraryJson({ kind: "drawing" });
    const result = importPresetLibraryJson(exported);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.imported).toBe(1);
    expect(result.value.presets[0].id).not.toBe(created.value.id);
    expect(result.value.presets[0].name).toBe("Setup (2)");
    expect(getPresetSnapshot().drawing).toHaveLength(2);
  });

  it("rejects invalid files without changing existing state", () => {
    expect(createDrawingPreset("Keep", { lineColor: "#fff" }).ok).toBe(true);
    const before = getPresetSnapshot();
    expect(importPresetLibraryJson('{"format":"wrong","version":1,"presets":[]}').ok).toBe(false);
    expect(getPresetSnapshot()).toBe(before);
  });

  it("exports only the requested indicator when filtered", () => {
    expect(createIndicatorPreset("RSI", "RSI", [6, 12, 24]).ok).toBe(true);
    expect(createIndicatorPreset("EMA", "EMA", [6, 12, 20]).ok).toBe(true);
    const exported = exportPresetLibraryJson({ kind: "indicator", indicator: "RSI" });
    const parsed = JSON.parse(exported) as { presets: { indicator?: string }[] };
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.presets[0].indicator).toBe("RSI");
  });

  it("accepts exports created independently by the pure serializer", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const text = createPresetExportJson([
      {
        id: "foreign-id",
        kind: "drawing",
        name: "Imported",
        style: { lineColor: "#123456" },
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ], now);
    expect(importPresetLibraryJson(text).ok).toBe(true);
  });
});
