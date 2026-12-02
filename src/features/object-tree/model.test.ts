import { describe, expect, it } from "vitest";
import {
  OBJECT_TREE_METADATA_KEY,
  buildObjectTreeGroups,
  canWriteObjectTreeLabel,
  humanizeObjectTreeTypeName,
  normalizeObjectTreeLabel,
  objectTreeCategoryKey,
  readObjectTreeLabel,
  visibleObjectTreeIds,
  writeObjectTreeLabel,
  type ObjectTreeOverlayLike,
} from "./model";

function overlay(overrides: Partial<ObjectTreeOverlayLike>): ObjectTreeOverlayLike {
  return {
    id: "overlay-1",
    name: "segment",
    paneId: "candle_pane",
    locked: false,
    visible: true,
    ...overrides,
  };
}

describe("object-tree label normalization and metadata", () => {
  it("normalizes whitespace and caps length without splitting unicode code points", () => {
    expect(normalizeObjectTreeLabel("  breakout\n retest  ", 80)).toBe("breakout retest");
    expect(normalizeObjectTreeLabel("ab🙂cd", 3)).toBe("ab🙂");
    expect(normalizeObjectTreeLabel("   ")).toBe("");
  });

  it("writes a namespaced label without mutating or dropping existing extendData", () => {
    const original = {
      pixels: [{ x: 1, y: 2 }],
      points: [{ timestamp: 10, value: 20 }],
      isDirty: false,
    };
    const result = writeObjectTreeLabel(original, "  Liquidity sweep  ");
    if (!result.supported) throw new Error("expected label write to be supported");

    expect(result.changed).toBe(true);
    expect(result.extendData).not.toBe(original);
    expect(readObjectTreeLabel(result.extendData)).toBe("Liquidity sweep");
    expect((result.extendData as typeof original).pixels).toBe(original.pixels);
    expect(original).not.toHaveProperty(OBJECT_TREE_METADATA_KEY);
  });

  it("clears a label through a null marker while preserving unrelated metadata", () => {
    const labelled = writeObjectTreeLabel(
      { customSetting: 4, [OBJECT_TREE_METADATA_KEY]: { owner: "host" } },
      "range high",
    );
    if (!labelled.supported) throw new Error("expected label write to be supported");

    const cleared = writeObjectTreeLabel(labelled.extendData, "");
    if (!cleared.supported) throw new Error("expected label clear to be supported");

    expect(cleared.changed).toBe(true);
    expect(readObjectTreeLabel(cleared.extendData)).toBeUndefined();
    const extendData = cleared.extendData as Record<string, unknown>;
    expect(extendData.customSetting).toBe(4);
    expect(extendData[OBJECT_TREE_METADATA_KEY]).toEqual({ owner: "host", label: null });
  });

  it("returns an unchanged supported result for no-op writes", () => {
    const result = writeObjectTreeLabel(undefined, "");
    expect(result).toEqual({ supported: true, changed: false, extendData: undefined });

    const labelled = writeObjectTreeLabel(undefined, "breakout");
    if (!labelled.supported) throw new Error("expected label write to be supported");
    const repeated = writeObjectTreeLabel(labelled.extendData, " breakout ");
    expect(repeated).toEqual({
      supported: true,
      changed: false,
      extendData: labelled.extendData,
    });
  });

  it("refuses primitive, array, or conflicting extendData instead of clobbering it", () => {
    expect(canWriteObjectTreeLabel(undefined)).toBe(true);
    expect(canWriteObjectTreeLabel({})).toBe(true);
    expect(canWriteObjectTreeLabel([])).toBe(false);
    expect(canWriteObjectTreeLabel("stroke-data")).toBe(false);
    expect(canWriteObjectTreeLabel({ [OBJECT_TREE_METADATA_KEY]: "foreign" })).toBe(false);

    expect(writeObjectTreeLabel([], "label").supported).toBe(false);
    expect(
      writeObjectTreeLabel({ [OBJECT_TREE_METADATA_KEY]: "foreign" }, "label").supported,
    ).toBe(false);
  });
});

describe("object-tree grouping", () => {
  it("maps known overlay types to their drawing taxonomy categories", () => {
    expect(objectTreeCategoryKey("segment")).toBe("singleLine");
    expect(objectTreeCategoryKey("fibonacciLine")).toBe("fibonacci");
    expect(objectTreeCategoryKey("hostCustomOverlay")).toBe("other");
  });

  it("groups in canonical category order, keeps chart order inside groups, and counts states", () => {
    const groups = buildObjectTreeGroups([
      overlay({ id: "fib-1", name: "fibonacciLine", visible: false, locked: true }),
      overlay({ id: "line-1", name: "segment" }),
      overlay({ id: "custom-1", name: "hostCustomOverlay" }),
      overlay({ id: "line-2", name: "rayLine", visible: false }),
    ]);

    expect(groups.map((group) => group.key)).toEqual(["singleLine", "fibonacci", "other"]);
    expect(groups[0].items.map((item) => item.id)).toEqual(["line-1", "line-2"]);
    expect(groups[0]).toMatchObject({
      totalCount: 2,
      visibleCount: 1,
      hiddenCount: 1,
      lockedCount: 0,
    });
    expect(groups[1]).toMatchObject({ visibleCount: 0, hiddenCount: 1, lockedCount: 1 });
  });

  it("uses custom labels for display while preserving the overlay type label", () => {
    const labelled = writeObjectTreeLabel(undefined, "Opening range");
    if (!labelled.supported) throw new Error("expected label write to be supported");
    const [group] = buildObjectTreeGroups([
      overlay({ id: "shape-1", extendData: labelled.extendData }),
    ]);

    expect(group.items[0]).toMatchObject({
      customLabel: "Opening range",
      displayLabel: "Opening range",
      typeLabel: "Segment",
      canRename: true,
    });
  });

  it("applies label formatter seams and exposes visible ids in tree order", () => {
    const groups = buildObjectTreeGroups(
      [
        overlay({ id: "hidden", name: "unknownA", visible: false }),
        overlay({ id: "shown", name: "unknownB" }),
      ],
      {
        formatTypeLabel: (name) => `type:${name}`,
        formatCategoryLabel: (key) => `category:${key}`,
      },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("category:other");
    expect(groups[0].items.map((item) => item.typeLabel)).toEqual([
      "type:unknownA",
      "type:unknownB",
    ]);
    expect(visibleObjectTreeIds(groups)).toEqual(["shown"]);
  });

  it("marks overlays with incompatible extendData as non-renameable", () => {
    const [group] = buildObjectTreeGroups([
      overlay({ id: "array-data", extendData: [1, 2, 3] }),
    ]);
    expect(group.items[0].canRename).toBe(false);
  });

  it("humanizes camelCase, snake_case, and kebab-case fallback type names", () => {
    expect(humanizeObjectTreeTypeName("fibonacciSpeedResistanceFan")).toBe(
      "Fibonacci Speed Resistance Fan",
    );
    expect(humanizeObjectTreeTypeName("custom_tool-name")).toBe("Custom tool name");
  });
});
