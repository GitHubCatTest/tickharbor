import { describe, expect, it, vi } from "vitest";
import type { KLineData } from "klinecharts";

// klinecharts reads window.navigator at module scope; provide the minimal
// browser global before vitest evaluates the hook module imports.
vi.hoisted(() => {
  if ((globalThis as { window?: unknown }).window === undefined) {
    Object.defineProperty(globalThis, "window", {
      value: { navigator: { userAgent: "vitest" } },
      configurable: true,
    });
  }
});

import {
  compileScriptSource,
  parseScriptParams,
  validateScriptResult,
  validateScriptSource,
} from "@/core/headless/hooks/useScriptEditor";
import TA from "@/core/headless/utils/TA";
import { SCRIPT_TEMPLATES, getScriptTemplate } from "./script-templates";

function makeDataList(length: number): KLineData[] {
  const list: KLineData[] = [];
  let price = 100;
  for (let index = 0; index < length; index++) {
    // Deterministic pseudo-random walk so every TA branch sees real variation.
    price += Math.sin(index * 1.7) * 2 + Math.cos(index * 0.3);
    const open = price;
    const close = price + Math.sin(index) * 0.5;
    list.push({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open,
      high: Math.max(open, close) + 1,
      low: Math.min(open, close) - 1,
      close,
      volume: 1000 + ((index * 7919) % 500),
    } as KLineData);
  }
  return list;
}

describe("script templates", () => {
  it("have unique keys and complete metadata", () => {
    const keys = new Set(SCRIPT_TEMPLATES.map((template) => template.key));
    expect(keys.size).toBe(SCRIPT_TEMPLATES.length);
    expect(SCRIPT_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const template of SCRIPT_TEMPLATES) {
      expect(template.name.trim().length).toBeGreaterThan(0);
      expect(template.description.trim().length).toBeGreaterThan(0);
      expect(["main", "sub"]).toContain(template.placement);
      expect(parseScriptParams(template.params).invalid).toEqual([]);
    }
  });

  it.each(SCRIPT_TEMPLATES.map((template) => [template.key, template] as const))(
    "template %s passes strict source validation",
    (_key, template) => {
      const validation = validateScriptSource(template.code);
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);
    },
  );

  it.each(SCRIPT_TEMPLATES.map((template) => [template.key, template] as const))(
    "template %s compiles and returns a valid series for 120 candles",
    (_key, template) => {
      const dataList = makeDataList(120);
      const params = parseScriptParams(template.params).params;
      const compiled = compileScriptSource(template.code);
      const result = compiled(TA, dataList, params);
      const validation = validateScriptResult(result, dataList.length);
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);
      expect(validation.seriesKeys.length).toBeGreaterThan(0);
      // Every row is present and every value is a finite number or null.
      const rows = result as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(dataList.length);
      for (const row of rows) {
        for (const value of Object.values(row)) {
          if (value === null || value === undefined) continue;
          expect(typeof value).toBe("number");
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    },
  );

  it("template %s is executable on tiny datasets without throwing".replace("%s", "(each)"), () => {
    const dataList = makeDataList(3);
    for (const template of SCRIPT_TEMPLATES) {
      const params = parseScriptParams(template.params).params;
      const compiled = compileScriptSource(template.code);
      expect(() => compiled(TA, dataList, params)).not.toThrow();
    }
  });

  it("getScriptTemplate finds by key and returns undefined otherwise", () => {
    expect(getScriptTemplate(SCRIPT_TEMPLATES[0].key)).toBe(SCRIPT_TEMPLATES[0]);
    expect(getScriptTemplate("missing")).toBeUndefined();
  });
});
