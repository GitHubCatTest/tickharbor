import { describe, expect, it } from "vitest";
import {
  ALERTS_EXPORT_KIND,
  ALERTS_EXPORT_SCHEMA_VERSION,
  MAX_ALERTS_FILE_BYTES,
  MAX_ALERTS_IMPORT_COUNT,
  parseAlertsImport,
  sanitizeAlertsFileBaseName,
  serializeAlertDefinitions,
  validateAlertsImportFile,
  type PortableAlertDefinition,
} from "./alertTransfer";
import type { Alert } from "@/core/headless/provider/featureTypes";

function definition(overrides: Partial<PortableAlertDefinition> = {}): PortableAlertDefinition {
  return {
    price: 100,
    condition: "crossing_up",
    ...overrides,
  };
}

function alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: "local-id",
    price: 100,
    condition: "crossing_up",
    triggered: true,
    createdAt: 123,
    triggerCount: 4,
    triggerHistory: [{ timestamp: 1, value: 2 }],
    ...overrides,
  };
}

function payload(alerts: unknown[] = [definition()]) {
  return {
    kind: ALERTS_EXPORT_KIND,
    schemaVersion: ALERTS_EXPORT_SCHEMA_VERSION,
    alerts,
  };
}

function importPayload(value: unknown) {
  return parseAlertsImport(JSON.stringify(value));
}

describe("serializeAlertDefinitions", () => {
  it("exports portable definitions without local ids, arming data, or trigger state", () => {
    const result = serializeAlertDefinitions([
      alert({
        message: "breakout",
        frequency: "repeating",
        enabled: false,
        target: { type: "indicator", indicatorId: "sub_RSI_TV", figureKey: "rsi" },
      }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const exported = JSON.parse(result.json);
    expect(exported.kind).toBe(ALERTS_EXPORT_KIND);
    expect(exported.schemaVersion).toBe(ALERTS_EXPORT_SCHEMA_VERSION);
    expect(exported.alerts).toHaveLength(1);
    expect(exported.alerts[0]).toEqual({
      price: 100,
      condition: "crossing_up",
      message: "breakout",
      frequency: "repeating",
      enabled: false,
      target: { type: "indicator", indicatorId: "sub_RSI_TV", figureKey: "rsi" },
    });
    expect(result.json).not.toContain("local-id");
    expect(result.json).not.toContain("triggerHistory");
    expect(result.json).not.toContain("createdAt");
  });

  it("omits derived overlay text so imported labels regenerate from the definition", () => {
    const result = serializeAlertDefinitions([
      alert({ extendData: { text: "stale label", color: "#ff9800" } }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.json).not.toContain("stale label");
    expect(result.json).toContain("#ff9800");
  });

  it("round-trips channel and candle metric definitions", () => {
    const definitions = [
      definition({
        condition: "entering_channel",
        channel: { lower: 90, upper: 110 },
      }),
      definition({
        price: 3.5,
        condition: "greater_than",
        target: { type: "candle", metric: "percent_move", source: "completed", lookbackBars: 4 },
      }),
      definition({
        price: 10_000,
        condition: "less_than",
        target: { type: "candle", metric: "volume", source: "live" },
      }),
    ];
    const serialized = serializeAlertDefinitions(definitions);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const imported = parseAlertsImport(serialized.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(imported.alerts).toEqual(definitions);
  });


  it("round-trips indicator-to-indicator comparison definitions", () => {
    const definitions = [
      definition({
        price: 0,
        frequency: "once_per_bar",
        comparison: {
          type: "indicator",
          indicatorId: "sub_MACD_TV",
          figureKey: "signal",
        },
        target: {
          type: "indicator",
          indicatorId: "sub_MACD_TV",
          figureKey: "macd",
        },
      }),
    ];
    const serialized = serializeAlertDefinitions(definitions);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.json).not.toContain("triggerCount");
    const imported = parseAlertsImport(serialized.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(imported.alerts).toEqual(definitions);
  });

  it("round-trips expiration, bar-close granularity, and drawing-line targets", () => {
    const definitions = [
      definition({
        evaluation: "bar_close",
        expiresAt: 1_800_000_000_000,
        target: { type: "drawing", overlayId: "overlay_line_1" },
      }),
      definition({
        expiresAt: null,
      }),
    ];
    const serialized = serializeAlertDefinitions(definitions);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const imported = parseAlertsImport(serialized.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(imported.alerts).toEqual(definitions);
  });

  it("accepts schema v1 files as legacy open-ended intrabar definitions", () => {
    const legacy = payload([definition({ frequency: "repeating" })]) as {
      schemaVersion: number;
    };
    legacy.schemaVersion = 1;
    const result = importPayload(legacy);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.alerts[0]).toEqual(definition({ frequency: "repeating" }));
      expect(result.alerts[0]?.evaluation).toBeUndefined();
      expect(result.alerts[0]?.expiresAt).toBeUndefined();
    }
  });

  it("rejects invalid expiration and evaluation fields during import", () => {
    expect(importPayload(payload([
      definition({ expiresAt: 0 }),
    ])).ok).toBe(false);
    expect(importPayload(payload([
      definition({ evaluation: "sometimes" as never }),
    ])).ok).toBe(false);
  });

  it("omits credential-like and prototype-affecting keys from exported extension data", () => {
    const result = serializeAlertDefinitions([
      alert({
        extendData: {
          color: "#ff9800",
          apiKey: "redacted-a",
          nested: { password: "redacted-b", safe: true },
        } as never,
      }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings.join(" ")).toContain("credential-like");
    expect(result.json).not.toContain("redacted-a");
    expect(result.json).not.toContain("redacted-b");
    expect(result.json).toContain("#ff9800");
    expect(result.json).toContain("safe");
  });

  it("refuses invalid definitions and oversized exports", () => {
    expect(serializeAlertDefinitions([alert({ price: Number.NaN })]).ok).toBe(false);
    const tooMany = Array.from({ length: MAX_ALERTS_IMPORT_COUNT + 1 }, () => definition());
    expect(serializeAlertDefinitions(tooMany).ok).toBe(false);
  });
});

describe("parseAlertsImport", () => {
  it("rejects empty, malformed, non-object, wrong-kind, and wrong-version input", () => {
    expect(parseAlertsImport("").ok).toBe(false);
    expect(parseAlertsImport("{").ok).toBe(false);
    expect(parseAlertsImport("[]").ok).toBe(false);

    const wrongKind = payload() as Record<string, unknown>;
    wrongKind.kind = "other";
    expect(importPayload(wrongKind).ok).toBe(false);

    const wrongVersion = payload() as Record<string, unknown>;
    wrongVersion.schemaVersion = 99;
    expect(importPayload(wrongVersion).ok).toBe(false);
  });

  it("rejects unsupported root and alert fields", () => {
    const value = payload() as {
      alerts: Array<Record<string, unknown>>;
      unexpected?: boolean;
    };
    value.unexpected = true;
    value.alerts[0].id = "must-not-roundtrip";
    value.alerts[0].triggered = true;
    const result = importPayload(value);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("unsupported field");
    }
  });

  it("rejects prototype-affecting keys without polluting objects", () => {
    const value = payload([
      {
        ...definition(),
        extendData: JSON.parse('{"__proto__":{"polluted":true}}'),
      },
    ]);
    const result = importPayload(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("unsafe field");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects credential-like keys in imported extension data", () => {
    const value = payload([
      {
        ...definition(),
        extendData: { nested: { api_key: "redacted" } },
      },
    ]);
    const result = importPayload(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("credential-like");
  });

  it("enforces semantic validation across condition, target, and channel", () => {
    const channelOnCandle = payload([
      definition({
        condition: "entering_channel",
        channel: { lower: 1, upper: 2 },
        target: { type: "candle", metric: "percent_move", source: "live" },
      }),
    ]);
    const channelResult = importPayload(channelOnCandle);
    expect(channelResult.ok).toBe(false);

    const invalidVolume = payload([
      definition({
        price: -1,
        condition: "greater_than",
        target: { type: "candle", metric: "volume", source: "live" },
      }),
    ]);
    expect(importPayload(invalidVolume).ok).toBe(false);
  });

  it("validates nested extension JSON size, depth, and value types", () => {
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let index = 0; index < 10; index += 1) {
      const next: Record<string, unknown> = {};
      deep.next = next;
      deep = next;
    }
    const deepResult = importPayload(payload([
      { ...definition(), extendData: root },
    ]));
    expect(deepResult.ok).toBe(false);

    const badValue = importPayload(payload([
      { ...definition(), extendData: { nested: { bad: "x".repeat(2_001) } } },
    ]));
    expect(badValue.ok).toBe(false);
  });

  it("enforces the file byte limit before parsing", () => {
    const result = parseAlertsImport(`{"kind":"x","padding":"${"x".repeat(MAX_ALERTS_FILE_BYTES)}"}`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toContain("too large");
  });
});

describe("alert import file helpers", () => {
  it("validates extension, emptiness, and size", () => {
    expect(validateAlertsImportFile({ name: "alerts.txt", size: 10 })).toContain(".json");
    expect(validateAlertsImportFile({ name: "alerts.json", size: 0 })).toContain("empty");
    expect(validateAlertsImportFile({ name: "alerts.json", size: MAX_ALERTS_FILE_BYTES + 1 })).toContain("too large");
    expect(validateAlertsImportFile({ name: "alerts.json", size: 100 })).toBeNull();
  });

  it("sanitizes export file base names", () => {
    expect(sanitizeAlertsFileBaseName('../bad\\name:"alerts"')).not.toMatch(/[\\/:*?"<>]/);
    expect(sanitizeAlertsFileBaseName("   ")).toBe("tickharbor-alerts");
    expect(sanitizeAlertsFileBaseName("My Alerts.json")).toBe("My_Alerts");
  });
});
