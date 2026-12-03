import { describe, expect, it } from "vitest";
import type { Chart } from "klinecharts";
import { applyOverlayExtendDataSnapshotForUndo } from "./useUndoRedo";
import {
  cloneOverlayDataValue,
  recordOverlayExtendDataPatch,
  registerOverlayExtendDataUndoRecorder,
} from "../overlays/overlayEditUndo";
import { applyTextDrawingTextEdit } from "../overlays/textDrawing";

describe("overlay extendData undo support", () => {
  it("deep-clones only plain JSON-like data", () => {
    const source = { text: "a", nested: { values: [1, 2] } };
    const cloned = cloneOverlayDataValue(source);
    expect(cloned).toEqual(source);
    expect(cloned).not.toBe(source);
    expect(cloned.nested).not.toBe(source.nested);
    expect(cloned.nested.values).not.toBe(source.nested.values);
  });

  it("ref-counted chart recorders emit exactly one patch until the last unregistration", () => {
    const chart = {} as Chart;
    const patches: unknown[] = [];
    const unregisterFirst = registerOverlayExtendDataUndoRecorder(chart, (patch) => {
      patches.push(patch);
    });
    const unregisterSecond = registerOverlayExtendDataUndoRecorder(chart, (patch) => {
      patches.push({ duplicate: patch });
    });

    recordOverlayExtendDataPatch(chart, { id: "o", before: { text: "a" }, after: { text: "b" } });
    expect(patches).toEqual([{ id: "o", before: { text: "a" }, after: { text: "b" } }]);

    unregisterFirst();
    recordOverlayExtendDataPatch(chart, { id: "o", before: { text: "b" }, after: { text: "c" } });
    expect(patches).toHaveLength(2);

    unregisterSecond();
    recordOverlayExtendDataPatch(chart, { id: "o", before: { text: "c" }, after: { text: "d" } });
    expect(patches).toHaveLength(2);
  });

  it("restores exact snapshots inside the drawing group and strips groupId from overrides", () => {
    const target = {
      id: "drawing-1",
      groupId: "drawing_tools",
      extendData: { text: "after", addedKey: true, nested: { value: 2 } },
    };
    const foreign = {
      id: "drawing-1",
      groupId: "annotations",
      extendData: "foreign",
    };
    const overrides: Record<string, unknown>[] = [];
    let includeForeign = false;
    const chart = {
      getOverlays: (filter?: { id?: string }) => {
        if (filter?.id !== "drawing-1") return [];
        return includeForeign ? [foreign] : [target];
      },
      overrideOverlay: (value: Record<string, unknown>) => {
        overrides.push(value);
        if (!includeForeign) target.extendData = value.extendData;
        return true;
      },
    } as unknown as Chart;

    const before = { text: "before", nested: { value: 1 } };
    expect(applyOverlayExtendDataSnapshotForUndo(chart, "drawing-1", before)).toBe(true);
    expect(target.extendData).toEqual(before);
    expect(target.extendData).not.toBe(before);
    expect(target.extendData).not.toHaveProperty("addedKey");
    expect(overrides).toHaveLength(1);
    expect(overrides[0]).toEqual({ id: "drawing-1", extendData: before });
    expect(overrides[0]).not.toHaveProperty("groupId");

    includeForeign = true;
    expect(applyOverlayExtendDataSnapshotForUndo(chart, "drawing-1", { text: "bad" })).toBe(false);
    expect(foreign.extendData).toBe("foreign");
    expect(overrides).toHaveLength(1);
  });

  it("text edits publish exact deep-cloned undo patches through the chart bridge", () => {
    const patches: Array<{ id: string; before: any; after: any }> = [];
    const chart = {
      overrideOverlay: () => true,
    } as unknown as Chart;
    const unregister = registerOverlayExtendDataUndoRecorder(chart, (patch) => {
      patches.push(patch as { id: string; before: any; after: any });
    });
    const before = { text: "before", nested: { values: [1] } };
    const overlay = { id: "text-1", extendData: before };

    expect(applyTextDrawingTextEdit(chart, overlay, "after")).toBe(true);
    expect(patches).toHaveLength(1);
    expect(patches[0].id).toBe("text-1");
    expect(patches[0].before).toEqual(before);
    expect(patches[0].before).not.toBe(before);
    expect(patches[0].before.nested).not.toBe(before.nested);
    expect(patches[0].after).toEqual({
      text: "after",
      nested: { values: [1] },
    });
    unregister();
  });
});
