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

function leafStrings(value: unknown, prefix = ""): Array<[string, string]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [[prefix, typeof value === "string" ? value : ""]];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leafStrings(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("backtesting locale parity", () => {
  it("keeps the bt key tree aligned across en, vi, and zh", () => {
    const expected = flattenKeys(chartLocale("en").bt).sort();
    expect(expected.length).toBeGreaterThan(0);
    for (const language of ["vi", "zh"]) {
      expect(flattenKeys(chartLocale(language).bt).sort()).toEqual(expected);
    }
  });

  it("never leaves bt translations empty in any language", () => {
    for (const language of ["en", "vi", "zh"]) {
      const empty = leafStrings(chartLocale(language).bt)
        .filter(([, value]) => value.trim() === "")
        .map(([key]) => key);
      expect(empty).toEqual([]);
    }
  });

  it("contains the control, validation, sweep, and comparison keys used by the lab", () => {
    const keys = new Set(flattenKeys(chartLocale("en").bt));
    const metricKeys = [
      "netProfit",
      "totalReturnPct",
      "finalEquity",
      "profitFactor",
      "winRate",
      "expectancy",
      "sharpeRatio",
      "sortinoRatio",
      "calmarRatio",
      "maxDrawdownPct",
    ].map((key) => `lab.metrics.${key}`);
    const validationKeys = [
      "positiveFinite",
      "nonNegativeFinite",
      "atLeastOneValue",
      "tooManyValues",
      "nonNumericValue",
      "integerValues",
      "minimumValue",
      "maximumValue",
      "feeTooHigh",
      "slippageTooHigh",
      "percentSizeTooHigh",
      "sweepCap",
      "crossoverOrder",
      "rsiThresholdOrder",
      "noValidCombinations",
      "invalidConfiguration",
      "minCandles",
      "chartDataUnavailable",
      "invalidParameterSet",
      "sweepCancelled",
      "runFailed",
    ].map((key) => `lab.errors.${key}`);
    const comparisonKeys = [
      "netProfit",
      "totalReturnPct",
      "maxDrawdownPct",
      "winRate",
      "profitFactor",
      "sharpeRatio",
      "totalTrades",
    ].map((key) => `compare.metrics.${key}`);
    const required = [
      "lab.workbench",
      "lab.runBacktest",
      "lab.runSweep",
      "lab.parameterHelp",
      "lab.sweepWarning",
      "lab.staleResults",
      "sweep.panel",
      "sweep.overfitWarning",
      "compare.title",
      "compare.description",
      ...metricKeys,
      ...validationKeys,
      ...comparisonKeys,
    ];

    for (const key of required) {
      expect(keys.has(key), `missing bt.${key}`).toBe(true);
    }
  });

  it("keeps interpolation placeholders consistent across languages", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();
    const enEntries = new Map(leafStrings(chartLocale("en").bt));
    for (const language of ["vi", "zh"]) {
      for (const [key, value] of leafStrings(chartLocale(language).bt)) {
        const reference = enEntries.get(key);
        if (reference == null) continue;
        expect(placeholders(value), `${language}:${key}`).toEqual(placeholders(reference));
      }
    }
  });
});
