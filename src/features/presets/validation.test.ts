import { describe, expect, it } from "vitest";
import {
  MAX_IMPORT_BYTES,
  isCredentialKey,
  isValidCssColor,
  parseJsonWithLimits,
  sanitizeJsonTree,
  validateDrawingPresetStyle,
  validateIndicatorCalcParams,
  validateIndicatorStyleObject,
  validatePresetName,
} from "./validation";

describe("isValidCssColor", () => {
  it("accepts hex, named, rgb/rgba, and hsl/hsla colors", () => {
    for (const color of [
      "#fff",
      "#ffff",
      "#112233",
      "#11223380",
      "red",
      "transparent",
      "rgb(1, 2, 3)",
      "rgba(1,2,3,0.5)",
      "rgb(1 2 3 / 50%)",
      "hsl(120, 50%, 50%)",
      "hsla(120deg 50% 50% / .4)",
    ]) {
      expect(isValidCssColor(color), color).toBe(true);
    }
  });

  it("rejects malformed or out-of-range colors", () => {
    for (const color of [
      "",
      "#12",
      "#12345",
      "not-a-real-css-color",
      "rgb(300, 0, 0)",
      "rgba(1,2,3,2)",
      "hsl(120, 50, 50)",
      "url(https://example.test/x)",
      "red;stroke-width:10",
    ]) {
      expect(isValidCssColor(color), color).toBe(false);
    }
  });
});

describe("validatePresetName", () => {
  it("trims and collapses whitespace", () => {
    const result = validatePresetName("  My   trend\n setup ");
    expect(result).toEqual({ ok: true, value: "My trend setup", warnings: [] });
  });

  it("rejects empty, long, and control-containing names", () => {
    expect(validatePresetName("   ").ok).toBe(false);
    expect(validatePresetName("x".repeat(81)).ok).toBe(false);
    expect(validatePresetName("bad\u0000name").ok).toBe(false);
  });
});

describe("validateDrawingPresetStyle", () => {
  it("normalizes a complete valid drawing style", () => {
    const result = validateDrawingPresetStyle({
      lineColor: "#ff00aa",
      lineWidth: 2,
      lineStyle: "dashed",
      fillColor: "rgba(255, 0, 170, 0.2)",
      fillStyle: "stroke_fill",
      backgroundColor: "transparent",
      textColor: "white",
      textSize: 12,
      textFontFamily: "Inter",
      textWeight: "600",
      overlayMode: "weak_magnet",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        lineColor: "#ff00aa",
        lineWidth: 2,
        lineStyle: "dashed",
        overlayMode: "weak_magnet",
      });
    }
  });

  it("rejects unknown keys, invalid values, and empty styles", () => {
    expect(validateDrawingPresetStyle({ lineColor: "bad" }).ok).toBe(false);
    expect(validateDrawingPresetStyle({ lineWidth: 99 }).ok).toBe(false);
    expect(validateDrawingPresetStyle({ lineColor: "#fff", unexpected: true }).ok).toBe(false);
    expect(validateDrawingPresetStyle({}).ok).toBe(false);
  });
});

describe("validateIndicatorCalcParams", () => {
  const schema = [
    { label: "period", defaultValue: 20 },
    { label: "mode", defaultValue: 0, kind: "enum" as const, options: [
      { value: 0, labelKey: "a" },
      { value: 1, labelKey: "b" },
    ] },
  ];

  it("requires exact schema length and finite numeric types", () => {
    expect(validateIndicatorCalcParams([20, 1], schema)).toEqual({ ok: true, value: [20, 1], warnings: [] });
    expect(validateIndicatorCalcParams([20], schema).ok).toBe(false);
    expect(validateIndicatorCalcParams([20, 1, 3], schema).ok).toBe(false);
    expect(validateIndicatorCalcParams([20, "1"], schema).ok).toBe(false);
    expect(validateIndicatorCalcParams([20, Number.NaN], schema).ok).toBe(false);
  });

  it("restricts enum values to declared options", () => {
    expect(validateIndicatorCalcParams([20, 2], schema).ok).toBe(false);
  });
});

describe("validateIndicatorStyleObject", () => {
  it("accepts bounded partial indicator styles", () => {
    const result = validateIndicatorStyleObject({
      lines: [{ color: "#fff", size: 2, style: "solid" }],
      bars: [{ upColor: "#00ff00", downColor: "red", noChangeColor: "gray" }],
    });
    expect(result.ok).toBe(true);
  });

  it("rejects invalid colors and unsupported leaves", () => {
    expect(validateIndicatorStyleObject({ lines: [{ color: "not-a-color" }] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: [{ color: "#fff", extra: null }] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: [{ style: "wavy" }] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: [{ color: 123 }] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: [{ size: "2" }] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: { color: "#fff" } }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ lines: ["#fff"] }).ok).toBe(false);
    expect(validateIndicatorStyleObject({ tooltip: true }).ok).toBe(false);
  });

  it("redacts credential-like keys but rejects prototype-pollution keys", () => {
    const redacted = validateIndicatorStyleObject({
      lines: [{ color: "#fff", apiToken: "secret" }],
    });
    expect(redacted.ok).toBe(true);
    if (redacted.ok) {
      expect(JSON.stringify(redacted.value)).not.toContain("apiToken");
      expect(redacted.warnings.some((warning) => warning.includes("redacted-credential-key"))).toBe(true);
    }

    const polluted = JSON.parse('{"lines":[{"color":"#fff","__proto__":{"polluted":true}}]}');
    expect(validateIndicatorStyleObject(polluted).ok).toBe(false);
  });
});

describe("JSON limits and sanitization", () => {
  it("enforces byte size and depth limits", () => {
    expect(parseJsonWithLimits("x".repeat(MAX_IMPORT_BYTES + 1)).ok).toBe(false);
    const deepObject: Record<string, unknown> = {};
    let cursor = deepObject;
    for (let depth = 0; depth < 10; depth += 1) {
      cursor.child = {};
      cursor = cursor.child as Record<string, unknown>;
    }
    expect(parseJsonWithLimits(JSON.stringify(deepObject)).ok).toBe(false);
  });

  it("identifies credential keys without false-positive ordinary style keys", () => {
    expect(isCredentialKey("apiToken")).toBe(true);
    expect(isCredentialKey("client_secret")).toBe(true);
    expect(isCredentialKey("color")).toBe(false);
    expect(isCredentialKey("borderColor")).toBe(false);
  });

  it("sanitizes nested credential keys without mutating the input", () => {
    const input = { outer: { password: "x", color: "#fff" } };
    const result = sanitizeJsonTree(input);
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({ outer: { color: "#fff" } });
    expect(input.outer.password).toBe("x");
  });
});
