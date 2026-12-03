import { describe, expect, it } from "vitest";
import type { Chart } from "klinecharts";
import { applyOverlayStyleSnapshotForUndo } from "./useUndoRedo";

function chartWithOverlay(overlay: Record<string, any>) {
  const calls: Record<string, unknown>[] = [];
  const chart = {
    getOverlays: (filter?: { id?: string }) => (filter?.id === overlay.id ? [overlay] : []),
    overrideOverlay: (patch: Record<string, unknown>) => {
      calls.push(patch);
      if (typeof patch.mode === "string") overlay.mode = patch.mode;
      return true;
    },
  } as unknown as Chart;
  return { chart, calls };
}

describe("applyOverlayStyleSnapshotForUndo", () => {
  it("replaces styles instead of merging so removed keys are restored", () => {
    const overlay = {
      id: "drawing-1",
      groupId: "drawing_tools",
      styles: { line: { color: "#ff0000" }, text: { color: "#ffffff" } },
      mode: "normal",
    };
    const { chart, calls } = chartWithOverlay(overlay);
    const snapshotStyles = { text: { color: "#00ff00" } };

    expect(applyOverlayStyleSnapshotForUndo(chart, overlay.id, {
      styles: snapshotStyles,
      mode: "weak_magnet",
    })).toBe(true);

    expect(overlay.styles).toEqual(snapshotStyles);
    expect(overlay.styles).not.toBe(snapshotStyles);
    expect(overlay.styles.line).toBeUndefined();
    expect(overlay.mode).toBe("weak_magnet");
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toHaveProperty("groupId");
    expect(calls[0]).not.toHaveProperty("styles");
  });

  it("uses an empty style object for an initially unstyled overlay and refuses foreign groups", () => {
    const overlay = { id: "drawing-1", groupId: "drawing_tools", styles: { line: { color: "#ff0000" } }, mode: "strong_magnet" };
    const { chart } = chartWithOverlay(overlay);
    expect(applyOverlayStyleSnapshotForUndo(chart, overlay.id, { styles: null, mode: "normal" })).toBe(true);
    expect(overlay.styles).toEqual({});

    const foreign = { id: "foreign", groupId: "order_lines", styles: {}, mode: "normal" };
    const foreignHarness = chartWithOverlay(foreign);
    expect(applyOverlayStyleSnapshotForUndo(foreignHarness.chart, foreign.id, { styles: { line: { color: "#fff" } }, mode: "normal" })).toBe(false);
    expect(foreignHarness.calls).toHaveLength(0);
    expect(foreign.styles).toEqual({});
  });
});

describe("applyOverlayStyleSnapshotForUndo flag and z-order captures", () => {
  it("applies visible/lock/zLevel without touching styles when the styles key is absent", () => {
    const overlay = {
      id: "drawing-1",
      groupId: "drawing_tools",
      styles: { line: { color: "#ff0000" } },
      mode: "weak_magnet",
    };
    const { chart, calls } = chartWithOverlay(overlay);
    const stylesBefore = overlay.styles;

    expect(
      applyOverlayStyleSnapshotForUndo(chart, overlay.id, {
        visible: false,
        lock: true,
        zLevel: 7,
      }),
    ).toBe(true);

    // Styles are not replaced (identity preserved) because flag patches omit
    // the styles key entirely — undoing a bulk hide must not wipe custom styles.
    expect(overlay.styles).toBe(stylesBefore);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ visible: false, lock: true, zLevel: 7 });
    // mode still rides along as the overlay's current mode (a no-op write).
    expect(calls[0]).toMatchObject({ mode: "weak_magnet" });
  });

  it("omits flag keys that the snapshot does not capture", () => {
    const overlay = {
      id: "drawing-1",
      groupId: "drawing_tools",
      styles: {},
      mode: "normal",
    };
    const { chart, calls } = chartWithOverlay(overlay);

    applyOverlayStyleSnapshotForUndo(chart, overlay.id, { visible: true });

    expect(calls[0]).toHaveProperty("visible", true);
    expect(calls[0]).not.toHaveProperty("lock");
    expect(calls[0]).not.toHaveProperty("zLevel");
  });
});
