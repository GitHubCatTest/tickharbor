import { describe, expect, it, vi } from "vitest";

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
  MAX_SCRIPT_SOURCE_CHARS,
  parseScriptParams,
  sanitizeScriptFileBaseName,
  validateScriptImportFile,
  validateScriptResult,
  validateScriptSource,
} from "./useScriptEditor";

describe("parseScriptParams", () => {
  it("parses comma-separated finite numbers", () => {
    expect(parseScriptParams("14, 26, -2.5")).toEqual({
      params: [14, 26, -2.5],
      invalid: [],
    });
  });

  it("reports invalid tokens instead of partially parsing them", () => {
    expect(parseScriptParams("14, nope, 12abc")).toEqual({
      params: [14],
      invalid: ["nope", "12abc"],
    });
  });
});

describe("validateScriptSource", () => {
  it("accepts ordinary indicator code", () => {
    const result = validateScriptSource(
      "const closes = dataList.map(d => d.close)\nreturn closes.map(close => ({ close }))",
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("does not mistake strings or comments for blocked syntax", () => {
    const result = validateScriptSource(
      "// import ignored\nconst text = 'eval( window.fetch export'\nconst tpl = `import eval(`\nreturn [{ value: 1 }]",
    );
    expect(result.valid).toBe(true);
  });

  it("still scans code inside template expressions", () => {
    expect(validateScriptSource("return [`${eval('1')}`]").valid).toBe(false);
    expect(validateScriptSource("return [`${window.location}`]").valid).toBe(false);
    expect(validateScriptSource("const x = `${1 + 2}`\nreturn [{ value: x.length }]").valid).toBe(true);
    expect(validateScriptSource("const x = `${1} window fetch`\nreturn [{ value: 1 }]").valid).toBe(true);
  });

  it("rejects empty and oversized scripts with clear errors", () => {
    expect(validateScriptSource("  ").errors[0]).toMatch(/empty/i);
    expect(
      validateScriptSource(`//${"x".repeat(MAX_SCRIPT_SOURCE_CHARS)}`).errors[0],
    ).toMatch(/too large/i);
  });

  it("rejects module syntax and dynamic code execution explicitly", () => {
    expect(validateScriptSource("import x from 'x'").errors[0]).toMatch(/import/i);
    expect(validateScriptSource("export const x = 1").errors[0]).toMatch(/export/i);
    expect(validateScriptSource("return eval('1')").errors[0]).toMatch(/eval/i);
    expect(validateScriptSource("return new Function('return 1')()").errors[0]).toMatch(
      /new Function/i,
    );
  });

  it("rejects direct browser and network globals", () => {
    expect(validateScriptSource("return fetch('/x')").errors[0]).toMatch(/globals/i);
    expect(validateScriptSource("return window.localStorage").errors[0]).toMatch(/globals/i);
  });

  it("reports syntax errors without executing the source", () => {
    const result = validateScriptSource("const = broken");
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/syntax error/i);
  });
});

describe("compileScriptSource", () => {
  it("compiles a script body that can use TA, dataList, and params", () => {
    const compiled = compileScriptSource("return dataList.map((d, i) => ({ value: d.close + params[0] }))");
    const result = compiled(
      {} as never,
      [{ close: 2 } as never],
      [3],
    );
    expect(result).toEqual([{ value: 5 }]);
  });
});

describe("validateScriptResult", () => {
  it("accepts finite numeric and null series values", () => {
    const result = validateScriptResult([
      { value: 1, other: null },
      { value: 2, other: 3 },
    ], 2);
    expect(result.valid).toBe(true);
    expect(result.seriesKeys).toEqual(["value", "other"]);
  });

  it("rejects non-array and incorrect-length results", () => {
    expect(validateScriptResult({}).errors[0]).toMatch(/array/i);
    expect(validateScriptResult([], 2).errors[0]).toMatch(/0 rows for 2 candles/i);
  });

  it("rejects inconsistent keys and non-finite values", () => {
    expect(
      validateScriptResult([{ value: 1 }, { value: 2, extra: 3 }]).errors[0],
    ).toMatch(/inconsistent/i);
    expect(validateScriptResult([{ value: Number.POSITIVE_INFINITY }]).errors[0]).toMatch(
      /finite number/i,
    );
    expect(validateScriptResult([{ value: () => 1 }]).errors[0]).toMatch(/finite number/i);
  });
});

describe("script import/export helpers", () => {
  it("validates file extension and size", () => {
    expect(validateScriptImportFile({ name: "bad.exe", size: 10 })).toMatch(/\.js or \.txt/);
    expect(validateScriptImportFile({ name: "empty.js", size: 0 })).toMatch(/empty/i);
    expect(validateScriptImportFile({ name: "ok.js", size: 100 })).toBeNull();
  });

  it("sanitizes export file names", () => {
    expect(sanitizeScriptFileBaseName('my bad<script>.js')).toBe("my_bad_script");
    expect(sanitizeScriptFileBaseName("   ")).toBe("custom_indicator");
  });
});
