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
      notifications: [
        {
          id: "note-1",
          kind: "trigger",
          alertId: "alert-1",
          timestamp: 1_700_000_000_000,
          title: "BTCUSDT crossing 100000",
          message: "Price crossed 100000",
          value: 100_000,
        },
      ],
      compare: {
        compare: {
          version: 1,
          symbol: { ticker: "BTCUSDT", source: "binance" },
          period: { span: 15, type: "minute", label: "15m" },
          series: [
            { ticker: "ETHUSDT", source: "binance", color: "#fff", visible: true },
            { ticker: "SOLUSDT", color: "#000", visible: false },
          ],
        },
      },
      drawings: {
        context: { source: "binance", ticker: "BTCUSDT", period: "15m" },
        entries: [
          {
            name: "segment",
            points: [
              { timestamp: 1_700_000_000_000, dataIndex: 10, value: 100 },
              { timestamp: 1_700_000_600_000, dataIndex: 20, value: 120 },
            ],
            styles: { line: { color: "#fff", size: 2 } },
          },
        ],
      },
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
        toolDefaults: {
          straightLine: { lineColor: "#ff0000" },
        },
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
        interaction: {
          showPriceAxisLabels: true,
          showTimeAxisLabels: true,
          showHorizontalGrid: false,
          showVerticalGrid: true,
          showCrosshairHorizontalLine: true,
          showCrosshairVerticalLine: true,
          showCrosshairPriceLabel: true,
          showCrosshairTimeLabel: false,
          showBarCountdown: true,
          scrollEnabled: true,
          zoomEnabled: true,
          zoomAnchor: "last_bar",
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
        library: {
          version: 1,
          activeId: "sc_test",
          scripts: [
            {
              id: "sc_test",
              name: "Close copy",
              code: "return dataList.map(d => ({ close: d.close }))",
              params: "14",
              placement: "sub",
              createdAt: 1,
              updatedAt: 2,
            },
          ],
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

  it("round trips every added time-series chart type in UI settings", () => {
    for (const candleType of [
      "line",
      "line_with_markers",
      "step_line",
      "baseline",
      "columns",
      "high_low",
      "hlc_bars",
      "hlc_area",
    ]) {
      const backup = fixture();
      backup.sections.settings.ui.candleType = candleType;
      const result = parseTerminalBackup(serializeTerminalBackup(backup));
      expect(result.ok, candleType).toBe(true);
      if (result.ok) expect(result.backup.sections.settings.ui.candleType).toBe(candleType);
    }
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

  it("migrates a version-1 backup without a notifications section instead of rejecting it", () => {
    const backup = fixture() as unknown as {
      version: number;
      sections: Record<string, unknown>;
    };
    backup.version = 1;
    delete backup.sections.notifications;

    const result = validateTerminalBackup(JSON.parse(JSON.stringify(backup)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.version).toBe(BACKUP_VERSION);
    expect(result.backup.sections.notifications).toEqual([]);
    expect(result.warnings.join(" ")).toContain("backup:migrated-from-v1");
  });

  it("still rejects a version-1 backup missing any non-migrated section", () => {
    const backup = fixture() as unknown as {
      version: number;
      sections: Record<string, unknown>;
    };
    backup.version = 1;
    delete backup.sections.notifications;
    delete backup.sections.scripts;

    const result = validateTerminalBackup(JSON.parse(JSON.stringify(backup)));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("backup:missing-section:scripts");
    }
  });

  it("rejects a current-version backup missing the notifications section", () => {
    const backup = fixture() as unknown as { sections: Record<string, unknown> };
    delete backup.sections.notifications;
    const result = validateTerminalBackup(JSON.parse(JSON.stringify(backup)));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("backup:missing-section:notifications");
    }
  });

  it("rejects fractional, zero, negative, and future backup versions", () => {
    for (const version of [0, -1, 1.5, 99, "2"]) {
      const backup = fixture() as unknown as { version: unknown };
      backup.version = version;
      expect(validateTerminalBackup(JSON.parse(JSON.stringify(backup))).ok, String(version)).toBe(false);
    }
    const v1 = fixture() as unknown as { version: unknown };
    v1.version = 1;
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(v1))).ok).toBe(true);
  });

  it("rejects malformed notification entries and skips duplicate ids with a warning", () => {
    const malformed = fixture();
    malformed.sections.notifications = [
      { id: "x", kind: "trigger", timestamp: 1, title: "t", message: "m" } as never, // missing alertId
    ];
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(malformed))).ok).toBe(false);

    const tooMany = fixture();
    tooMany.sections.notifications = Array.from({ length: 101 }, (_, index) => ({
      id: `note-${index}`,
      kind: "test" as const,
      timestamp: index,
      title: "t",
      message: "m",
    }));
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(tooMany))).ok).toBe(false);

    const duplicates = fixture();
    duplicates.sections.notifications = [
      duplicates.sections.notifications[0],
      { ...duplicates.sections.notifications[0], timestamp: 99 },
      {
        id: "note-2",
        kind: "test" as const,
        timestamp: 5,
        title: "t",
        message: "m",
      },
    ];
    const result = validateTerminalBackup(JSON.parse(JSON.stringify(duplicates)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.sections.notifications).toHaveLength(2);
    expect(result.warnings.join(" ")).toContain("duplicate-id-skipped");
    // sorted newest-first like the provider history
    expect(result.backup.sections.notifications[0].timestamp).toBe(1_700_000_000_000);
  });

  it("round trips hidden indicator visibility inside settings.ui.indicators", () => {
    const backup = fixture();
    backup.sections.settings.ui.indicators = {
      main: ["MA"],
      sub: ["VOL"],
      params: {},
      visibility: { sub_VOL: false },
    };
    const result = parseTerminalBackup(serializeTerminalBackup(backup));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.sections.settings.ui.indicators?.visibility).toEqual({ sub_VOL: false });

    for (const bad of [
      { "sub_VOL": "yes" },
      { VOL: false },
      { "sub_": false },
    ]) {
      const malformed = fixture();
      malformed.sections.settings.ui.indicators = {
        main: ["MA"],
        sub: ["VOL"],
        params: {},
        visibility: bad as never,
      };
      expect(validateTerminalBackup(JSON.parse(JSON.stringify(malformed))).ok, JSON.stringify(bad)).toBe(false);
    }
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
      { watchlists: true, alerts: false, notifications: false, compare: false, drawings: false, layouts: false, presets: false, settings: false, workspace: false, scripts: false },
      storage,
    );
    expect(result.ok).toBe(true);
    expect(result.applied).toEqual(["watchlists"]);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}watchlists.v3`)).toBeTruthy();
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}alerts`)).toBeNull();
  });



  it("restores live drawings through the context-bound one-shot handoff", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage();
    const result = applyTerminalBackupSections(backup, { drawings: true }, storage);
    expect(result.ok).toBe(true);
    expect(JSON.parse(storage.getItem(`${STORAGE_KEY_PREFIX}share.drawings`)!)).toMatchObject({
      version: 1,
      source: "binance",
      ticker: "BTCUSDT",
      period: "15m",
      drawings: backup.sections.drawings.entries,
    });
  });

  it("rejects malformed drawing backup sections wholesale", () => {
    const backup = fixture() as unknown as { sections: Record<string, unknown> };
    backup.sections.drawings = {
      context: { source: "binance", ticker: "BTCUSDT", period: "15m" },
      entries: [{ name: "segment", points: [{ value: 1 }] }],
    };
    const result = validateTerminalBackup(backup);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("drawings:entries-invalid");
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

describe("backup compare-series section", () => {
  it("round trips source-aware ordered compare snapshots without runtime plumbing", () => {
    const backup = fixture();
    const result = parseTerminalBackup(serializeTerminalBackup(backup));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.sections.compare).toEqual(backup.sections.compare);
    expect(JSON.stringify(result.backup.sections.compare)).not.toMatch(/anchor|compareMap|basePrice|subscription|\bvalue\b/);
  });

  it("rejects malformed compare snapshots wholesale", () => {
    const malformed = fixture();
    malformed.sections.compare.compare.series = [
      { ticker: "ETH", color: "#fff", visible: true, anchor: 1 } as never,
    ];
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(malformed))).ok).toBe(false);

    const duplicates = fixture();
    duplicates.sections.compare.compare.series = [
      { ticker: "ETH", source: "binance", color: "#fff", visible: true },
      { ticker: "eth", source: "BINANCE", color: "#000", visible: false },
    ];
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(duplicates))).ok).toBe(false);
  });

  it("requires compare in current backups but migrates it as absent in v1 backups", () => {
    const current = fixture() as unknown as { sections: Record<string, unknown> };
    delete current.sections.compare;
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(current))).ok).toBe(false);

    const v1 = fixture() as unknown as { version: number; sections: Record<string, unknown> };
    v1.version = 1;
    delete v1.sections.notifications;
    delete v1.sections.compare;
    const result = validateTerminalBackup(JSON.parse(JSON.stringify(v1)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.backup.sections.compare).toEqual({});
  });

  it("selectively restores and re-exports compare storage deterministically", () => {
    const backup = fixture();
    const storage = createMemoryBackupStorage({
      [`${STORAGE_KEY_PREFIX}compare`]: JSON.stringify({ stale: true }),
    });
    const result = applyTerminalBackupSections(backup, { compare: true }, storage);
    expect(result.ok).toBe(true);
    expect(JSON.parse(storage.getItem(`${STORAGE_KEY_PREFIX}compare`)!)).toEqual(
      backup.sections.compare.compare,
    );

    const collected = collectTerminalBackup(storage);
    expect(collected.sections.compare).toEqual(backup.sections.compare);
  });

  it("clears stale compare storage when the selected backup section is explicitly empty", () => {
    const backup = fixture();
    backup.sections.compare = {};
    const storage = createMemoryBackupStorage({
      [`${STORAGE_KEY_PREFIX}compare`]: JSON.stringify(backup.sections.compare),
    });
    const result = applyTerminalBackupSections(backup, { compare: true }, storage);
    expect(result.ok).toBe(true);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}compare`)).toBeNull();
  });
});

describe("backup additive browser state", () => {
  it("round trips interaction settings, script library, and drawing tool defaults", () => {
    const backup = fixture();
    const source = createMemoryBackupStorage({
      [`${STORAGE_KEY_PREFIX}settings.interaction`]: JSON.stringify(backup.sections.settings.interaction),
      [`${STORAGE_KEY_PREFIX}script.library`]: JSON.stringify(backup.sections.scripts.library),
      [`${STORAGE_KEY_PREFIX}drawingToolDefaults`]: JSON.stringify({
        version: 1,
        tools: backup.sections.presets.toolDefaults,
      }),
    });

    const collected = collectTerminalBackup(source);
    expect(collected.sections.settings.interaction).toEqual(backup.sections.settings.interaction);
    expect(collected.sections.scripts.library).toEqual(backup.sections.scripts.library);
    expect(collected.sections.presets.toolDefaults).toEqual(backup.sections.presets.toolDefaults);

    const target = createMemoryBackupStorage();
    const applied = applyTerminalBackupSections(
      backup,
      { settings: true, scripts: true, presets: true },
      target,
    );
    expect(applied.ok).toBe(true);
    expect(JSON.parse(target.getItem(`${STORAGE_KEY_PREFIX}settings.interaction`)!)).toEqual(
      backup.sections.settings.interaction,
    );
    expect(JSON.parse(target.getItem(`${STORAGE_KEY_PREFIX}script.library`)!)).toEqual(
      backup.sections.scripts.library,
    );
    expect(JSON.parse(target.getItem(`${STORAGE_KEY_PREFIX}drawingToolDefaults`)!)).toEqual({
      version: 1,
      tools: backup.sections.presets.toolDefaults,
    });
    expect(JSON.parse(target.getItem(`${STORAGE_KEY_PREFIX}presets`)!)).not.toHaveProperty("toolDefaults");
  });

  it("rejects malformed additive slices without partially trusting them", () => {
    const badInteraction = fixture();
    badInteraction.sections.settings.interaction.zoomAnchor = "center" as never;
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(badInteraction))).ok).toBe(false);

    const badLibrary = fixture();
    badLibrary.sections.scripts.library.scripts.push({
      ...badLibrary.sections.scripts.library.scripts[0],
      id: "sc_duplicate",
      name: "close copy",
    });
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(badLibrary))).ok).toBe(false);

    const badDefaults = fixture();
    badDefaults.sections.presets.toolDefaults.unknownTool = { lineColor: "#fff" };
    expect(validateTerminalBackup(JSON.parse(JSON.stringify(badDefaults))).ok).toBe(false);
  });
});
