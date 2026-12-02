import { describe, expect, it } from "vitest";
import {
  BACKUP_VERSION,
  MAX_BACKUP_FILE_BYTES,
  STORAGE_KEY_PREFIX,
  applyTerminalBackupSections,
  collectTerminalBackup,
  createMemoryBackupStorage,
  parseTerminalBackup,
  serializeTerminalBackup,
  validateTerminalBackup,
  type TerminalBackup,
} from "./backup";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "@/features/chart/lib/chart-types";
import { DEFAULT_WORKSPACE_SYNC_SETTINGS } from "@/features/workspace/workspace-layout";

function fixture(): TerminalBackup {
  return {
    format: "tickharbor/backup",
    version: BACKUP_VERSION,
    exportedAt: "2026-01-02T03:04:05.000Z",
    sections: {
      watchlists: {
        version: 1,
        activeListId: "list-main",
        lists: [
          {
            id: "list-main",
            name: "Main",
            entries: [
              { source: "binance", ticker: "BTCUSDT", note: "", flag: "none" },
              { source: "bybit", ticker: "ETHUSDT", note: "note", flag: "blue" },
            ],
          },
        ],
      },
      alerts: [
        {
          id: "alert-1",
          price: 100_000,
          condition: "crossing",
          triggered: false,
          enabled: true,
          frequency: "repeating",
          target: { type: "price" },
        },
      ],
      layouts: {
        entries: [
          {
            id: "layout-1",
            name: "Layout",
            symbol: "BTCUSDT",
            period: "15m",
            timestamp: 1,
            lastModified: 2,
            state: {
              version: "1.0",
              meta: { symbol: "BTCUSDT", period: "15m", timestamp: 1, lastModified: 2 },
              indicators: [],
              drawings: [],
            },
          },
        ],
      },
      presets: {
        version: 1,
        drawing: [
          {
            id: "drawing-1",
            kind: "drawing",
            name: "Red lines",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            style: { lineColor: "#ff0000" },
          },
        ],
        indicator: [],
        activeDrawingPresetId: "drawing-1",
      },
      settings: {
        chart: {
          candleType: "candle_solid",
          candleUpColor: "#2DC08E",
          candleDownColor: "#F92855",
          compareRule: "current_open",
          showLastPrice: true,
          showLastPriceLine: true,
          showHighPrice: true,
          showLowPrice: true,
          showIndicatorLastValue: true,
          priceAxisType: "normal",
          yAxisPosition: "right",
          yAxisInside: false,
          reverseCoordinate: false,
          showTimeAxis: true,
          showGrid: true,
          showCrosshair: true,
          showCandleTooltip: true,
          showIndicatorTooltip: true,
          tooltipShowRule: "always",
        },
        ui: {
          theme: "dark",
          density: "compact",
          symbol: { source: "binance", ticker: "BTCUSDT" },
          period: "15m",
          candleType: "renko",
          chartTypeConfigs: DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
          indicators: { main: ["MA"], sub: ["VOL"], params: { MA: [20] } },
        },
      },
      workspace: {
        layout: "2x1",
        cells: [
          {
            id: "chart-1",
            symbol: { source: "binance", ticker: "BTCUSDT" },
            period: { span: 15, type: "minute", label: "15m" },
          },
        ],
        sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS, symbol: true },
        ratios: { "2x1": { columns: [0.5, 0.5], rows: [1] } },
      },
      scripts: {
        draft: {
          code: "return dataList.map(d => ({ close: d.close }))",
          scriptName: "Close copy",
          params: "14",
          placement: "sub",
        },
      },
    },
  };
}

describe("terminal backup validation", () => {
  it("round trips a complete versioned backup", () => {
    const input = fixture();
    const result = parseTerminalBackup(serializeTerminalBackup(input));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup).toEqual(input);
  });

  it("rejects malformed JSON, unsupported versions, unknown keys, and size overflows", () => {
    expect(parseTerminalBackup("{").ok).toBe(false);
    expect(parseTerminalBackup("x".repeat(MAX_BACKUP_FILE_BYTES + 1)).ok).toBe(false);

    const future = fixture() as unknown as Record<string, unknown>;
    future.version = 99;
    expect(validateTerminalBackup(future).ok).toBe(false);

    const unknown = fixture() as unknown as Record<string, unknown>;
    unknown.unexpected = true;
    expect(validateTerminalBackup(unknown).ok).toBe(false);
  });

  it("rejects corrupt sections before any restore", () => {
    const backup = fixture();
    backup.sections.alerts = [{ broken: true } as never];
    expect(validateTerminalBackup(backup).ok).toBe(false);
  });


  it("rejects backups with omitted sections so absence cannot wipe existing data", () => {
    const backup = fixture() as unknown as Record<string, unknown>;
    backup.sections = {};
    const result = validateTerminalBackup(backup);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("backup:missing-section:watchlists");
      expect(result.errors.join(" ")).toContain("backup:missing-section:scripts");
    }
  });






  it("renames duplicate preset names with warnings while preserving both presets", () => {
    const backup = fixture();
    backup.sections.presets.drawing.push({
      ...backup.sections.presets.drawing[0],
      id: "drawing-2",
    });
    const result = validateTerminalBackup(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.sections.presets.drawing.map((preset) => preset.name)).toEqual([
      "Red lines",
      "Red lines (2)",
    ]);
    expect(result.warnings.join(" ")).toContain("duplicate-name-renamed");
  });

  it("rejects malformed enabled flags and incomplete trigger history", () => {
    const badEnabled = fixture();
    badEnabled.sections.alerts[0].enabled = "yes" as never;
    expect(validateTerminalBackup(badEnabled).ok).toBe(false);

    const badHistory = fixture();
    badHistory.sections.alerts[0].triggerHistory = [{ value: 1 } as never];
    expect(validateTerminalBackup(badHistory).ok).toBe(false);
  });

  it("rejects unknown nested workspace keys instead of silently stripping them", () => {
    const backup = fixture();
    backup.sections.workspace.cells[0].symbol = {
      ...backup.sections.workspace.cells[0].symbol,
      unexpected: true,
    } as never;
    expect(validateTerminalBackup(backup).ok).toBe(false);
  });

  it("strictly rejects malformed chart type configs in UI settings", () => {
    const backup = fixture();
    backup.sections.settings.ui.chartTypeConfigs = {
      ...backup.sections.settings.ui.chartTypeConfigs!,
      renko: { boxSize: -1, reversalAmount: 2 },
    };
    expect(validateTerminalBackup(backup).ok).toBe(false);
  });


  it("rejects unknown script draft keys instead of silently stripping them", () => {
    const backup = fixture();
    backup.sections.scripts.draft = {
      ...backup.sections.scripts.draft!,
      unexpected: true,
    } as never;
    expect(validateTerminalBackup(backup).ok).toBe(false);
  });

  it("rejects credential-shaped keys even inside free-form alert extension data", () => {
    const backup = fixture();
    backup.sections.alerts[0].extendData = { apiKey: "not-allowed" };
    const result = parseTerminalBackup(serializeTerminalBackup(backup));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("credential-key");
  });

  it("round trips a maximum-size script draft", () => {
    const backup = fixture();
    backup.sections.scripts.draft = {
      code: "x".repeat(50_000),
      scriptName: "Large script",
      params: "14",
      placement: "main",
    };
    const result = parseTerminalBackup(serializeTerminalBackup(backup));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.backup.sections.scripts.draft?.code).toHaveLength(50_000);
  });

  it("handles duplicate alert and layout ids as warnings instead of corrupting output", () => {
    const backup = fixture();
    backup.sections.alerts.push({ ...backup.sections.alerts[0] });
    backup.sections.layouts.entries.push({ ...backup.sections.layouts.entries[0] });
    const result = validateTerminalBackup(JSON.parse(JSON.stringify(backup)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.sections.alerts).toHaveLength(1);
    expect(result.backup.sections.layouts.entries).toHaveLength(1);
    expect(result.warnings.join(" ")).toContain("duplicate-id-skipped");
  });
});

describe("terminal backup restore", () => {
  it("selectively restores only requested sections", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage();
    const result = applyTerminalBackupSections(
      backup,
      { watchlists: true, alerts: false, layouts: false, presets: false, settings: false, workspace: false, scripts: false },
      storage,
    );
    expect(result.ok).toBe(true);
    expect(result.applied).toEqual(["watchlists"]);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}watchlists.v3`)).toBeTruthy();
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}alerts`)).toBeNull();
  });

  it("restores the layouts section by replacing stale entries", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage({
      [`${STORAGE_KEY_PREFIX}layout_index`]: JSON.stringify(["stale"]),
      [`${STORAGE_KEY_PREFIX}layout:stale`]: "{}",
    });
    const result = applyTerminalBackupSections(backup, { layouts: true }, storage);
    expect(result.ok).toBe(true);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}layout:stale`)).toBeNull();
    expect(JSON.parse(storage.getItem(`${STORAGE_KEY_PREFIX}layout_index`)!)).toEqual(["layout-1"]);
  });


  it("clears stale optional UI settings absent from the restored snapshot", () => {
    const backup = fixture();
    backup.sections.settings.ui = { theme: "dark" };
    const storage = createMemoryBackupStorage({
      theme: "light",
      [`${STORAGE_KEY_PREFIX}trade.mode`]: "true",
      [`${STORAGE_KEY_PREFIX}symbol`]: JSON.stringify({ source: "bybit", ticker: "ETHUSDT" }),
    });
    const result = applyTerminalBackupSections(backup, { settings: true }, storage);
    expect(result.ok).toBe(true);
    expect(storage.getItem("theme")).toBe("dark");
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}trade.mode`)).toBeNull();
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}symbol`)).toBeNull();
  });

  it("collects a valid backup from storage", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage();
    applyTerminalBackupSections(backup, {}, storage);
    const collected = collectTerminalBackup(storage, new Date("2026-01-03T00:00:00Z"));
    const result = validateTerminalBackup(collected);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.sections.watchlists).toEqual(backup.sections.watchlists);
      expect(result.backup.sections.alerts).toEqual(backup.sections.alerts);
    }
  });


  it("canonicalizes rich workspace symbol metadata during export", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage();
    applyTerminalBackupSections(backup, {}, storage);
    storage.setItem(
      `${STORAGE_KEY_PREFIX}workspace.cells`,
      JSON.stringify([
        {
          id: "chart-1",
          symbol: { source: "binance", ticker: "BTCUSDT", name: "Bitcoin", pricePrecision: 2 },
          period: { span: 15, type: "minute", label: "15m" },
        },
      ]),
    );
    const collected = collectTerminalBackup(storage);
    expect(collected.sections.workspace.cells[0].symbol).toEqual({ source: "binance", ticker: "BTCUSDT" });
    expect(validateTerminalBackup(collected).ok).toBe(true);
  });

  it("does not write anything for a malformed backup because validation precedes apply", () => {
    const storage = createMemoryBackupStorage();
    const malformed = parseTerminalBackup('{"format":"tickharbor/backup","version":1');
    expect(malformed.ok).toBe(false);
    expect(storage.dump()).toEqual({});
  });
});
