import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SCRIPT_TEMPLATES } from "./script-templates";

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

describe("script editor locale parity", () => {
  it("keeps the se key tree aligned across en, vi, and zh", () => {
    const expected = flattenKeys(chartLocale("en").se).sort();
    expect(expected.length).toBeGreaterThan(0);
    for (const language of ["vi", "zh"]) {
      expect(flattenKeys(chartLocale(language).se).sort()).toEqual(expected);
    }
  });

  it("has a localized name for every built-in template in every language", () => {
    for (const language of ["en", "vi", "zh"]) {
      const se = chartLocale(language).se as Record<string, unknown>;
      const templates = se.templates as Record<string, unknown>;
      for (const template of SCRIPT_TEMPLATES) {
        expect(typeof templates[template.key]).toBe("string");
        expect((templates[template.key] as string).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("has no empty se translations", () => {
    for (const language of ["en", "vi", "zh"]) {
      const se = chartLocale(language).se as Record<string, unknown>;
      for (const key of flattenKeys(se)) {
        const value = key
          .split(".")
          .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)?.[part],
            se,
          );
        if (typeof value === "string") {
          expect(value.trim().length, `${language}:${key}`).toBeGreaterThan(0);
        }
      }
    }
  });
});
