import { describe, expect, it } from "vitest";
import type { Chart } from "klinecharts";
import { DRAWING_GROUP_ID } from "./drawingOverlays";
import { CHART_TYPE_RENDERER_INDICATOR_NAME } from "../data/candle-types";
import { serializeChartLayout } from "./layouts";
import {
  parseLayoutImport,
  serializeLayoutEntry,
} from "../utils/layoutTransfer";

interface MockOverlay {
  name: string;
  points: unknown[];
  paneId: string;
  zLevel: number;
  lock?: boolean;
  visible?: boolean;
  mode?: string;
}

function mockChart(overlays: MockOverlay[], indicators: unknown[] = []): Chart {
  return {
    getIndicators: () => indicators,
    getOverlays: (filter?: { groupId?: string }) =>
      filter?.groupId === DRAWING_GROUP_ID ? overlays : [],
  } as unknown as Chart;
}

describe("serializeChartLayout drawing capture", () => {
  it("captures paneId and zLevel so stacking order and pane placement round-trip", () => {
    const chart = mockChart([
      {
        name: "segment",
        points: [{ value: 1 }],
        paneId: "candle_pane",
        zLevel: 0,
      },
      {
        name: "rect",
        points: [{ value: 2 }],
        paneId: "pane_rsi",
        zLevel: 5,
        lock: true,
        visible: false,
        mode: "normal",
      },
    ]);

    const state = serializeChartLayout({
      chart,
      symbol: "BTCUSDT",
      period: "1h",
      indicatorAxes: {},
    });

    expect(state).not.toBeNull();
    expect(state?.drawings).toHaveLength(2);
    expect(state?.drawings[0]).toMatchObject({ paneId: "candle_pane", zLevel: 0 });
    expect(state?.drawings[1]).toMatchObject({
      paneId: "pane_rsi",
      zLevel: 5,
      lock: true,
      visible: false,
      mode: "normal",
    });
  });

  it("does not serialize the internal chart-type renderer as a user indicator", () => {
    const chart = mockChart([], [
      {
        id: CHART_TYPE_RENDERER_INDICATOR_NAME,
        name: CHART_TYPE_RENDERER_INDICATOR_NAME,
        paneId: "candle_pane",
        calcParams: [],
        visible: true,
      },
      {
        id: "main_MA",
        name: "MA",
        paneId: "candle_pane",
        calcParams: [20],
        visible: true,
      },
    ]);

    const state = serializeChartLayout({
      chart,
      symbol: "BTCUSDT",
      period: "1h",
      indicatorAxes: {},
    });

    expect(state?.indicators).toHaveLength(1);
    expect(state?.indicators[0]).toMatchObject({
      paneId: "candle_pane",
      name: "MA",
      calcParams: [20],
      visible: true,
    });
  });

  it("produces drawing state that survives the strict layout export/import round-trip", () => {
    const chart = mockChart([
      {
        name: "segment",
        points: [{ timestamp: 1_700_000_000_000, value: 100 }],
        paneId: "pane_vol",
        zLevel: -3,
      },
    ]);
    const state = serializeChartLayout({
      chart,
      symbol: "BTCUSDT",
      period: "1h",
      indicatorAxes: {},
    });
    expect(state).not.toBeNull();
    if (!state) return;

    const serialized = serializeLayoutEntry({ name: "roundtrip", state });
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const imported = parseLayoutImport(serialized.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.layout.state.drawings[0].paneId).toBe("pane_vol");
      expect(imported.layout.state.drawings[0].zLevel).toBe(-3);
    }
  });
});

describe("serializeChartLayout compare capture", () => {
  it("serializes the exact supplied declarative compare snapshot and excludes compare indicator plumbing", () => {
    const chart = mockChart([], [
      { id: "__cmp_test_ETH", name: "__cmp_test_ETH", paneId: "candle_pane", calcParams: [], visible: true },
      { id: "main_MA", name: "MA", paneId: "candle_pane", calcParams: [20], visible: true },
    ]);
    const compareSeries = {
      version: 1 as const,
      symbol: { ticker: "BTCUSDT", source: "binance" },
      period: { span: 1, type: "hour" as const, label: "1h" },
      series: [
        { ticker: "ETHUSDT", source: "binance", color: "#fff", visible: true },
        { ticker: "SOLUSDT", color: "#000", visible: false },
      ],
    };
    const state = serializeChartLayout({
      chart,
      symbol: "BTCUSDT",
      period: "1h",
      indicatorAxes: {},
      compareSeries,
    });

    expect(state?.compareSeries).toEqual(compareSeries);
    expect(state?.indicators).toHaveLength(1);
    expect(state?.indicators[0].name).toBe("MA");
    expect(JSON.stringify(state?.compareSeries)).not.toMatch(/anchor|compareMap|basePrice|subscription|\bvalue\b/);
  });
});
