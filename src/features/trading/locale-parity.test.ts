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

describe("paper trading locale parity", () => {
  it("keeps the complete paper workflow key tree aligned across en, vi, and zh", () => {
    const expected = flattenKeys(chartLocale("en").paper).sort();
    for (const language of ["vi", "zh"]) {
      expect(flattenKeys(chartLocale(language).paper).sort()).toEqual(expected);
    }
  });

  it("keeps quick-chart trading keys aligned across en, vi, and zh", () => {
    const expected = flattenKeys(chartLocale("en").trade).sort();
    for (const language of ["vi", "zh"]) {
      expect(flattenKeys(chartLocale(language).trade).sort()).toEqual(expected);
    }
  });
});
