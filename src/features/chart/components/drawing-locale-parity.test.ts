import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return flattenKeys(child, path);
  });
}

function chartLocale(language: string) {
  return JSON.parse(
    readFileSync(join(process.cwd(), "public", "locales", language, "chart.json"), "utf8"),
  ) as Record<string, unknown>;
}

/**
 * Drawing-workflow locale parity: every key tree the drawing interaction,
 * object-tree, preset/default, and shortcut surfaces render must exist in
 * all three shipped locales. A key present in English but missing in vi/zh
 * would fall back untranslated in production.
 */
describe("drawing locale parity", () => {
  const sections = ["ctx", "draw", "objectTree", "presets", "shortcuts"] as const;

  for (const section of sections) {
    it(`keeps the ${section} key tree aligned across en, vi, and zh`, () => {
      const expected = flattenKeys(chartLocale("en")[section]).sort();
      expect(expected.length).toBeGreaterThan(0);
      for (const language of ["vi", "zh"]) {
        expect(flattenKeys(chartLocale(language)[section]).sort()).toEqual(expected);
      }
    });
  }

  it("keeps clipboard/z-order keys used by the drawing context menu in every locale", () => {
    const required = [
      "copy",
      "duplicate",
      "bringForward",
      "sendBackward",
      "bringToFront",
      "sendToBack",
      "hide",
      "show",
    ];
    for (const language of ["en", "vi", "zh"]) {
      const ctx = chartLocale(language).ctx as Record<string, unknown>;
      for (const key of required) {
        expect(typeof ctx[key], `${language}: ctx.${key}`).toBe("string");
        expect((ctx[key] as string).length, `${language}: ctx.${key} non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it("keeps per-tool default preset keys in every locale", () => {
    const required = [
      "saveAsToolDefault",
      "clearToolDefault",
      "toolDefaultSaved",
      "toolDefaultCleared",
      "toolDefaultHint",
    ];
    for (const language of ["en", "vi", "zh"]) {
      const presets = chartLocale(language).presets as Record<string, unknown>;
      for (const key of required) {
        expect(typeof presets[key], `${language}: presets.${key}`).toBe("string");
      }
    }
  });

  it("keeps clipboard shortcut labels in every locale", () => {
    const required = ["copyDrawing", "pasteDrawing", "duplicateDrawing"];
    for (const language of ["en", "vi", "zh"]) {
      const shortcuts = chartLocale(language).shortcuts as Record<string, unknown>;
      for (const key of required) {
        expect(typeof shortcuts[key], `${language}: shortcuts.${key}`).toBe("string");
      }
    }
  });
});
