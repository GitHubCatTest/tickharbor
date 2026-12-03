import { describe, expect, it } from "vitest";
import {
  claimAlertTrigger,
  evaluateAlert,
  getAlertOverlayLines,
  getAlertPeriodDurationMs,
  isAlertBarComplete,
  validateAlertSpec,
  type Alert,
  type AlertEvaluationBar,
  type AlertTarget,
} from "../provider/featureTypes";

function alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: `test_${Math.random().toString(36).slice(2)}`,
    price: 100,
    condition: "crossing",
    triggered: false,
    ...overrides,
  };
}

function bar(
  timestamp: number,
  close: number,
  overrides: Partial<AlertEvaluationBar> = {},
): AlertEvaluationBar {
  return {
    timestamp,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1_000,
    ...overrides,
  };
}

function minuteBars(closes: number[], start = 0): AlertEvaluationBar[] {
  return closes.map((close, index) => bar(start + index * 60_000, close));
}

function evaluate(
  testAlert: Alert,
  bars: AlertEvaluationBar[],
  input: Partial<Parameters<typeof evaluateAlert>[1]> = {},
) {
  return evaluateAlert(testAlert, {
    bars,
    now: input.now ?? 120_000,
    period: input.period ?? { span: 1, type: "minute" },
    previousValue: input.previousValue ?? null,
    previousComparisonValue: input.previousComparisonValue ?? null,
    readIndicatorValue: input.readIndicatorValue,
    readDrawingValue: input.readDrawingValue,
  });
}

describe("validateAlertSpec", () => {
  it("accepts legacy price-crossing definitions with omitted optional fields", () => {
    expect(validateAlertSpec({ price: 100, condition: "crossing" })).toEqual([]);
  });

  it("accepts every advanced condition and validates channel combinations as one unit", () => {
    expect(
      validateAlertSpec({
        price: 100,
        condition: "entering_channel",
        channel: { lower: 90, upper: 110 },
      }),
    ).toEqual([]);
    expect(
      validateAlertSpec({
        price: 100,
        condition: "leaving_channel",
        channel: { lower: 110, upper: 90 },
      }),
    ).toContain("channel_invalid");
    expect(
      validateAlertSpec({ price: 100, condition: "greater_than", channel: { lower: 90, upper: 110 } }),
    ).toContain("channel_unexpected");
    expect(
      validateAlertSpec({
        price: 2,
        condition: "entering_channel",
        target: { type: "candle", metric: "percent_move", source: "live" },
        channel: { lower: 1, upper: 3 },
      }),
    ).toContain("channel_target_invalid");
  });

  it("strictly validates candle metric targets and threshold ranges", () => {
    expect(
      validateAlertSpec({
        price: 5,
        condition: "greater_than",
        target: { type: "candle", metric: "percent_move", source: "completed", lookbackBars: 3 },
      }),
    ).toEqual([]);
    expect(
      validateAlertSpec({
        price: 1_000,
        condition: "greater_than",
        target: { type: "candle", metric: "volume", source: "live" },
      }),
    ).toEqual([]);
    expect(
      validateAlertSpec({
        price: -1,
        condition: "greater_than",
        target: { type: "candle", metric: "volume", source: "live" },
      }),
    ).toContain("volume_threshold_range");
    expect(
      validateAlertSpec({
        price: 5,
        condition: "greater_than",
        target: { type: "candle", metric: "volume", source: "live", lookbackBars: 2 } as AlertTarget,
      }),
    ).toContain("target_invalid");
    expect(
      validateAlertSpec({
        price: 5,
        condition: "greater_than",
        target: { type: "candle", metric: "percent_move", source: "live", lookbackBars: 1.5 },
      }),
    ).toContain("target_invalid");
  });
});

describe("price crossing evaluation", () => {
  it("preserves intrabar wick detection when the close retraces", () => {
    const result = evaluate(alert({ price: 100, condition: "crossing_up" }), [
      bar(0, 99),
      bar(60_000, 99, { high: 101, low: 98 }),
    ]);
    expect(result.trigger?.direction).toBe("up");
    expect(result.baseline).toBe(99);
    expect(result.trigger?.barTimestamp).toBe(60_000);
  });

  it("detects downward crossings and either-direction crossings", () => {
    const bars = [bar(0, 101), bar(60_000, 99)];
    expect(evaluate(alert({ condition: "crossing_down" }), bars).trigger?.direction).toBe("down");
    expect(evaluate(alert({ condition: "crossing" }), bars).trigger?.direction).toBe("down");
    expect(evaluate(alert({ condition: "crossing_up" }), bars).trigger).toBeNull();
  });

  it("suppresses wick evidence from a bar that opened before the alert was armed", () => {
    const result = evaluate(
      alert({ price: 100, condition: "crossing_up", createdAt: 90_000 }),
      [bar(0, 99), bar(60_000, 99, { high: 101, low: 98 })],
      { previousValue: 99, now: 100_000 },
    );
    expect(result.trigger).toBeNull();
    expect(result.skipped).toBe("condition_not_met");
  });

  it("does not evaluate malformed alerts", () => {
    const result = evaluate(alert({ price: Number.NaN }), minuteBars([99, 101]));
    expect(result.skipped).toBe("invalid");
    expect(result.trigger).toBeNull();
  });
});

describe("edge and channel evaluation", () => {
  it("edge-triggers greater-than only on a false-to-true transition", () => {
    const first = evaluate(alert({ condition: "greater_than" }), minuteBars([99, 101]));
    expect(first.trigger?.direction).toBe("up");
    const stillTrue = evaluate(alert({ condition: "greater_than" }), minuteBars([99, 101, 101]));
    expect(stillTrue.trigger).toBeNull();
  });

  it("uses a wick as honest evidence that price was greater or less than the level", () => {
    const highTouch = evaluate(alert({ condition: "greater_than" }), [
      bar(0, 99),
      bar(60_000, 99, { high: 101 }),
    ]);
    expect(highTouch.trigger?.direction).toBe("up");
    const lowTouch = evaluate(alert({ condition: "less_than" }), [
      bar(0, 101),
      bar(60_000, 101, { low: 99 }),
    ]);
    expect(lowTouch.trigger?.direction).toBe("down");
  });

  it("detects channel entry and exit using close-to-close transitions", () => {
    const channel = { lower: 95, upper: 105 };
    const entering = evaluate(
      alert({ condition: "entering_channel", channel, price: 100 }),
      minuteBars([90, 100]),
    );
    expect(entering.trigger).not.toBeNull();
    const leaving = evaluate(
      alert({ condition: "leaving_channel", channel, price: 100 }),
      minuteBars([100, 110]),
    );
    expect(leaving.trigger).not.toBeNull();
    const stillInside = evaluate(
      alert({ condition: "entering_channel", channel, price: 100 }),
      minuteBars([100, 101]),
    );
    expect(stillInside.trigger).toBeNull();
  });

  it("skips disabled and fired once alerts while still returning observations", () => {
    const bars = minuteBars([99, 101]);
    const disabled = evaluate(alert({ enabled: false }), bars);
    expect(disabled.skipped).toBe("disabled");
    expect(disabled.value).toBe(101);
    const fired = evaluate(alert({ triggered: true }), bars);
    expect(fired.skipped).toBe("already_triggered");
    expect(fired.value).toBe(101);
  });
});

describe("candle metric evaluation", () => {
  it("computes percentage move over the requested live-candle lookback", () => {
    const target: AlertTarget = {
      type: "candle",
      metric: "percent_move",
      source: "live",
      lookbackBars: 2,
    };
    const result = evaluate(
      alert({ price: 5, condition: "greater_than", target }),
      minuteBars([100, 102, 110]),
      { previousValue: 2 },
    );
    expect(result.value).toBeCloseTo(10);
    expect(result.trigger?.direction).toBe("up");
  });

  it("uses the latest completed candle rather than a forming candle when requested", () => {
    const target: AlertTarget = {
      type: "candle",
      metric: "percent_move",
      source: "completed",
    };
    const bars = minuteBars([100, 110, 200]);
    const result = evaluate(alert({ price: 5, condition: "greater_than", target }), bars, {
      now: 125_000,
      previousValue: 1,
    });
    // The bar at 120s is still forming at 125s, so the observation is the
    // completed 60s bar: 110 versus the prior 100.
    expect(result.barTimestamp).toBe(60_000);
    expect(result.value).toBeCloseTo(10);
    expect(result.trigger).not.toBeNull();
  });

  it("uses the newest candle as completed once its period end has passed", () => {
    const target: AlertTarget = {
      type: "candle",
      metric: "percent_move",
      source: "completed",
    };
    const result = evaluate(alert({ price: 5, condition: "greater_than", target }), minuteBars([100, 110, 121]), {
      now: 180_000,
      previousValue: 1,
    });
    expect(result.barTimestamp).toBe(120_000);
    expect(result.value).toBeCloseTo(10);
  });

  it("evaluates volume thresholds and reports missing volume honestly", () => {
    const target: AlertTarget = { type: "candle", metric: "volume", source: "live" };
    const fired = evaluate(
      alert({ price: 1_500, condition: "greater_than", target }),
      [bar(0, 100, { volume: 900 }), bar(60_000, 101, { volume: 2_000 })],
      { previousValue: 900 },
    );
    expect(fired.trigger).not.toBeNull();

    const missing = evaluate(
      alert({ price: 1_500, condition: "greater_than", target }),
      [bar(0, 100, { volume: undefined }), bar(60_000, 101, { volume: undefined })],
      { previousValue: 900 },
    );
    expect(missing.skipped).toBe("no_data");
    expect(missing.trigger).toBeNull();
  });

  it("requires a sampled baseline for candle series so arming is not retroactive", () => {
    const target: AlertTarget = { type: "candle", metric: "percent_move", source: "live" };
    const result = evaluate(
      alert({ price: 5, condition: "greater_than", target }),
      minuteBars([100, 110]),
    );
    expect(result.value).toBeCloseTo(10);
    expect(result.skipped).toBe("no_baseline");
    expect(result.trigger).toBeNull();
  });
});

describe("indicator evaluation and period completeness", () => {
  it("reads indicator figure values through the supplied accessor", () => {
    const target: AlertTarget = { type: "indicator", indicatorId: "sub_RSI_TV", figureKey: "rsi" };
    const result = evaluate(alert({ price: 70, condition: "crossing_up", target }), minuteBars([100, 101]), {
      previousValue: 65,
      readIndicatorValue: (indicatorId, figureKey) =>
        indicatorId === "sub_RSI_TV" && figureKey === "rsi" ? 72 : null,
    });
    expect(result.value).toBe(72);
    expect(result.trigger?.direction).toBe("up");
  });

  it("computes fixed and calendar period durations conservatively", () => {
    expect(getAlertPeriodDurationMs({ span: 5, type: "minute" }, 0)).toBe(300_000);
    expect(getAlertPeriodDurationMs({ span: 2, type: "week" }, 0)).toBe(14 * 86_400_000);
    const monthStart = Date.UTC(2024, 0, 1);
    expect(getAlertPeriodDurationMs({ span: 1, type: "month" }, monthStart)).toBe(31 * 86_400_000);
    expect(isAlertBarComplete(0, { span: 1, type: "minute" }, 60_000)).toBe(true);
    expect(isAlertBarComplete(0, { span: 1, type: "minute" }, 59_999)).toBe(false);
    expect(isAlertBarComplete(0, { span: 1, type: "unknown" }, 999_999)).toBe(false);
  });
});

describe("overlay line derivation and cross-cell claims", () => {
  it("creates no misleading price-axis lines for candle metric alerts", () => {
    expect(
      getAlertOverlayLines(
        alert({ target: { type: "candle", metric: "volume", source: "live" } }),
      ),
    ).toEqual([]);
  });

  it("uses two scoped line ids for channel alerts", () => {
    const lines = getAlertOverlayLines(
      alert({ id: "channel1", condition: "entering_channel", channel: { lower: 90, upper: 110 } }),
    );
    expect(lines.map((line) => [line.id, line.price])).toEqual([
      ["channel1", 110],
      ["channel1::channel-lower", 90],
    ]);
  });

  it("claims the same simultaneous firing only once but permits a later count generation", () => {
    const testAlert = alert({ id: "claim_test", triggerCount: 0 });
    const trigger = { timestamp: 1_000, value: 101, barTimestamp: 60_000, direction: "up" as const };
    expect(claimAlertTrigger(testAlert, trigger)).toBe(true);
    expect(claimAlertTrigger(testAlert, trigger)).toBe(false);
    expect(claimAlertTrigger({ ...testAlert, triggerCount: 1 }, trigger)).toBe(true);
  });
});

describe("expiration, bar-close, and drawing-line evaluation", () => {
  it("validates expiration and evaluation granularity", () => {
    expect(validateAlertSpec({
      price: 100,
      condition: "crossing",
      evaluation: "bar_close",
      expiresAt: 1_800_000_000_000,
    })).toEqual([]);
    expect(validateAlertSpec({
      price: 100,
      condition: "crossing",
      evaluation: "sometimes",
    })).toContain("evaluation_invalid");
    expect(validateAlertSpec({
      price: 100,
      condition: "crossing",
      expiresAt: Number.POSITIVE_INFINITY,
    })).toContain("expiration_invalid");
    expect(validateAlertSpec({
      price: 100,
      condition: "crossing",
      expiresAt: null,
    })).toEqual([]);
  });

  it("skips expired alerts while open-ended alerts remain evaluable", () => {
    const bars = minuteBars([99, 101]);
    const expired = evaluate(
      alert({ condition: "crossing_up", expiresAt: 100_000 }),
      bars,
      { now: 100_000 },
    );
    expect(expired.skipped).toBe("expired");
    expect(expired.trigger).toBeNull();

    const openEnded = evaluate(
      alert({ condition: "crossing_up", expiresAt: null }),
      bars,
      { now: 100_000 },
    );
    expect(openEnded.trigger?.direction).toBe("up");
  });

  it("bar-close granularity evaluates the newest completed bar instead of the forming bar", () => {
    const bars = [
      bar(0, 99),
      bar(60_000, 101),
      bar(120_000, 50),
    ];
    const result = evaluate(
      alert({ condition: "crossing_up", evaluation: "bar_close" }),
      bars,
      { now: 120_000, period: { span: 1, type: "minute" } },
    );
    expect(result.trigger?.direction).toBe("up");
    expect(result.trigger?.barTimestamp).toBe(60_000);
    expect(result.value).toBe(101);
  });

  it("bar-close granularity ignores wick touches that retraced before the close", () => {
    const bars = [
      bar(0, 99),
      bar(60_000, 99, { high: 101, low: 98 }),
    ];
    const input = { now: 120_000, period: { span: 1, type: "minute" } };
    expect(
      evaluate(alert({ condition: "crossing_up", evaluation: "bar_close" }), bars, input).trigger,
    ).toBeNull();
    expect(
      evaluate(alert({ condition: "crossing_up", evaluation: "intrabar" }), bars, input).trigger?.direction,
    ).toBe("up");
  });

  it("reads indicator values at the completed bar index for bar-close alerts", () => {
    const indexes: Array<number | undefined> = [];
    const result = evaluate(
      alert({
        condition: "crossing_up",
        evaluation: "bar_close",
        target: { type: "indicator", indicatorId: "RSI", figureKey: "rsi" },
      }),
      [bar(0, 1), bar(60_000, 1), bar(120_000, 1)],
      {
        now: 120_000,
        period: { span: 1, type: "minute" },
        previousValue: 99,
        readIndicatorValue: (_indicator, _figure, index) => {
          indexes.push(index);
          return index === 1 ? 101 : 50;
        },
      },
    );
    expect(indexes).toEqual([1]);
    expect(result.trigger?.barTimestamp).toBe(60_000);
  });

  it("evaluates drawing-line levels dynamically at current and baseline bars", () => {
    const result = evaluate(
      alert({
        condition: "crossing_up",
        evaluation: "bar_close",
        target: { type: "drawing", overlayId: "line-1" },
      }),
      [bar(0, 99), bar(60_000, 101), bar(120_000, 50)],
      {
        now: 120_000,
        period: { span: 1, type: "minute" },
        readDrawingValue: (_id, timestamp) => (timestamp === 0 ? 100 : timestamp === 60_000 ? 100 : 0),
      },
    );
    expect(result.trigger?.direction).toBe("up");
    expect(result.baseline).toBe(99);
  });

  it("does not fire a drawing-line alert when its drawing is missing", () => {
    const result = evaluate(
      alert({
        condition: "crossing_up",
        target: { type: "drawing", overlayId: "missing" },
      }),
      minuteBars([99, 101]),
      { readDrawingValue: () => null },
    );
    expect(result.skipped).toBe("no_data");
    expect(result.trigger).toBeNull();
  });
});

describe("dynamic indicator comparison evaluation", () => {
  const comparison = { type: "indicator" as const, indicatorId: "main_MA", figureKey: "ma" };

  it("validates the comparison shape and rejects ambiguous channel/drawing combinations", () => {
    expect(validateAlertSpec({
      price: 0,
      condition: "crossing",
      comparison,
    })).toEqual([]);
    expect(validateAlertSpec({
      price: 0,
      condition: "crossing",
      comparison: { type: "indicator", indicatorId: "main_MA" },
    })).toContain("comparison_invalid");
    expect(validateAlertSpec({
      price: 100,
      condition: "entering_channel",
      channel: { lower: 90, upper: 110 },
      comparison,
    })).toContain("comparison_unexpected");
    expect(validateAlertSpec({
      price: 0,
      condition: "crossing",
      target: { type: "drawing", overlayId: "line" },
      comparison,
    })).toContain("comparison_target_invalid");
  });

  it("crosses price against an indicator figure using aligned current and prior bars", () => {
    const result = evaluate(
      alert({ price: 0, condition: "crossing_up", comparison }),
      [bar(0, 99), bar(60_000, 101)],
      {
        readIndicatorValue: (_indicator, _figure, index) => index === 0 ? 100 : 100,
      },
    );
    expect(result.comparison).toBe(100);
    expect(result.baseline).toBe(99);
    expect(result.trigger?.direction).toBe("up");
  });

  it("does not fire when both price and comparison move but their ordering does not change", () => {
    const result = evaluate(
      alert({ price: 0, condition: "crossing_up", comparison }),
      [bar(0, 99), bar(60_000, 101)],
      {
        readIndicatorValue: (_indicator, _figure, index) => index === 0 ? 98 : 102,
      },
    );
    expect(result.trigger).toBeNull();
    expect(result.skipped).toBe("condition_not_met");
  });

  it("crosses one indicator figure through another using sampled baselines without retroactive arming", () => {
    const target = { type: "indicator" as const, indicatorId: "sub_MACD_TV", figureKey: "macd" };
    const dynamic = {
      type: "indicator" as const,
      indicatorId: "sub_MACD_TV",
      figureKey: "signal",
    };
    const reader = (_id: string, figure: string) => figure === "macd" ? 3 : 2;
    const first = evaluate(
      alert({ price: 0, condition: "crossing_up", target, comparison: dynamic }),
      minuteBars([1, 2]),
      { readIndicatorValue: reader },
    );
    expect(first.skipped).toBe("no_baseline");
    expect(first.trigger).toBeNull();

    const second = evaluate(
      alert({ price: 0, condition: "crossing_up", target, comparison: dynamic }),
      minuteBars([1, 2]),
      { previousValue: 1, previousComparisonValue: 2, readIndicatorValue: reader },
    );
    expect(second.value).toBe(3);
    expect(second.comparison).toBe(2);
    expect(second.trigger?.direction).toBe("up");
  });

  it("requires the comparison series to be present rather than firing against missing data", () => {
    const result = evaluate(
      alert({ price: 0, condition: "crossing_up", comparison }),
      minuteBars([99, 101]),
      { readIndicatorValue: () => null },
    );
    expect(result.skipped).toBe("no_data");
    expect(result.trigger).toBeNull();
    expect(getAlertOverlayLines(alert({ comparison }))).toEqual([]);
  });
});
