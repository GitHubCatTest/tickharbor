import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHARE_CHART_SETTINGS,
  MAX_SHARE_ENCODED_CHARS,
  SHARE_STATE_VERSION,
  buildShareUrl,
  decodeShareState,
  decodeShareStateFromUrl,
  encodeShareState,
  validateShareState,
  type ShareState,
} from "./share-state";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "@/features/chart/lib/chart-types";
import { DEFAULT_WORKSPACE_SYNC_SETTINGS } from "@/features/workspace/workspace-layout";

function decodeCompactPayload(encoded: string): Record<string, unknown> {
  const bytes = Uint8Array.from(
    atob(encoded.replaceAll("-", "+").replaceAll("_", "/")),
    (char) => char.charCodeAt(0),
  );
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

function encodeCompactPayload(payload: unknown): string {
  return btoa(JSON.stringify(payload))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function fixture(): ShareState {
  return {
    version: SHARE_STATE_VERSION,
    chart: {
      symbol: { source: "binance", ticker: "BTCUSDT" },
      period: "15m",
      chartType: "renko",
      chartTypeConfigs: {
        ...DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
        renko: { boxSize: 25, reversalAmount: 2 },
      },
      indicators: {
        main: ["MA", "EMA"],
        sub: ["VOL", "RSI"],
        params: { MA: [20], RSI: [14] },
      },
      settings: {
        ...DEFAULT_SHARE_CHART_SETTINGS,
        candleUpColor: "#00AA66",
        candleDownColor: "rgb(220, 40, 80)",
        compareRule: "previous_close",
        showHighPrice: false,
        showIndicatorLastValue: false,
        priceAxisType: "logarithm",
        yAxisPosition: "left",
        yAxisInside: true,
        reverseCoordinate: true,
        showGrid: false,
        showCandleTooltip: false,
        showIndicatorTooltip: false,
        tooltipShowRule: "follow_cross",
      },
    },
    workspace: {
      layout: "2x2",
      cells: [
        {
          id: "chart-1",
          symbol: { source: "binance", ticker: "BTCUSDT" },
          period: { span: 15, type: "minute", label: "15m" },
        },
        {
          id: "chart-2",
          symbol: { source: "bybit", ticker: "ETHUSDT" },
          period: { span: 1, type: "hour", label: "1H" },
        },
      ],
      sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS, symbol: true },
      ratios: {
        "2x2": {
          columns: [0.4, 0.6],
          rows: [0.5, 0.5],
        },
      },
    },
  };
}

describe("share state encoding", () => {
  it("round trips chart and workspace state", () => {
    const state = fixture();
    const decoded = decodeShareState(encodeShareState(state));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toEqual(state);
  });

  it("encodes chart settings as a compact version-2 tuple", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    expect(payload.v).toBe(SHARE_STATE_VERSION);
    expect(Array.isArray(payload.cs)).toBe(true);
    expect((payload.cs as unknown[]).length).toBe(8);
    expect(typeof (payload.cs as unknown[])[7]).toBe("number");
    // The wire format must not duplicate twenty verbose settings key names in
    // every link; the tuple positions and boolean bit-pack are the contract.
    expect(JSON.stringify(payload.cs)).not.toContain("showLastPrice");
  });

  it("round trips a version-2 link whose optional settings slice is absent", () => {
    const state = fixture();
    delete state.chart.settings;
    const payload = decodeCompactPayload(encodeShareState(state));
    expect("cs" in payload).toBe(false);
    const decoded = decodeShareState(encodeCompactPayload(payload));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state).toEqual(state);
  });

  it("migrates a pre-v2 payload forward without inventing chart settings", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    payload.v = 1;
    delete payload.cs;

    const decoded = decodeShareState(encodeCompactPayload(payload));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.warnings).toContain("share.migratedFromV1");
    expect(decoded.state.version).toBe(SHARE_STATE_VERSION);
    expect(decoded.state.chart.settings).toBeUndefined();
    expect(decoded.state.chart.symbol).toEqual({ source: "binance", ticker: "BTCUSDT" });
    expect(decoded.state.workspace?.layout).toBe("2x2");
  });

  it("migrates the v1 visibility extension and rejects cs in a frozen v1 root", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    payload.v = 1;
    delete payload.cs;
    payload.iv = ["sub_RSI"];

    const migrated = decodeShareState(encodeCompactPayload(payload));
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.state.chart.indicators.visibility).toEqual({ sub_RSI: false });
    }

    payload.cs = [];
    expect(decodeShareState(encodeCompactPayload(payload)).ok).toBe(false);
  });

  it("rejects malformed settings tuples instead of stripping them", () => {
    const encodeWithSettings = (cs: unknown) => {
      const payload = decodeCompactPayload(encodeShareState(fixture()));
      payload.cs = cs;
      return encodeCompactPayload(payload);
    };
    const valid = decodeCompactPayload(encodeShareState(fixture())).cs as unknown[];

    const badCases: unknown[] = [
      "settings",
      [],
      [...valid.slice(0, 7)],
      ["renko", ...valid.slice(1)],
      [valid[0], "x".repeat(65), ...valid.slice(2)],
      [valid[0], valid[1], valid[2], "invalid", ...valid.slice(4)],
      [...valid.slice(0, 7), -1],
      [...valid.slice(0, 7), 1.5],
      [...valid.slice(0, 7), 4096],
    ];
    for (const bad of badCases) {
      expect(decodeShareState(encodeWithSettings(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("accepts the boolean bit-mask boundary and restores every flag", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    (payload.cs as unknown[])[7] = 4095;
    const decoded = decodeShareState(encodeCompactPayload(payload));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const settings = decoded.state.chart.settings!;
    for (const key of [
      "showLastPrice",
      "showLastPriceLine",
      "showHighPrice",
      "showLowPrice",
      "showIndicatorLastValue",
      "yAxisInside",
      "reverseCoordinate",
      "showTimeAxis",
      "showGrid",
      "showCrosshair",
      "showCandleTooltip",
      "showIndicatorTooltip",
    ] as const) {
      expect(settings[key]).toBe(true);
    }
  });

  it("fails closed when encoding semantically invalid state", () => {
    const state = fixture();
    state.chart.settings = {
      ...state.chart.settings!,
      priceAxisType: "invalid" as never,
    };
    expect(validateShareState(state).ok).toBe(false);
    expect(() => encodeShareState(state)).toThrow(/invalid share state/);

    const nullSettings = { ...fixture(), chart: { ...fixture().chart, settings: null as never } };
    expect(validateShareState(nullSettings).ok).toBe(false);
    expect(() => encodeShareState(nullSettings)).toThrow(/invalid share state/);
  });

  it("round trips every advanced chart type with distinct strict configs and custom indicator params", () => {
    const cases = [
      ["renko", { boxSize: 0.25, reversalAmount: 4 }],
      ["line_break", { reversalAmount: 5 }],
      ["kagi", { reversalAmount: 0.75 }],
      ["point_figure", { boxSize: 2, reversalAmount: 3 }],
    ] as const;

    for (const [chartType, config] of cases) {
      const state = fixture();
      state.chart.chartType = chartType;
      state.chart.chartTypeConfigs = {
        ...DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
        [chartType]: config,
      };
      state.chart.indicators = {
        main: ["MA", "VPVR"],
        sub: ["VOL", "RSI_TV"],
        params: { MA: [20], VPVR: [48, 70, 1, 1], RSI_TV: [14, 14] },
      };
      const decoded = decodeShareState(encodeShareState(state));
      expect(decoded.ok, chartType).toBe(true);
      if (decoded.ok) expect(decoded.state).toEqual(state);
    }
  });

  it("round trips every added time-series chart type without changing the interchange schema", () => {
    for (const chartType of [
      "line",
      "line_with_markers",
      "step_line",
      "baseline",
      "columns",
      "high_low",
      "hlc_bars",
      "hlc_area",
    ]) {
      const state = fixture();
      state.chart.chartType = chartType;
      const encoded = encodeShareState(state);
      const decoded = decodeShareState(encoded);
      expect(decoded.ok, chartType).toBe(true);
      if (decoded.ok) expect(decoded.state).toEqual(state);
    }
  });

  it("builds a URL with a legacy symbol query and versioned hash", () => {
    const url = buildShareUrl("https://example.test/chart?x=1#old", fixture());
    expect(url).toContain("symbol=BINANCE%3ABTCUSDT");
    expect(url).toContain("#s=");
    const decoded = decodeShareStateFromUrl(url);
    expect(decoded.ok).toBe(true);
  });

  it("rejects malformed base64, JSON, versions, and semantic payloads", () => {
    expect(decodeShareState("not***base64").ok).toBe(false);
    expect(decodeShareState("AAAA").ok).toBe(false);

    const state = fixture();
    const unsupported = { ...state, version: 999 };
    expect(validateShareState(unsupported).ok).toBe(false);

    const encoded = encodeShareState(state);
    const bytes = Uint8Array.from(atob(encoded.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    payload.c = ["binance", "", "15m", "renko"];
    const mutated = btoa(JSON.stringify(payload)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    expect(decodeShareState(mutated).ok).toBe(false);
  });


  it("strictly rejects malformed chart type configs instead of defaulting them", () => {
    const state = fixture();
    const negative = structuredClone(state);
    negative.chart.chartTypeConfigs.renko.boxSize = -1;
    expect(validateShareState(negative).ok).toBe(false);

    const missing = structuredClone(state) as unknown as { chart: { chartTypeConfigs: Record<string, unknown> } };
    delete missing.chart.chartTypeConfigs.renko;
    expect(validateShareState(missing).ok).toBe(false);
  });


  it("refuses to construct links that the receiver would reject as too large", () => {
    const state = fixture();
    state.chart.indicators.main = Array.from({ length: 100 }, (_, index) => `I${index}${"x".repeat(76)}`);
    expect(validateShareState(state).ok).toBe(true);
    expect(() => buildShareUrl("https://example.test/chart", state)).toThrow(/maximum URL payload/);
  });

  it("enforces the encoded size limit", () => {
    expect(decodeShareState("A".repeat(MAX_SHARE_ENCODED_CHARS + 1)).ok).toBe(false);
  });

  it("round trips hidden indicator visibility through the optional iv extension", () => {
    const state = fixture();
    state.chart.indicators.visibility = { main_EMA: false, sub_RSI: false };
    const decoded = decodeShareState(encodeShareState(state));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toEqual(state);
    expect(decoded.state.chart.indicators.visibility).toEqual({
      main_EMA: false,
      sub_RSI: false,
    });
  });

  it("omits the iv key entirely when no indicator is hidden", () => {
    const state = fixture();
    const encoded = encodeShareState(state);
    const bytes = Uint8Array.from(
      atob(encoded.replaceAll("-", "+").replaceAll("_", "/")),
      (c) => c.charCodeAt(0),
    );
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    expect("iv" in payload).toBe(false);

    // A visibility record holding only `true` entries is the visible default:
    // it must not inflate the URL either.
    const withTrue = fixture();
    withTrue.chart.indicators.visibility = { main_MA: true };
    expect(encodeShareState(withTrue)).toBe(encoded);
  });

  it("decodes pre-extension v1 payloads that have no iv key", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    expect("iv" in payload).toBe(false);
    payload.v = 1;
    delete payload.cs;

    const decoded = decodeShareState(encodeCompactPayload(payload));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state.chart.indicators.visibility).toBeUndefined();
    expect(decoded.state.chart.settings).toBeUndefined();
  });

  it("rejects malformed iv payloads instead of stripping them silently", () => {
    const state = fixture();
    const encode = (iv: unknown) => {
      const bytes = Uint8Array.from(
        atob(encodeShareState(state).replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      );
      const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      payload.iv = iv;
      return btoa(JSON.stringify(payload))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    };

    for (const bad of [
      "main_MA",
      [42],
      ["MA"],
      ["main_"],
      ["xmain_MA"],
      ["main_MA", "main_MA"],
      ["main_MA".repeat(40)],
      Array.from({ length: 201 }, (_, index) => `main_I${index}`),
    ]) {
      expect(decodeShareState(encode(bad)).ok, JSON.stringify(bad)).toBe(false);
    }

    expect(decodeShareState(encode([])).ok).toBe(true);
    expect(decodeShareState(encode(["main_MA", "sub_VOL"])).ok).toBe(true);
  });

  it("does not pollute prototypes when decoding crafted visibility ids", () => {
    const state = fixture();
    const bytes = Uint8Array.from(
      atob(encodeShareState(state).replaceAll("-", "+").replaceAll("_", "/")),
      (c) => c.charCodeAt(0),
    );
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    payload.iv = ["main___proto__"];
    const encoded = btoa(JSON.stringify(payload))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    const decoded = decodeShareState(encoded);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.state.chart.indicators.visibility?.["main___proto__"]).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("main___proto__");
  });

  it("keeps a realistic payload with visibility well within the size limit", () => {
    const state = fixture();
    state.chart.indicators.visibility = {
      main_EMA: false,
      sub_RSI: false,
      sub_VOL: false,
    };
    const encoded = encodeShareState(state);
    // A fully-loaded realistic link must stay far below the cap; hidden
    // indicators cost only their id characters.
    expect(encoded.length).toBeLessThan(MAX_SHARE_ENCODED_CHARS / 4);
  });

  it("rejects invalid workspace layouts, duplicate cells, and malformed ratios", () => {
    const state = fixture();
    const duplicateCells = {
      ...state,
      workspace: {
        ...state.workspace!,
        cells: [state.workspace!.cells[0], state.workspace!.cells[0]],
      },
    };
    expect(validateShareState(duplicateCells).ok).toBe(false);

    const badRatios = {
      ...state,
      workspace: {
        ...state.workspace!,
        ratios: { "2x2": { columns: [0], rows: [0.5, 0.5] } },
      },
    };
    expect(validateShareState(badRatios as ShareState).ok).toBe(false);
  });
});

describe("share compare-series tuples", () => {
  const compareFixture = () => ({
    ...fixture(),
    chart: {
      ...fixture().chart,
      compareSeries: [
        { ticker: "ETHUSDT", source: "binance", color: "#fff", visible: true },
        { ticker: "SOLUSDT", color: "#000", visible: false },
      ],
    },
  });

  it("round trips ordered source-aware declarative compare entries", () => {
    const state = compareFixture();
    const decoded = decodeShareState(encodeShareState(state));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toEqual(state);
    expect(JSON.stringify(decoded.state.chart.compareSeries)).not.toMatch(/anchor|compareMap|basePrice|value/);
  });

  it("encodes compare entries compactly and keeps a realistic link below the cap", () => {
    const payload = decodeCompactPayload(encodeShareState(compareFixture()));
    expect(payload.cmp).toEqual([
      ["ETHUSDT", "binance", "#fff", 1],
      ["SOLUSDT", "", "#000", 0],
    ]);
    expect(encodeShareState(compareFixture()).length).toBeLessThan(MAX_SHARE_ENCODED_CHARS);
  });

  it("rejects malformed compare tuples and duplicate canonical keys wholesale", () => {
    const encodeWithCompare = (cmp: unknown) => {
      const payload = decodeCompactPayload(encodeShareState(fixture()));
      payload.cmp = cmp;
      return encodeCompactPayload(payload);
    };
    for (const bad of [
      "ETH",
      [["ETH", "binance", "#fff"]],
      [["ETH", "binance", "#fff", 2]],
      [["", "binance", "#fff", 1]],
      [["ETH", "BINANCE", "#fff", 1], ["eth", "binance", "#000", 1]],
      Array.from({ length: 13 }, (_, index) => [`T${index}`, "", "#fff", 1]),
    ]) {
      expect(decodeShareState(encodeWithCompare(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("keeps v1 frozen: cmp in a v1 root is malformed, while old links still migrate", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    payload.v = 1;
    delete payload.cs;
    const migrated = decodeShareState(encodeCompactPayload(payload));
    expect(migrated.ok).toBe(true);
    if (migrated.ok) expect(migrated.state.chart.compareSeries).toBeUndefined();

    payload.cmp = [];
    expect(decodeShareState(encodeCompactPayload(payload)).ok).toBe(false);
  });

  it("fails closed when asked to encode semantically invalid compare state", () => {
    const state = compareFixture();
    state.chart.compareSeries = [
      { ticker: "ETH", color: "#fff", visible: true },
      { ticker: "eth", color: "#000", visible: true },
    ];
    expect(validateShareState(state).ok).toBe(false);
    expect(() => encodeShareState(state)).toThrow(/invalid share state/);
  });

  it("round-trips exact portable drawing state in v2 links", () => {
    const state = fixture();
    const drawings = [
      {
        name: "segment",
        points: [
          { timestamp: 1_700_000_000_000, value: 100 },
          { timestamp: 1_700_000_600_000, value: 120 },
        ],
        styles: { line: { color: "#fff", size: 2 } },
        lock: true,
        visible: false,
        paneId: "candle_pane",
        zLevel: 4,
      },
    ];
    state.chart.drawings = drawings;
    const decoded = decodeShareState(encodeShareState(state));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state.chart.drawings).toEqual(drawings);
    expect(decodeCompactPayload(encodeShareState(state)).dr).toEqual(drawings);
  });

  it("rejects malformed drawing slices and keeps v1 frozen for drawings", () => {
    const payload = decodeCompactPayload(encodeShareState(fixture()));
    payload.dr = [{ name: "segment", points: [{ timestamp: Number.NaN, value: 1 }] }];
    expect(decodeShareState(encodeCompactPayload(payload)).ok).toBe(false);

    const legacy = decodeCompactPayload(encodeShareState(fixture()));
    legacy.v = 1;
    delete legacy.cs;
    legacy.dr = [];
    expect(decodeShareState(encodeCompactPayload(legacy)).ok).toBe(false);
  });

});
