import { describe, expect, it } from "vitest";
import {
  OBJECT_TREE_METADATA_KEY,
  buildObjectTreeDuplicateCreate,
  buildObjectTreeGroups,
  canWriteObjectTreeLabel,
  cloneObjectTreeDataValue,
  computeObjectTreeZOrderPatches,
  computeObjectTreeZOrderStepPatches,
  extractObjectTreePointMeta,
  humanizeObjectTreeTypeName,
  normalizeObjectTreeLabel,
  objectTreeCategoryKey,
  rangeObjectTreeSelection,
  readObjectTreeLabel,
  toggleObjectTreeSelectionId,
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

describe("object-tree point metadata", () => {
  it("extracts the price of exactly-one-point drawings only", () => {
    expect(extractObjectTreePointMeta([{ timestamp: 1, value: 64250.5 }])).toEqual({
      pointCount: 1,
      singlePointValue: 64250.5,
    });
    expect(
      extractObjectTreePointMeta([
        { timestamp: 1, value: 100 },
        { timestamp: 2, value: 200 },
      ]),
    ).toEqual({ pointCount: 2 });
    expect(extractObjectTreePointMeta([])).toEqual({ pointCount: 0 });
  });

  it("ignores non-array and non-finite point data instead of throwing", () => {
    expect(extractObjectTreePointMeta(undefined)).toBeUndefined();
    expect(extractObjectTreePointMeta("points")).toBeUndefined();
    expect(extractObjectTreePointMeta([{ timestamp: 1, value: Number.NaN }])).toEqual({
      pointCount: 1,
    });
    expect(extractObjectTreePointMeta([null])).toEqual({ pointCount: 1 });
  });

  it("surfaces point metadata on built tree items", () => {
    const groups = buildObjectTreeGroups([
      overlay({ id: "hline", name: "horizontalLine", points: [{ timestamp: 5, value: 42 }] }),
      overlay({ id: "seg", name: "segment" }),
    ]);
    const items = groups.flatMap((group) => group.items);
    const hline = items.find((item) => item.id === "hline");
    const seg = items.find((item) => item.id === "seg");
    expect(hline).toMatchObject({ pointCount: 1, singlePointValue: 42 });
    expect(seg?.pointCount).toBeUndefined();
    expect(seg?.singlePointValue).toBeUndefined();
  });
});

describe("object-tree multi-selection helpers", () => {
  it("toggles ids without mutating the input selection", () => {
    const selected = ["a", "b"];
    expect(toggleObjectTreeSelectionId(selected, "c")).toEqual(["a", "b", "c"]);
    expect(toggleObjectTreeSelectionId(selected, "a")).toEqual(["b"]);
    expect(selected).toEqual(["a", "b"]);
  });

  it("computes inclusive shift ranges in either direction over the rendered order", () => {
    const order = ["a", "b", "c", "d", "e"];
    expect(rangeObjectTreeSelection(order, "b", "d")).toEqual(["b", "c", "d"]);
    expect(rangeObjectTreeSelection(order, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rangeObjectTreeSelection(order, "c", "c")).toEqual(["c"]);
  });

  it("falls back to the target alone when the anchor is unknown or outside the order", () => {
    const order = ["a", "b", "c"];
    expect(rangeObjectTreeSelection(order, null, "b")).toEqual(["b"]);
    expect(rangeObjectTreeSelection(order, "collapsed-row", "b")).toEqual(["b"]);
    expect(rangeObjectTreeSelection(order, "a", "missing")).toEqual([]);
  });
});

describe("object-tree z-order patches", () => {
  const pane = "candle_pane";
  const zOverlay = (id: string, zLevel: number, paneId = pane) => ({ id, zLevel, paneId });

  it("raises targets above every non-target in the pane, preserving relative order", () => {
    const patches = computeObjectTreeZOrderPatches(
      [zOverlay("a", 0), zOverlay("b", 1), zOverlay("c", 2), zOverlay("other", 3)],
      ["a", "b"],
      "front",
    );
    expect(patches).toEqual([
      { id: "a", zLevel: 4 },
      { id: "b", zLevel: 5 },
    ]);
  });

  it("drops targets below every non-target for send-to-back", () => {
    const patches = computeObjectTreeZOrderPatches(
      [zOverlay("a", 2), zOverlay("b", 3), zOverlay("other", 1)],
      ["a", "b"],
      "back",
    );
    // boundary = 1 (the non-target), so the two targets land at -1 and 0,
    // keeping a below b — repeated send-to-back of other objects correctly
    // stacks underneath again.
    expect(patches).toEqual([
      { id: "a", zLevel: -1 },
      { id: "b", zLevel: 0 },
    ]);
  });

  it("is a no-op when targets already satisfy the direction", () => {
    expect(
      computeObjectTreeZOrderPatches(
        [zOverlay("a", 5), zOverlay("other", 2)],
        ["a"],
        "front",
      ),
    ).toEqual([]);
    expect(
      computeObjectTreeZOrderPatches(
        [zOverlay("a", 0), zOverlay("other", 2)],
        ["a"],
        "back",
      ),
    ).toEqual([]);
  });

  it("is a no-op when the pane has nothing to order against", () => {
    expect(computeObjectTreeZOrderPatches([zOverlay("a", 0)], ["a"], "front")).toEqual([]);
  });

  it("scopes stacking per pane and skips unchanged zLevels", () => {
    const patches = computeObjectTreeZOrderPatches(
      [
        zOverlay("main-a", 0),
        zOverlay("main-other", 2),
        zOverlay("sub-a", 0, "sub_pane"),
        zOverlay("sub-other", 1, "sub_pane"),
      ],
      ["main-a", "sub-a"],
      "front",
    );
    expect(patches).toEqual([
      { id: "main-a", zLevel: 3 },
      { id: "sub-a", zLevel: 2 },
    ]);
  });

  it("handles equal zLevels deterministically without scrambling target order", () => {
    const patches = computeObjectTreeZOrderPatches(
      [zOverlay("a", 1), zOverlay("b", 1), zOverlay("other", 2)],
      ["a", "b"],
      "front",
    );
    expect(patches).toEqual([
      { id: "a", zLevel: 3 },
      { id: "b", zLevel: 4 },
    ]);
  });
});

describe("object-tree one-step z-order patches", () => {
  const pane = "candle_pane";
  const zOverlay = (id: string, zLevel: number, paneId = pane) => ({ id, zLevel, paneId });

  it("moves a target exactly one step forward, past the nearest non-target above", () => {
    const patches = computeObjectTreeZOrderStepPatches(
      [zOverlay("a", 0), zOverlay("neighbor", 1), zOverlay("top", 2)],
      ["a"],
      "forward",
    );
    // Crosses "neighbor" (z=1) but must stay below "top" (z=2): midpoint.
    expect(patches).toEqual([{ id: "a", zLevel: 1.5 }]);
  });

  it("steps forward beyond the highest overlay with whole increments when unbounded", () => {
    const patches = computeObjectTreeZOrderStepPatches(
      [zOverlay("a", 0), zOverlay("neighbor", 3)],
      ["a"],
      "forward",
    );
    expect(patches).toEqual([{ id: "a", zLevel: 4 }]);
  });

  it("moves a target exactly one step backward, below the nearest non-target", () => {
    const patches = computeObjectTreeZOrderStepPatches(
      [zOverlay("bottom", 0), zOverlay("neighbor", 1), zOverlay("a", 2)],
      ["a"],
      "backward",
    );
    // Crosses "neighbor" (z=1) but stays above "bottom" (z=0): midpoint.
    expect(patches).toEqual([{ id: "a", zLevel: 0.5 }]);
  });

  it("steps backward below the lowest overlay with whole decrements when unbounded", () => {
    const patches = computeObjectTreeZOrderStepPatches(
      [zOverlay("neighbor", 3), zOverlay("a", 5)],
      ["a"],
      "backward",
    );
    expect(patches).toEqual([{ id: "a", zLevel: 2 }]);
  });

  it("is a no-op when nothing non-target remains in the step direction", () => {
    expect(
      computeObjectTreeZOrderStepPatches(
        [zOverlay("other", 0), zOverlay("a", 5)],
        ["a"],
        "forward",
      ),
    ).toEqual([]);
    expect(
      computeObjectTreeZOrderStepPatches(
        [zOverlay("a", 0), zOverlay("other", 5)],
        ["a"],
        "backward",
      ),
    ).toEqual([]);
  });

  it("is a no-op when the pane contains only targets", () => {
    expect(
      computeObjectTreeZOrderStepPatches(
        [zOverlay("a", 0), zOverlay("b", 1)],
        ["a", "b"],
        "forward",
      ),
    ).toEqual([]);
  });

  it("skips other targets while scanning so a multi-selection moves as a unit", () => {
    // a and b are both selected; the non-target directly above the pair is
    // "neighbor". Neither target should cross the other.
    const patches = computeObjectTreeZOrderStepPatches(
      [zOverlay("a", 0), zOverlay("b", 1), zOverlay("neighbor", 2), zOverlay("ceiling", 3)],
      ["a", "b"],
      "forward",
    );
    expect(patches).toHaveLength(2);
    const aPatch = patches.find((patch) => patch.id === "a")!;
    const bPatch = patches.find((patch) => patch.id === "b")!;
    // Both fit strictly inside (2, 3), a below b — relative order preserved.
    expect(aPatch.zLevel).toBeGreaterThan(2);
    expect(aPatch.zLevel).toBeLessThan(bPatch.zLevel);
    expect(bPatch.zLevel).toBeLessThan(3);
  });

  it("never overtakes more than one strict stacking position per invocation", () => {
    // Repeating the step after applying the first patch must cross exactly
    // the next overlay — simulate two sequential steps.
    const first = computeObjectTreeZOrderStepPatches(
      [zOverlay("a", 0), zOverlay("n1", 1), zOverlay("n2", 2), zOverlay("n3", 3)],
      ["a"],
      "forward",
    );
    expect(first).toEqual([{ id: "a", zLevel: 1.5 }]);
    const second = computeObjectTreeZOrderStepPatches(
      [zOverlay("a", 1.5), zOverlay("n1", 1), zOverlay("n2", 2), zOverlay("n3", 3)],
      ["a"],
      "forward",
    );
    expect(second).toEqual([{ id: "a", zLevel: 2.5 }]);
    // After the second step a sits between n2 and n3 — exactly two strict
    // positions above its start, never more.
  });

  it("scopes steps per pane", () => {
    const patches = computeObjectTreeZOrderStepPatches(
      [
        zOverlay("main-a", 0),
        zOverlay("main-n", 1),
        zOverlay("sub-a", 0, "sub_pane"),
        zOverlay("sub-n", 2, "sub_pane"),
      ],
      ["main-a", "sub-a"],
      "forward",
    );
    expect(patches).toEqual([
      { id: "main-a", zLevel: 2 },
      { id: "sub-a", zLevel: 3 },
    ]);
  });
});

describe("object-tree duplication", () => {
  it("deep-clones plain point/style/extendData so copies never share mutable data", () => {
    const source = {
      name: "segment",
      paneId: "candle_pane",
      points: [{ timestamp: 1, value: 2 }],
      styles: { line: { color: "red" } },
      extendData: { objectTree: { label: "breakout" } },
      lock: true,
      visible: false,
      mode: "weak_magnet",
    };
    const create = buildObjectTreeDuplicateCreate(source);
    expect(create).toMatchObject({
      name: "segment",
      paneId: "candle_pane",
      lock: true,
      visible: false,
      mode: "weak_magnet",
    });
    expect(create).not.toHaveProperty("id");
    expect(create).not.toHaveProperty("groupId");
    expect(create).not.toHaveProperty("zLevel");
    const createPoints = create!.points as unknown[];
    expect(createPoints).toEqual(source.points);
    expect(createPoints).not.toBe(source.points);
    expect(createPoints[0]).not.toBe(source.points[0]);
    expect(create!.styles).not.toBe(source.styles);
    expect(create!.extendData).not.toBe(source.extendData);
  });

  it("refuses sources without a usable template name or pane", () => {
    expect(buildObjectTreeDuplicateCreate({ name: "", paneId: "candle_pane" })).toBeNull();
    expect(buildObjectTreeDuplicateCreate({ name: "segment", paneId: "" })).toBeNull();
  });

  it("preserves class instances by reference while cloning plain data", () => {
    class HostBlob {
      constructor(public readonly payload: number) {}
    }
    const blob = new HostBlob(7);
    const cloned = cloneObjectTreeDataValue({ blob, nested: { list: [1, 2] } });
    expect(cloned.blob).toBe(blob);
    expect(cloned.nested).not.toBeUndefined();
    expect(cloned.nested.list).toEqual([1, 2]);
  });
});
