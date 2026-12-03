import { describe, expect, it } from "vitest";
import { STATE_VERSION, type ChartLayoutState } from "../provider/layouts";
import {
  LAYOUT_EXPORT_KIND,
  LAYOUT_EXPORT_SCHEMA_VERSION,
  MAX_LAYOUT_FILE_BYTES,
  MAX_LAYOUT_INDICATORS,
  MAX_LAYOUT_JSON_DEPTH,
  MAX_LAYOUT_POINTS_PER_DRAWING,
  MAX_LAYOUT_STRING_CHARS,
  parseLayoutImport,
  sanitizeLayoutFileBaseName,
  serializeLayoutEntry,
  validateLayoutImportFile,
} from "./layoutTransfer";

function validState(): ChartLayoutState {
  return {
    version: STATE_VERSION,
    meta: {
      symbol: "BTCUSDT",
      period: "1h",
      timestamp: 1_700_000_000_000,
      lastModified: 1_700_000_100_000,
    },
    indicators: [
      {
        paneId: "candle_pane",
        name: "MA",
        calcParams: [14],
        visible: true,
        styles: { color: "#2962ff" },
      },
    ],
    drawings: [
      {
        name: "segment",
        points: [
          { dataIndex: 1, timestamp: 1_700_000_000_000, value: 100 },
          { dataIndex: 2, timestamp: 1_700_000_600_000, value: 110 },
        ],
        styles: { color: "#26a69a" },
        extendData: { note: "breakout" },
        lock: true,
        visible: false,
        mode: "weak_magnet",
      },
    ],
    compareSeries: {
      version: 1,
      symbol: { ticker: "BTCUSDT", source: "binance" },
      period: { span: 1, type: "hour", label: "1h" },
      series: [
        { ticker: "ETHUSDT", source: "binance", color: "#fff", visible: true },
        { ticker: "SOLUSDT", color: "#000", visible: false },
      ],
    },
  };
}

function validEntry() {
  return { name: "Desk layout", state: validState() };
}

function validPayload() {
  return {
    kind: LAYOUT_EXPORT_KIND,
    schemaVersion: LAYOUT_EXPORT_SCHEMA_VERSION,
    layout: validEntry(),
  };
}

function importPayload(payload: unknown) {
  return parseLayoutImport(JSON.stringify(payload));
}

describe("layout transfer serialization", () => {
  it("serializes the canonical format without the local layout id and round-trips it", () => {
    const entry = validEntry();
    const result = serializeLayoutEntry(entry);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = JSON.parse(result.json);
    expect(payload.kind).toBe(LAYOUT_EXPORT_KIND);
    expect(payload.schemaVersion).toBe(LAYOUT_EXPORT_SCHEMA_VERSION);
    expect(payload.layout.name).toBe("Desk layout");
    expect(payload.layout.id).toBeUndefined();
    expect(result.warnings).toEqual([]);

    const imported = parseLayoutImport(result.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.layout).toEqual(entry);
    }
  });

  it("omits credential-like and unsafe keys from free-form exported data", () => {
    const entry = validEntry();
    entry.state.drawings[0].extendData = {
      apiKey: "redacted-a",
      secretKey: "redacted-b",
      passwordHash: "redacted-c",
      nested: { password: "redacted-d" },
      safeNote: "kept",
    };
    entry.state.indicators[0].styles = {
      token: "redacted-e",
      color: "#ffffff",
    };

    const result = serializeLayoutEntry(entry);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings[0]).toContain("omitted");
    expect(result.json).not.toContain("redacted-a");
    expect(result.json).not.toContain("redacted-b");
    expect(result.json).not.toContain("redacted-c");
    expect(result.json).not.toContain("redacted-d");
    expect(result.json).not.toContain("redacted-e");

    const imported = parseLayoutImport(result.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.layout.state.drawings[0].extendData).toEqual({
        nested: {},
        safeNote: "kept",
      });
      expect(imported.layout.state.indicators[0].styles).toEqual({ color: "#ffffff" });
    }
  });

  it("refuses to serialize a layout larger than the import limit", () => {
    const entry = validEntry();
    entry.state.drawings[0].extendData = {
      blob: "x".repeat(MAX_LAYOUT_FILE_BYTES),
    };

    const result = serializeLayoutEntry(entry);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("too large");
    }
  });
});

describe("parseLayoutImport", () => {
  it("accepts a valid layout with many freehand points", () => {
    const payload = validPayload();
    const strokePoints = Array.from({ length: 1_500 }, (_, index) => ({
      dataIndex: index,
      timestamp: 1_700_000_000_000 + index * 1000,
      value: 100 + index,
    }));
    payload.layout.state.drawings[0] = {
      name: "brush",
      points: strokePoints,
      extendData: {
        points: strokePoints.map(({ timestamp, value }) => ({ timestamp, value })),
        pixels: [],
        isDirty: false,
      },
    };

    const result = importPayload(payload);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.layout.state.drawings[0].points).toHaveLength(1_500);
    }
  });

  it("rejects empty, malformed, and non-object JSON input", () => {
    expect(parseLayoutImport("").ok).toBe(false);
    expect(parseLayoutImport("   ").ok).toBe(false);

    const malformed = parseLayoutImport("{");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.errors[0]).toContain("not valid JSON");

    const array = parseLayoutImport("[]");
    expect(array.ok).toBe(false);
    if (!array.ok) expect(array.errors[0]).toContain("must be an object");
  });

  it("enforces the canonical kind and schema version", () => {
    const wrongKind = validPayload() as Record<string, unknown>;
    wrongKind.kind = "other/layout";
    const wrongKindResult = importPayload(wrongKind);
    expect(wrongKindResult.ok).toBe(false);
    if (!wrongKindResult.ok) {
      expect(wrongKindResult.errors.join(" ")).toContain(LAYOUT_EXPORT_KIND);
    }

    const wrongVersion = validPayload() as Record<string, unknown>;
    wrongVersion.schemaVersion = 99;
    const wrongVersionResult = importPayload(wrongVersion);
    expect(wrongVersionResult.ok).toBe(false);
    if (!wrongVersionResult.ok) {
      expect(wrongVersionResult.errors.join(" ")).toContain("schema version");
    }
  });

  it("rejects oversized JSON before schema validation", () => {
    const result = parseLayoutImport(`{"kind":"x","padding":"${"x".repeat(MAX_LAYOUT_FILE_BYTES)}"}`);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]).toContain("too large");
    }
  });

  it("rejects unsupported fields and malformed required schema fields", () => {
    const payload = validPayload() as any;
    payload.unexpected = true;
    payload.layout.state.version = "2.0";
    payload.layout.state.meta.timestamp = "soon";
    payload.layout.state.indicators[0].visible = "yes";
    payload.layout.state.indicators[0].calcParams = { length: 1 };

    const result = importPayload(payload);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const message = result.errors.join(" ");
      expect(message).toContain("unsupported field");
      expect(message).toContain("version");
      expect(message).toContain("timestamp");
      expect(message).toContain("visible");
      expect(message).toContain("calcParams");
    }
  });

  it("rejects credential-like keys in imported free-form data", () => {
    const payload = validPayload();
    payload.layout.state.drawings[0].extendData = {
      nested: { api_key: "redacted-d" },
    };

    const result = importPayload(payload);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("credential-like");
    }
  });

  it("rejects prototype-affecting keys without polluting objects", () => {
    const payload = validPayload();
    payload.layout.state.drawings[0].extendData = JSON.parse(
      '{"__proto__":{"polluted":true}}',
    );

    const result = importPayload(payload);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("unsafe field");
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects non-object drawing points and unsupported overlay modes", () => {
    const invalidPoint = validPayload();
    invalidPoint.layout.state.drawings[0].points[0] = "not-a-point" as never;
    const pointResult = importPayload(invalidPoint);
    expect(pointResult.ok).toBe(false);
    if (!pointResult.ok) {
      expect(pointResult.errors.join(" ")).toContain("points[0] must be an object");
    }

    const invalidMode = validPayload();
    invalidMode.layout.state.drawings[0].mode = "hardened" as never;
    const modeResult = importPayload(invalidMode);
    expect(modeResult.ok).toBe(false);
    if (!modeResult.ok) {
      expect(modeResult.errors.join(" ")).toContain("supported overlay mode");
    }
  });

  it("round-trips drawing paneId and zLevel through export and import", () => {
    const entry = validEntry();
    entry.state.drawings[0].paneId = "pane_rsi";
    entry.state.drawings[0].zLevel = 7;

    const result = serializeLayoutEntry(entry);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const imported = parseLayoutImport(result.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.layout.state.drawings[0].paneId).toBe("pane_rsi");
      expect(imported.layout.state.drawings[0].zLevel).toBe(7);
      expect(imported.layout).toEqual(entry);
    }
  });

  it("accepts legacy drawings without paneId/zLevel and rejects malformed values", () => {
    // Backward compatibility: pre-zLevel layouts omit both keys entirely.
    const legacy = validPayload();
    expect("paneId" in legacy.layout.state.drawings[0]).toBe(false);
    expect("zLevel" in legacy.layout.state.drawings[0]).toBe(false);
    const legacyResult = importPayload(legacy);
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.layout.state.drawings[0].paneId).toBeUndefined();
      expect(legacyResult.layout.state.drawings[0].zLevel).toBeUndefined();
    }

    const badPane = validPayload();
    (badPane.layout.state.drawings[0] as Record<string, unknown>).paneId = 42;
    const paneResult = importPayload(badPane);
    expect(paneResult.ok).toBe(false);
    if (!paneResult.ok) {
      expect(paneResult.errors.join(" ")).toContain("paneId");
    }

    const emptyPane = validPayload();
    (emptyPane.layout.state.drawings[0] as Record<string, unknown>).paneId = "   ";
    expect(importPayload(emptyPane).ok).toBe(false);

    for (const bad of ["5", Number.NaN, Infinity, 2_000_000]) {
      const payload = validPayload();
      (payload.layout.state.drawings[0] as Record<string, unknown>).zLevel = bad;
      const result = importPayload(payload);
      expect(result.ok, `zLevel ${String(bad)}`).toBe(false);
      if (!result.ok) {
        expect(result.errors.join(" ")).toContain("zLevel");
      }
    }

    const negative = validPayload();
    (negative.layout.state.drawings[0] as Record<string, unknown>).zLevel = -12;
    expect(importPayload(negative).ok).toBe(true);
  });

  it("enforces indicator and drawing count limits", () => {
    const payload = validPayload();
    payload.layout.state.indicators = Array.from(
      { length: MAX_LAYOUT_INDICATORS + 1 },
      () => ({ ...validState().indicators[0] }),
    );

    const result = importPayload(payload);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("too many entries");
    }
  });

  it("enforces per-drawing point, nesting-depth, and string-size limits", () => {
    const tooManyPoints = validPayload();
    tooManyPoints.layout.state.drawings[0].points = Array.from(
      { length: MAX_LAYOUT_POINTS_PER_DRAWING + 1 },
      () => ({ value: 1 }),
    );
    const pointResult = importPayload(tooManyPoints);
    expect(pointResult.ok).toBe(false);
    if (!pointResult.ok) {
      expect(pointResult.errors.join(" ")).toContain("too many points");
    }

    const deepPayload = validPayload();
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let index = 0; index < MAX_LAYOUT_JSON_DEPTH + 1; index++) {
      const next: Record<string, unknown> = {};
      deep.next = next;
      deep = next;
    }
    deepPayload.layout.state.drawings[0].extendData = root;
    const depthResult = importPayload(deepPayload);
    expect(depthResult.ok).toBe(false);
    if (!depthResult.ok) {
      expect(depthResult.errors.join(" ")).toContain("nested too deeply");
    }

    const longPayload = validPayload();
    longPayload.layout.state.drawings[0].extendData = {
      text: "x".repeat(MAX_LAYOUT_STRING_CHARS + 1),
    };
    const stringResult = importPayload(longPayload);
    expect(stringResult.ok).toBe(false);
    if (!stringResult.ok) {
      expect(stringResult.errors.join(" ")).toContain("too long");
    }
  });
});

describe("layout import file helpers", () => {
  it("validates extension, emptiness, and file size before reading", () => {
    expect(validateLayoutImportFile({ name: "layout.txt", size: 10 })).toContain(".json");
    expect(validateLayoutImportFile({ name: "layout.json", size: 0 })).toContain("empty");
    expect(
      validateLayoutImportFile({ name: "layout.json", size: MAX_LAYOUT_FILE_BYTES + 1 }),
    ).toContain("too large");
    expect(validateLayoutImportFile({ name: "layout.json", size: 100 })).toBeNull();
  });

  it("sanitizes export file base names without path separators or control characters", () => {
    expect(sanitizeLayoutFileBaseName('../bad\\name:"layout"')).not.toMatch(/[\\/:*?"<>]/);
    expect(sanitizeLayoutFileBaseName("   ")).toBe("chart-layout");
    expect(sanitizeLayoutFileBaseName("My Layout.json")).toBe("My_Layout");
  });
});

describe("layout compare-series transfer", () => {
  it("round trips declarative compare entries with order and visibility intact", () => {
    const result = importPayload(validPayload());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.state.compareSeries?.series).toEqual(validState().compareSeries?.series);
    expect(JSON.stringify(result.layout.state.compareSeries)).not.toMatch(/anchor|compareMap|basePrice|subscription/);
  });

  it("rejects malformed compare snapshots and duplicate canonical keys wholesale", () => {
    for (const compareSeries of [
      { wrong: true },
      {
        ...validState().compareSeries!,
        series: [
          { ticker: "ETH", color: "#fff", visible: true, anchor: 1 },
        ],
      },
      {
        ...validState().compareSeries!,
        series: [
          { ticker: "ETH", source: "binance", color: "#fff", visible: true },
          { ticker: "eth", source: "BINANCE", color: "#000", visible: true },
        ],
      },
    ]) {
      const payload = validPayload();
      payload.layout.state.compareSeries = compareSeries as never;
      expect(importPayload(payload).ok, JSON.stringify(compareSeries)).toBe(false);
    }
  });
});
