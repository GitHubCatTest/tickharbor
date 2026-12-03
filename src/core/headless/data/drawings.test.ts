import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Chart } from "klinecharts";
import { DRAWING_CATEGORIES } from "./drawings";
import anchoredText from "../overlays/anchoredText";
import note from "../overlays/note";
import callout from "../overlays/callout";
import pitchfork from "../overlays/pitchfork";
import schiffPitchfork from "../overlays/schiffPitchfork";
import modifiedSchiffPitchfork from "../overlays/modifiedSchiffPitchfork";
import fibonacciTimeZone from "../overlays/fibonacciTimeZone";
import { serializeChartLayout } from "../provider/layouts";
import { parseLayoutImport, serializeLayoutEntry } from "../utils/layoutTransfer";

const NEW_TEMPLATES = {
  anchoredText,
  note,
  callout,
  pitchfork,
  schiffPitchfork,
  modifiedSchiffPitchfork,
  fibonacciTimeZone,
} as const;

const EXPECTED_TOTAL_STEPS = {
  anchoredText: 2,
  note: 2,
  callout: 3,
  pitchfork: 4,
  schiffPitchfork: 4,
  modifiedSchiffPitchfork: 4,
  fibonacciTimeZone: 3,
} as const;

function catalogEntry(name: string) {
  return DRAWING_CATEGORIES.flatMap((category) =>
    category.tools.map((tool) => ({ ...tool, category: category.key })),
  ).find((tool) => tool.name === name);
}

describe("drawing catalog registration and serialization", () => {
  it("catalog entries reference real templates with the expected interaction arity", () => {
    for (const [name, template] of Object.entries(NEW_TEMPLATES) as Array<
      [keyof typeof NEW_TEMPLATES, (typeof NEW_TEMPLATES)[keyof typeof NEW_TEMPLATES]]
    >) {
      const entry = catalogEntry(name);
      expect(entry, `${name} catalog entry`).toBeTruthy();
      expect(template.name).toBe(name);
      expect(template.totalStep).toBe(EXPECTED_TOTAL_STEPS[name]);
      expect(template.needDefaultPointFigure).toBe(true);
      expect(typeof template.createPointFigures).toBe("function");
    }

    expect(catalogEntry("pitchfork")?.category).toBe("moreLine");
    expect(catalogEntry("fibonacciTimeZone")?.category).toBe("fibonacci");
    expect(catalogEntry("anchoredText")?.category).toBe("annotation");
  });

  it("overlay barrel exports the new templates so registerExtensions picks them up", () => {
    const barrel = readFileSync(
      new URL("../overlays/index.ts", import.meta.url),
      "utf8",
    );
    for (const name of Object.keys(NEW_TEMPLATES)) {
      expect(barrel).toContain(`export { default as ${name} } from "./${name}"`);
    }
  });

  it("has no duplicate drawing names or locale keys", () => {
    const tools = DRAWING_CATEGORIES.flatMap((category) => category.tools);
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
    expect(new Set(tools.map((tool) => tool.localeKey)).size).toBe(tools.length);
  });

  it("has en/vi/zh labels for every new catalog tool", () => {
    for (const language of ["en", "vi", "zh"]) {
      const locale = JSON.parse(
        readFileSync(new URL(`../../../../public/locales/${language}/chart.json`, import.meta.url), "utf8"),
      );
      for (const name of Object.keys(NEW_TEMPLATES)) {
        const entry = catalogEntry(name)!;
        expect(
          locale.draw.tool[entry.localeKey],
          `${language} label for ${entry.localeKey}`,
        ).toBeTruthy();
      }
    }
  });

  it("default text extendData is JSON-safe and independent per serialization round trip", () => {
    for (const template of [anchoredText, note, callout]) {
      const serialized = JSON.parse(JSON.stringify(template.extendData));
      expect(serialized).toEqual(template.extendData);
      expect(typeof serialized.text).toBe("string");
      expect(serialized.text.length).toBeGreaterThan(0);
    }
  });

  it("templates emit finite canvas figures for deterministic representative anchors", () => {
    const cases: Array<[string, (typeof NEW_TEMPLATES)[keyof typeof NEW_TEMPLATES], Array<{ x: number; y: number }>]> = [
      ["anchoredText", anchoredText, [{ x: 60, y: 50 }]],
      ["note", note, [{ x: 60, y: 50 }]],
      ["callout", callout, [{ x: 30, y: 80 }, { x: 100, y: 40 }]],
      [
        "pitchfork",
        pitchfork,
        [
          { x: 20, y: 100 },
          { x: 100, y: 40 },
          { x: 140, y: 100 },
        ],
      ],
      ["fibonacciTimeZone", fibonacciTimeZone, [{ x: 10, y: 20 }, { x: 30, y: 40 }]],
    ];

    for (const [name, template, coordinates] of cases) {
      const figures = template.createPointFigures?.({
        chart: {},
        overlay: {
          extendData: template.extendData,
          styles: template.styles ?? null,
        },
        coordinates,
        bounding: { width: 240, height: 160 },
        xAxis: null,
        yAxis: null,
      } as any);
      expect(Array.isArray(figures), name).toBe(true);
      expect((figures as unknown[]).length, name).toBeGreaterThan(0);
      const serialized = JSON.stringify(figures);
      expect(serialized).not.toContain("NaN");
      expect(serialized).not.toContain("Infinity");
    }
  });

  it("layout serialization preserves new drawing points, extendData and interaction flags", () => {
    const drawing = {
      id: "overlay-1",
      groupId: "drawing_tools",
      name: "callout",
      paneId: "candle_pane",
      points: [
        { timestamp: 1_700_000_000_000, value: 101.5 },
        { timestamp: 1_700_000_600_000, value: 108.25 },
      ],
      styles: { text: { color: "#ffffff" } },
      extendData: { text: "breakout retest" },
      lock: true,
      visible: false,
      mode: "weak_magnet",
      zLevel: 3,
    };
    const chart = {
      getIndicators: () => [],
      getOverlays: (filter?: { groupId?: string }) =>
        filter?.groupId === "drawing_tools" ? [drawing] : [],
    } as unknown as Chart;

    const state = serializeChartLayout({
      chart,
      symbol: "BTCUSDT",
      period: "1h",
      indicatorAxes: {},
    });
    expect(state).toBeTruthy();
    const roundTripped = JSON.parse(JSON.stringify(state!.drawings[0]));
    expect(roundTripped).toMatchObject({
      name: "callout",
      points: drawing.points,
      extendData: { text: "breakout retest" },
      lock: true,
      visible: false,
      mode: "weak_magnet",
      paneId: "candle_pane",
      zLevel: 3,
    });

    // Portable layout import/export uses the same controlled drawing schema;
    // the JSON-only text payload must round-trip without validation warnings.
    const portable = serializeLayoutEntry({ name: "drawing-test", state: state! });
    expect(portable.ok).toBe(true);
    if (portable.ok) {
      const imported = parseLayoutImport(portable.json);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.layout.state.drawings[0]).toMatchObject({
          name: "callout",
          extendData: { text: "breakout retest" },
        });
      }
    }
  });
});
