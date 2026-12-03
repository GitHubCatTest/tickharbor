import { describe, expect, it } from "vitest";
import {
  applyAlertTemplate,
  buildAlertSpec,
  createAlertDraft,
  formatAlertExpirationInput,
  parseAlertExpirationInput,
  type AlertDraft,
} from "./alertEditorModel";
import type { Alert } from "@/core/headless/provider/featureTypes";

function draft(overrides: Partial<AlertDraft> = {}): AlertDraft {
  return {
    targetKind: "price",
    threshold: "100",
    condition: "crossing_up",
    comparisonKind: "fixed",
    comparisonIndicatorId: "",
    comparisonFigureKey: "",
    channelLower: "",
    channelUpper: "",
    indicatorId: "",
    figureKey: "",
    drawingOverlayId: "",
    candleSource: "live",
    lookbackBars: "1",
    frequency: "once",
    evaluation: "intrabar",
    expiresAtLocal: "",
    enabled: true,
    message: "",
    ...overrides,
  };
}

describe("createAlertDraft", () => {
  it("hydrates advanced candle and channel fields from an alert", () => {
    const alert: Alert = {
      id: "a",
      price: 2,
      condition: "greater_than",
      triggered: false,
      frequency: "repeating",
      enabled: false,
      target: { type: "candle", metric: "percent_move", source: "completed", lookbackBars: 5 },
    };
    expect(createAlertDraft(alert)).toMatchObject({
      targetKind: "percent_move",
      threshold: "2",
      candleSource: "completed",
      lookbackBars: "5",
      frequency: "repeating",
      enabled: false,
    });

    const channel: Alert = {
      id: "c",
      price: 100,
      condition: "entering_channel",
      triggered: false,
      channel: { lower: 90, upper: 110 },
    };
    expect(createAlertDraft(channel)).toMatchObject({
      channelLower: "90",
      channelUpper: "110",
    });
  });

  it("prefills a right-click price for a new price alert", () => {
    expect(createAlertDraft(null, 42.5).threshold).toBe("42.5");
  });
});

describe("buildAlertSpec", () => {
  it("builds a default price target and trims the optional message", () => {
    const result = buildAlertSpec(draft({ message: "  breakout  " }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.spec).toMatchObject({
        price: 100,
        target: { type: "price" },
        message: "breakout",
      });
    }
  });

  it("builds channel bounds and keeps their midpoint as the legacy finite price field", () => {
    const result = buildAlertSpec(draft({
      condition: "leaving_channel",
      threshold: "ignored",
      channelLower: "90.5",
      channelUpper: "110.5",
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.spec.price).toBeCloseTo(100.5);
      expect(result.spec.channel).toEqual({ lower: 90.5, upper: 110.5 });
    }
  });

  it("rejects malformed channels and channels without valid bounds", () => {
    expect(buildAlertSpec(draft({
      condition: "entering_channel",
      channelLower: "110",
      channelUpper: "90",
    })).ok).toBe(false);
    expect(buildAlertSpec(draft({ condition: "entering_channel" })).ok).toBe(false);
  });

  it("requires both parts of an indicator target", () => {
    const missing = buildAlertSpec(draft({ targetKind: "indicator", indicatorId: "sub_RSI_TV" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors).toContain("indicator_required");

    const valid = buildAlertSpec(draft({
      targetKind: "indicator",
      indicatorId: "sub_RSI_TV",
      figureKey: "rsi",
    }));
    expect(valid.ok).toBe(true);
  });

  it("validates candle percent lookback as a bounded integer", () => {
    expect(buildAlertSpec(draft({ targetKind: "percent_move", lookbackBars: "1.5" })).ok).toBe(false);
    expect(buildAlertSpec(draft({ targetKind: "percent_move", lookbackBars: "0" })).ok).toBe(false);
    const valid = buildAlertSpec(draft({ targetKind: "percent_move", lookbackBars: "3" }));
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.spec.target).toEqual({
        type: "candle",
        metric: "percent_move",
        source: "live",
        lookbackBars: 3,
      });
    }
  });

  it("strictly rejects negative volume and non-finite thresholds", () => {
    expect(buildAlertSpec(draft({ targetKind: "volume", threshold: "-1" })).ok).toBe(false);
    expect(buildAlertSpec(draft({ threshold: "" })).ok).toBe(false);
    expect(buildAlertSpec(draft({ threshold: "Infinity" })).ok).toBe(false);
  });
});


describe("expiration and drawing editor fields", () => {
  it("parses an empty expiration as open-ended and round-trips datetime-local input", () => {
    expect(parseAlertExpirationInput("")).toBeNull();
    const timestamp = new Date(2027, 0, 2, 3, 4, 0, 0).getTime();
    const formatted = formatAlertExpirationInput(timestamp);
    expect(formatted).toMatch(/^2027-01-02T\d{2}:\d{2}$/);
    expect(parseAlertExpirationInput(formatted)).toBe(timestamp);
    expect(Number.isNaN(parseAlertExpirationInput("not-a-date"))).toBe(true);
  });

  it("builds drawing-line targets without requiring a redundant manual threshold", () => {
    const result = buildAlertSpec(draft({
      targetKind: "drawing",
      threshold: "",
      drawingOverlayId: "overlay_123",
      evaluation: "bar_close",
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.spec.target).toEqual({ type: "drawing", overlayId: "overlay_123" });
      expect(result.spec.evaluation).toBe("bar_close");
      expect(result.spec.expiresAt).toBeNull();
    }
  });

  it("requires a drawing selection and rejects invalid expiration input", () => {
    const missing = buildAlertSpec(draft({ targetKind: "drawing", threshold: "" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors).toContain("drawing_required");

    const invalidExpiration = buildAlertSpec(draft({ expiresAtLocal: "not-a-date" }));
    expect(invalidExpiration.ok).toBe(false);
    if (!invalidExpiration.ok) {
      expect(invalidExpiration.errors).toContain("expiration_invalid");
    }
  });
});

describe("comparison and templates", () => {
  it("builds dynamic comparisons without requiring a redundant threshold", () => {
    const result = buildAlertSpec(draft({
      targetKind: "indicator",
      indicatorId: "sub_MACD_TV",
      figureKey: "macd",
      threshold: "",
      comparisonKind: "indicator",
      comparisonIndicatorId: "sub_MACD_TV",
      comparisonFigureKey: "signal",
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.spec.price).toBe(0);
      expect(result.spec.comparison).toEqual({
        type: "indicator",
        indicatorId: "sub_MACD_TV",
        figureKey: "signal",
      });
    }
  });

  it("requires complete comparison selections and rejects invalid drawing combinations", () => {
    const incomplete = buildAlertSpec(draft({
      comparisonKind: "indicator",
      comparisonIndicatorId: "sub_MACD_TV",
    }));
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) expect(incomplete.errors).toContain("comparison_required");

    const drawingComparison = buildAlertSpec(draft({
      targetKind: "drawing",
      drawingOverlayId: "line",
      threshold: "",
      comparisonKind: "indicator",
      comparisonIndicatorId: "main_MA",
      comparisonFigureKey: "ma",
    }));
    expect(drawingComparison.ok).toBe(false);
    if (!drawingComparison.ok) {
      expect(drawingComparison.errors).toContain("comparison_target_invalid");
    }
  });

  it("prefills deterministic RSI and MACD templates without submitting them", () => {
    const indicators = [
      { id: "sub_RSI_TV", figures: ["rsi"] },
      { id: "sub_MACD_TV", figures: ["macd", "signal", "histogram"] },
    ];
    const rsi = applyAlertTemplate(draft(), "rsi_overbought", indicators);
    expect(rsi).toMatchObject({
      targetKind: "indicator",
      indicatorId: "sub_RSI_TV",
      figureKey: "rsi",
      threshold: "70",
      condition: "greater_than",
      frequency: "once_per_bar",
      evaluation: "bar_close",
    });

    const macd = applyAlertTemplate(draft(), "macd_cross", indicators);
    expect(macd).toMatchObject({
      targetKind: "indicator",
      indicatorId: "sub_MACD_TV",
      figureKey: "macd",
      comparisonKind: "indicator",
      comparisonIndicatorId: "sub_MACD_TV",
      comparisonFigureKey: "signal",
      condition: "crossing",
    });
    expect(buildAlertSpec(macd).ok).toBe(true);
  });
});
