import { describe, expect, it } from "vitest";
import {
  buildIndicatorStyleSlots,
  readIndicatorArrayEntry,
  resolveIndicatorSlotStyles,
  writeIndicatorSeriesStyle,
} from "./indicator-style";

const defaultStyles = {
  lines: [
    { color: "#aaaaaa", size: 1, style: "solid" },
    { color: "#bbbbbb", size: 1, style: "solid" },
  ],
  bars: [{ upColor: "#00ff00", downColor: "#ff0000", noChangeColor: "#999999", style: "fill" }],
};

describe("buildIndicatorStyleSlots", () => {
  it("assigns per-type array indexes independently", () => {
    const slots = buildIndicatorStyleSlots([
      { key: "dif", title: "DIF: ", type: "line" },
      { key: "dea", title: "DEA: ", type: "line" },
      { key: "macd", title: "MACD: ", type: "bar" },
      { key: "signal", title: "Signal", type: "line" },
    ]);
    expect(slots.map((slot) => [slot.key, slot.arrayKey, slot.index])).toEqual([
      ["dif", "lines", 0],
      ["dea", "lines", 1],
      ["macd", "bars", 0],
      ["signal", "lines", 2],
    ]);
    expect(slots[0].label).toBe("DIF");
  });
});

describe("indicator style array merging", () => {
  const slots = buildIndicatorStyleSlots([
    { key: "one", type: "line" },
    { key: "two", type: "line" },
    { key: "three", type: "line" },
  ]);

  it("reads custom arrays with klinecharts modulo semantics", () => {
    const override = { lines: [{ color: "#ffffff" }] };
    expect(readIndicatorArrayEntry(defaultStyles, override, "lines", 0)).toEqual({ color: "#ffffff" });
    expect(readIndicatorArrayEntry(defaultStyles, override, "lines", 2)).toEqual({ color: "#ffffff" });
  });

  it("materializes sibling entries when editing one series so modulo behavior cannot recolor them", () => {
    const next = writeIndicatorSeriesStyle(
      undefined,
      defaultStyles,
      slots,
      "two",
      { color: "#ff00ff", size: 2 },
    ) as { lines: Record<string, unknown>[] };
    expect(next.lines).toHaveLength(3);
    expect(next.lines[0]).toEqual({ color: "#aaaaaa", size: 1, style: "solid" });
    expect(next.lines[1]).toEqual({ color: "#ff00ff", size: 2, style: "solid" });
    expect(next.lines[2]).toEqual({ color: "#aaaaaa", size: 1, style: "solid" });
  });

  it("preserves the effective repeated custom style of untouched siblings", () => {
    const first = writeIndicatorSeriesStyle(undefined, defaultStyles, slots, "one", { color: "#111111" });
    const second = writeIndicatorSeriesStyle(first, defaultStyles, slots, "three", { size: 3 }) as {
      lines: Record<string, unknown>[];
    };
    expect(second.lines[0].color).toBe("#111111");
    expect(second.lines[1].color).toBe("#bbbbbb");
    expect(second.lines[2].size).toBe(3);
  });

  it("resolves display values for every slot", () => {
    const resolved = resolveIndicatorSlotStyles(defaultStyles, undefined, slots);
    expect(resolved.one.color).toBe("#aaaaaa");
    expect(resolved.three.color).toBe("#aaaaaa");
  });
});
