import { describe, expect, it } from "vitest";
import {
  buildIndicatorPresetExportFilename,
  buildPresetExportFilename,
  createPresetExportJson,
  instantiateImportedPresets,
  makeUniquePresetName,
  parsePresetExportJson,
  sanitizeFilenamePart,
  validatePresetImportEntry,
} from "./import-export";
import { MAX_PRESETS_PER_IMPORT } from "./validation";
import type { ChartPreset, NewPresetPayload } from "./types";

const drawingPayload: NewPresetPayload = {
  kind: "drawing",
  name: "Breakout lines",
  style: { lineColor: "#ffaa00", lineWidth: 2, lineStyle: "solid" },
};

const indicatorPayload: NewPresetPayload = {
  kind: "indicator",
  name: "Fast RSI",
  indicator: "RSI",
  calcParams: [5, 9, 14],
  styles: { lines: [{ color: "#ffffff", size: 2, style: "solid" }] },
};

function entry(payload: NewPresetPayload, id = "source-id") {
  const base = {
    id,
    kind: payload.kind,
    name: payload.name,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  return payload.kind === "drawing"
    ? { ...base, style: payload.style }
    : {
        ...base,
        indicator: payload.indicator,
        calcParams: payload.calcParams,
        ...(payload.styles ? { styles: payload.styles } : {}),
      };
}

function envelope(presets: unknown[]): string {
  return JSON.stringify({
    format: "tickharbor.presets",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    presets,
  });
}

describe("validatePresetImportEntry", () => {
  it("validates drawing and indicator payloads strictly", () => {
    expect(validatePresetImportEntry(entry(drawingPayload)).ok).toBe(true);
    expect(validatePresetImportEntry(entry(indicatorPayload)).ok).toBe(true);
  });

  it("rejects wrong indicator parameter lengths and unknown schemas", () => {
    expect(validatePresetImportEntry(entry({ ...indicatorPayload, calcParams: [1] })).ok).toBe(false);
    expect(validatePresetImportEntry(entry({ ...indicatorPayload, indicator: "NO_SUCH_INDICATOR" })).ok).toBe(false);
  });

  it("rejects unknown top-level keys rather than silently trusting them", () => {
    const value = { ...entry(drawingPayload), admin: true };
    const result = validatePresetImportEntry(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((error) => error.includes("unknown-preset-key"))).toBe(true);
  });
});

describe("parsePresetExportJson", () => {
  it("parses a strict export envelope", () => {
    const result = parsePresetExportJson(envelope([entry(drawingPayload), entry(indicatorPayload, "other-id")]));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.presets).toHaveLength(2);
  });

  it("rejects malformed envelopes, unsupported versions, extra keys, and excess counts", () => {
    expect(parsePresetExportJson("{}").ok).toBe(false);
    expect(parsePresetExportJson(envelope([]).replace('"version":1', '"version":2')).ok).toBe(false);
    const extra = JSON.parse(envelope([]));
    extra.token = "abc";
    expect(parsePresetExportJson(JSON.stringify(extra)).ok).toBe(false);
    expect(parsePresetExportJson(envelope(Array.from({ length: MAX_PRESETS_PER_IMPORT + 1 }, () => entry(drawingPayload)))).ok).toBe(false);
  });

  it("redacts nested credential keys while rejecting pollution keys", () => {
    const withCredential = entry(indicatorPayload);
    withCredential.styles = { lines: [{ color: "#fff", refreshToken: "secret" }] };
    const result = parsePresetExportJson(envelope([withCredential]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings.some((warning) => warning.includes("redacted-credential-key"))).toBe(true);
      expect(JSON.stringify(result.value)).not.toContain("refreshToken");
    }

    const pollutedText = envelope([
      {
        ...entry(drawingPayload),
        style: JSON.parse('{"lineColor":"#fff","__proto__":{"polluted":true}}'),
      },
    ]);
    expect(parsePresetExportJson(pollutedText).ok).toBe(false);
  });
});

describe("instantiateImportedPresets", () => {
  it("assigns fresh ids/timestamps and deduplicates names case-insensitively within scope", () => {
    let idCounter = 0;
    const existing: ChartPreset[] = [{
      id: "existing",
      kind: "drawing",
      name: "Breakout lines",
      style: drawingPayload.style,
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    }];
    const result = instantiateImportedPresets([drawingPayload, drawingPayload], {
      existing,
      now: () => new Date("2026-02-03T04:05:06.000Z"),
      createId: () => `fresh-${++idCounter}`,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.map((preset) => preset.id)).toEqual(["fresh-1", "fresh-2"]);
      expect(result.value.map((preset) => preset.name)).toEqual(["Breakout lines (2)", "Breakout lines (3)"]);
      expect(result.value[0].createdAt).toBe("2026-02-03T04:05:06.000Z");
    }
  });

  it("scopes indicator preset names by indicator", () => {
    const first = instantiateImportedPresets([
      { ...indicatorPayload, name: "Default" },
      { ...indicatorPayload, indicator: "EMA", calcParams: [6, 12, 20], name: "Default" },
    ], { existing: [] });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.value.map((preset) => preset.name)).toEqual(["Default", "Default"]);
  });
});

describe("export helpers", () => {
  it("round-trips exported presets through the strict importer", () => {
    const presets: ChartPreset[] = [{
      id: "exported-id",
      kind: "indicator",
      name: "Fast RSI",
      indicator: "RSI",
      calcParams: [5, 9, 14],
      styles: indicatorPayload.styles,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }];
    const exported = createPresetExportJson(presets, new Date("2026-01-02T00:00:00.000Z"));
    const parsed = parsePresetExportJson(exported);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.presets[0]).toMatchObject({ indicator: "RSI", calcParams: [5, 9, 14] });
  });

  it("builds safe filenames and sanitizes hostile filename parts", () => {
    expect(buildPresetExportFilename("drawing", new Date("2026-12-02T10:00:00.000Z"))).toBe(
      "tickharbor-drawing-presets-2026-12-02.json",
    );
    expect(buildIndicatorPresetExportFilename("../../RSI fast", new Date("2026-12-02T10:00:00.000Z"))).toBe(
      "tickharbor-indicator-rsi-fast-presets-2026-12-02.json",
    );
    const cleaned = sanitizeFilenamePart("../../etc/passwd");
    expect(cleaned).not.toContain("/");
    expect(cleaned).not.toContain("..");
  });

  it("pads unique-name suffixes inside the length cap", () => {
    const longName = "x".repeat(80);
    const unique = makeUniquePresetName(longName, [longName]);
    expect(unique.length).toBeLessThanOrEqual(80);
    expect(unique.endsWith(" (2)")).toBe(true);
  });
});
