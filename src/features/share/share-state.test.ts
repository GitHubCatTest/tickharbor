import { describe, expect, it } from "vitest";
import {
  MAX_SHARE_ENCODED_CHARS,
  buildShareUrl,
  decodeShareState,
  decodeShareStateFromUrl,
  encodeShareState,
  validateShareState,
  type ShareState,
} from "./share-state";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "@/features/chart/lib/chart-types";
import { DEFAULT_WORKSPACE_SYNC_SETTINGS } from "@/features/workspace/workspace-layout";

function fixture(): ShareState {
  return {
    version: 1,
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
