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

function leafStrings(value: unknown, prefix = ""): Array<[string, string]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [[prefix, typeof value === "string" ? value : ""]];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leafStrings(child, prefix ? `${prefix}.${key}` : key),
  );
}

function chartLocale(language: string) {
  return JSON.parse(
    readFileSync(join(process.cwd(), "public", "locales", language, "chart.json"), "utf8"),
  ) as Record<string, unknown>;
}

describe("alert locale parity", () => {
  it.each(["al", "nc"])("keeps the %s key tree aligned across en, vi, and zh", (section) => {
    const expected = flattenKeys(chartLocale("en")[section]).sort();
    expect(expected.length).toBeGreaterThan(0);
    for (const language of ["vi", "zh"]) {
      expect(flattenKeys(chartLocale(language)[section]).sort()).toEqual(expected);
    }
  });

  it.each(["al", "nc"])("never leaves %s translations empty", (section) => {
    for (const language of ["en", "vi", "zh"]) {
      const empty = leafStrings(chartLocale(language)[section])
        .filter(([, value]) => value.trim() === "")
        .map(([key]) => key);
      expect(empty).toEqual([]);
    }
  });

  it("keeps alert interpolation placeholders consistent across languages", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();
    for (const section of ["al", "nc"]) {
      const enEntries = new Map(leafStrings(chartLocale("en")[section]));
      for (const language of ["vi", "zh"]) {
        for (const [key, value] of leafStrings(chartLocale(language)[section])) {
          const reference = enEntries.get(key);
          if (reference == null) continue;
          expect(placeholders(value), `${language}:${section}.${key}`).toEqual(placeholders(reference));
        }
      }
    }
  });
});
