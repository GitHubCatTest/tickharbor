import { describe, expect, it } from "vitest";
import { DRAWING_CATEGORIES } from "@/core/headless/data/drawings";
import { DRAWING_HOTKEY_TOOLS } from "./drawing-hotkeys";

describe("drawing keyboard shortcuts", () => {
  it("maps Alt drawing shortcuts to registered tool names rather than locale keys", () => {
    expect(DRAWING_HOTKEY_TOOLS).toEqual({
      t: "straightLine",
      h: "horizontalStraightLine",
      v: "verticalStraightLine",
      r: "rect",
      f: "fibonacciLine",
      p: "priceLine",
    });
    const knownTools = new Set(
      DRAWING_CATEGORIES.flatMap((category) => category.tools.map((tool) => tool.name)),
    );
    for (const tool of Object.values(DRAWING_HOTKEY_TOOLS)) {
      expect(knownTools.has(tool)).toBe(true);
    }
  });
});
