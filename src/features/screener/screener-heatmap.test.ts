import { describe, expect, it } from "vitest";
import {
  createDefaultScreenerHeatmapSettings,
  normalizeScreenerHeatmapSettings,
  screenerHeatmapColorValue,
  screenerHeatmapSizeValue,
  screenerHeatmapTileColor,
  selectScreenerHeatmapRows,
} from "./screener-heatmap";
import type { ScreenerTicker } from "./types";

function row(
  input: Partial<ScreenerTicker> & Pick<ScreenerTicker, "ticker" | "source">,
): ScreenerTicker {
  return {
    id: `${input.source}:${input.ticker}`,
    ticker: input.ticker,
    name: input.name ?? input.ticker,
    source: input.source,
    exchange: input.exchange ?? input.source,
    price: input.price ?? 100,
    changePercent: input.changePercent ?? 0,
    volume: input.volume ?? 1_000,
    quoteVolume: input.quoteVolume,
    high: input.high ?? 110,
    low: input.low ?? 90,
    updatedAt: input.updatedAt ?? 0,
  };
}

describe("screener heatmap settings", () => {
  it("defaults to turnover-sized tiles colored by performance", () => {
    expect(createDefaultScreenerHeatmapSettings()).toEqual({
      sizeMetric: "volumeValue",
      colorMetric: "change",
    });
    expect(normalizeScreenerHeatmapSettings(null)).toEqual(
      createDefaultScreenerHeatmapSettings(),
    );
  });

  it("accepts supported persisted values and rejects unknown values", () => {
    expect(
      normalizeScreenerHeatmapSettings({
        sizeMetric: "volume",
        colorMetric: "volatilityProxy",
      }),
    ).toEqual({ sizeMetric: "volume", colorMetric: "volatilityProxy" });
    expect(
      normalizeScreenerHeatmapSettings({
        sizeMetric: "marketCap",
        colorMetric: "rsi",
      }),
    ).toEqual(createDefaultScreenerHeatmapSettings());
  });
});

describe("screener heatmap metrics and row selection", () => {
  const rows = [
    row({ ticker: "AAAUSDT", source: "okx", volume: 100, quoteVolume: 10_000 }),
    row({ ticker: "AAAUSDT", source: "binance", volume: 100, quoteVolume: 10_000 }),
    row({ ticker: "BBBUSDT", source: "bybit", volume: 500, quoteVolume: 2_000 }),
  ];

  it("uses quote turnover or base volume according to the size metric", () => {
    expect(screenerHeatmapSizeValue(rows[0], "volumeValue")).toBe(10_000);
    expect(screenerHeatmapSizeValue(rows[0], "volume")).toBe(100);
  });

  it("selects rows by the chosen metric without collapsing venue twins", () => {
    expect(
      selectScreenerHeatmapRows(rows, 3, "volumeValue").map((entry) => entry.id),
    ).toEqual(["binance:AAAUSDT", "okx:AAAUSDT", "bybit:BBBUSDT"]);
    expect(
      selectScreenerHeatmapRows(rows, 2, "volume").map((entry) => entry.id),
    ).toEqual(["bybit:BBBUSDT", "binance:AAAUSDT"]);
    expect(selectScreenerHeatmapRows(rows, 0, "volume")).toEqual([]);
  });

  it("exposes raw color metric values including derived range", () => {
    const sample = row({ ticker: "RANGE", source: "okx", high: 120, low: 80 });
    expect(screenerHeatmapColorValue(sample, "rangePercent")).toBeCloseTo(50, 8);
    expect(screenerHeatmapColorValue(sample, "change")).toBe(0);
  });
});

describe("screenerHeatmapTileColor", () => {
  it("uses diverging bull and bear scales for signed performance", () => {
    expect(screenerHeatmapTileColor(4, "change")).toContain("var(--bull)");
    expect(screenerHeatmapTileColor(-4, "change")).toContain("var(--bear)");
    expect(screenerHeatmapTileColor(4, "change")).not.toBe(
      screenerHeatmapTileColor(8, "change"),
    );
  });

  it("uses distinct sequential scales for one-sided metrics", () => {
    expect(screenerHeatmapTileColor(5, "rangePercent")).toContain("var(--warning)");
    expect(screenerHeatmapTileColor(5, "volatilityProxy")).toContain("var(--info)");
    expect(screenerHeatmapTileColor(1_000_000, "volumeValue")).toContain("var(--primary)");
  });

  it("uses a muted neutral treatment for missing values", () => {
    expect(screenerHeatmapTileColor(null, "change")).toContain("var(--muted)");
    expect(screenerHeatmapTileColor(Number.NaN, "rangePercent")).toContain("var(--muted)");
  });
});
