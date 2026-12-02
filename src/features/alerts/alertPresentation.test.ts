import { describe, expect, it } from "vitest";
import type { Alert } from "@/core/headless/provider/featureTypes";
import {
  alertMatchesSearch,
  filterAlerts,
  formatAlertObservedValue,
  formatAlertThreshold,
} from "./alertPresentation";

function alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: Math.random().toString(36).slice(2),
    price: 100,
    condition: "crossing",
    triggered: false,
    ...overrides,
  };
}

describe("alert presentation filtering", () => {
  const price = alert({ id: "p", message: "Breakout" });
  const indicator = alert({
    id: "i",
    target: { type: "indicator", indicatorId: "sub_RSI_TV", figureKey: "rsi" },
    enabled: false,
  });
  const volume = alert({
    id: "v",
    target: { type: "candle", metric: "volume", source: "completed" },
    triggered: true,
  });
  const alerts = [price, indicator, volume];

  it("searches message, condition, target, and threshold case-insensitively", () => {
    expect(alertMatchesSearch(price, "break")).toBe(true);
    expect(alertMatchesSearch(indicator, "rsi")).toBe(true);
    expect(alertMatchesSearch(volume, "completed")).toBe(true);
    expect(alertMatchesSearch(price, "100")).toBe(true);
    expect(alertMatchesSearch(price, "missing")).toBe(false);
  });

  it("filters independently by derived status and target kind", () => {
    expect(filterAlerts(alerts, "", "disabled", "all")).toEqual([indicator]);
    expect(filterAlerts(alerts, "", "triggered", "all")).toEqual([volume]);
    expect(filterAlerts(alerts, "", "all", "volume")).toEqual([volume]);
    expect(filterAlerts(alerts, "break", "all", "price")).toEqual([price]);
    expect(filterAlerts(alerts, "break", "disabled", "all")).toEqual([]);
  });

  it("formats unit-aware thresholds and observed values", () => {
    expect(formatAlertThreshold(alert({
      condition: "entering_channel",
      channel: { lower: 90, upper: 110 },
    }))).toBe("90–110");
    expect(formatAlertThreshold(alert({
      price: 2.5,
      target: { type: "candle", metric: "percent_move", source: "live" },
    }))).toBe("2.5%");
    expect(formatAlertObservedValue(volume, 12_500_000)).toContain("M");
    expect(formatAlertObservedValue(alert({
      target: { type: "candle", metric: "percent_move", source: "live" },
    }), 2.345)).toBe("2.35%");
  });
});
