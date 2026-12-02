import { describe, expect, it } from "vitest";
import { deriveScreenerValues, screenerMetricValue } from "./screener-derived";
import type { ScreenerTicker } from "./types";

function row(input: Partial<ScreenerTicker> = {}): ScreenerTicker {
  return {
    id: "binance:BTCUSDT",
    ticker: "BTCUSDT",
    name: "Bitcoin",
    source: "binance",
    exchange: "Binance",
    price: 110,
    changePercent: 10,
    volume: 1_000,
    quoteVolume: 110_000,
    high: 120,
    low: 100,
    updatedAt: 0,
    ...input,
  };
}

describe("deriveScreenerValues", () => {
  it("derives absolute price change from price and percent change", () => {
    expect(deriveScreenerValues(row()).changeAbs).toBeCloseTo(10, 8);
    expect(
      deriveScreenerValues(row({ price: 90, changePercent: -10 })).changeAbs,
    ).toBeCloseTo(-10, 8);
  });

  it("prefers reported quote turnover and falls back to volume times price", () => {
    expect(deriveScreenerValues(row({ quoteVolume: 12_345 })).volumeValue).toBe(12_345);
    expect(
      deriveScreenerValues(row({ quoteVolume: undefined, volume: 20, price: 5 }))
        .volumeValue,
    ).toBe(100);
  });

  it("derives high-low range and distances from the session extremes", () => {
    const derived = deriveScreenerValues(row());
    expect(derived.rangePercent).toBeCloseTo(20, 8);
    expect(derived.distanceFromHigh).toBeCloseTo((110 / 120 - 1) * 100, 8);
    expect(derived.distanceFromLow).toBeCloseTo(10, 8);
    expect(derived.volatilityProxy).toBeCloseTo(Math.log(1.2) * 100, 8);
  });

  it("returns null for impossible or incomplete inputs", () => {
    const derived = deriveScreenerValues(
      row({ price: Number.NaN, high: 90, low: 100, changePercent: -100 }),
    );
    expect(derived.changeAbs).toBeNull();
    expect(derived.rangePercent).toBeNull();
    expect(derived.distanceFromHigh).toBeNull();
    expect(derived.distanceFromLow).toBeNull();
    expect(derived.volatilityProxy).toBeNull();
  });
});

describe("screenerMetricValue", () => {
  it("exposes raw and derived numeric metrics through one field interface", () => {
    const input = row();
    expect(screenerMetricValue(input, "price")).toBe(110);
    expect(screenerMetricValue(input, "change")).toBe(10);
    expect(screenerMetricValue(input, "volume")).toBe(1_000);
    expect(screenerMetricValue(input, "volumeValue")).toBe(110_000);
    expect(screenerMetricValue(input, "rangePercent")).toBeCloseTo(20, 8);
  });
});
