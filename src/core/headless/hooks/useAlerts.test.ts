import { describe, expect, it, vi } from "vitest";

// klinecharts reads window.navigator at module scope; provide the minimal
// browser global before vitest evaluates the hook module imports.
vi.hoisted(() => {
  if ((globalThis as { window?: unknown }).window === undefined) {
    Object.defineProperty(globalThis, "window", {
      value: { navigator: { userAgent: "vitest" } },
      configurable: true,
    });
  }
});
import {
  applyAlertTrigger,
  formatAlertNotification,
  getAlertDefaultText,
  getAlertDefinitionDefaultText,
  getAlertFrequency,
  getAlertOverlayLines,
  getAlertStatus,
  isValidAlertCondition,
  isDuplicateAlertTrigger,
  isValidAlertFrequency,
  isValidAlertTarget,
  renderAlertMessage,
  validateAlertSpec,
  MAX_ALERT_TRIGGER_HISTORY,
  type Alert,
} from "./useAlerts";
import {
  appendAlertNotification,
  MAX_ALERT_NOTIFICATION_HISTORY,
  createAlertNotificationEntry,
  isValidAlertNotificationEntry,
  type AlertNotificationEntry,
} from "../provider/featureTypes";

function alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: "a1",
    price: 100,
    condition: "crossing",
    triggered: false,
    ...overrides,
  };
}

describe("alert status and frequency", () => {
  it("defaults legacy alerts to enabled one-shot alerts", () => {
    expect(getAlertFrequency(alert())).toBe("once");
    expect(getAlertStatus(alert())).toBe("active");
  });

  it("derives triggered and disabled states", () => {
    expect(getAlertStatus(alert({ triggered: true }))).toBe("triggered");
    expect(getAlertStatus(alert({ enabled: false }))).toBe("disabled");
    expect(getAlertStatus(alert({ enabled: false, triggered: true }))).toBe("disabled");
  });

  it("keeps a repeating alert active after it is marked triggered by a legacy writer", () => {
    expect(
      getAlertStatus(alert({ frequency: "repeating", triggered: true })),
    ).toBe("active");
  });

  it("validates runtime enum values", () => {
    expect(isValidAlertCondition("crossing_up")).toBe(true);
    expect(isValidAlertCondition("up")).toBe(false);
    expect(isValidAlertFrequency("once")).toBe(true);
    expect(isValidAlertFrequency("once_per_bar")).toBe(true);
    expect(isValidAlertFrequency("always")).toBe(false);
    expect(isValidAlertTarget({ type: "price" })).toBe(true);
    expect(
      isValidAlertTarget({ type: "indicator", indicatorId: "RSI", figureKey: "rsi" }),
    ).toBe(true);
    expect(isValidAlertTarget({ type: "indicator", indicatorId: "RSI" })).toBe(false);
  });
});

describe("applyAlertTrigger", () => {
  it("marks a one-shot alert triggered and records history", () => {
    const next = applyAlertTrigger(alert(), { timestamp: 10, value: 101 });
    expect(next.triggered).toBe(true);
    expect(next.triggerCount).toBe(1);
    expect(next.lastTriggeredAt).toBe(10);
    expect(next.lastTriggerValue).toBe(101);
    expect(next.triggerHistory).toEqual([{ timestamp: 10, value: 101 }]);
  });

  it("re-arms a repeating alert while preserving monotonic history", () => {
    const first = applyAlertTrigger(alert({ frequency: "repeating" }), {
      timestamp: 10,
      value: 101,
    });
    const second = applyAlertTrigger(first, { timestamp: 20, value: 99 });
    expect(second.triggered).toBe(false);
    expect(second.triggerCount).toBe(2);
    expect(second.triggerHistory?.map((h) => h.timestamp)).toEqual([10, 20]);
  });

  it("stores bar/direction signature and detects duplicate wick firings", () => {
    const next = applyAlertTrigger(alert(), {
      timestamp: 10,
      value: 101,
      barTimestamp: 1000,
      direction: "up",
    });
    expect(next.lastTriggerBarTimestamp).toBe(1000);
    expect(next.lastTriggerDirection).toBe("up");
    expect(
      isDuplicateAlertTrigger(next, {
        timestamp: 20,
        value: 102,
        barTimestamp: 1000,
        direction: "up",
      }),
    ).toBe(true);
    expect(
      isDuplicateAlertTrigger(next, {
        timestamp: 20,
        value: 99,
        barTimestamp: 1000,
        direction: "down",
      }),
    ).toBe(false);
    expect(
      isDuplicateAlertTrigger(next, {
        timestamp: 20,
        value: 102,
        barTimestamp: 2000,
        direction: "up",
      }),
    ).toBe(false);
  });

  it("caps stored trigger events without capping the total count", () => {
    const triggerHistory = Array.from({ length: MAX_ALERT_TRIGGER_HISTORY }, (_, i) => ({
      timestamp: i,
      value: i,
    }));
    const next = applyAlertTrigger(
      alert({ triggerCount: 50, triggerHistory }),
      { timestamp: 999, value: 101 },
    );
    expect(next.triggerCount).toBe(51);
    expect(next.triggerHistory).toHaveLength(MAX_ALERT_TRIGGER_HISTORY);
    expect(next.triggerHistory?.at(-1)).toEqual({ timestamp: 999, value: 101 });
    expect(next.triggerHistory?.[0]).toEqual({ timestamp: 1, value: 1 });
  });
});

describe("getAlertDefaultText", () => {
  it("prefers a trimmed message and falls back to precision-formatted price", () => {
    expect(getAlertDefaultText(12.345, " breakout ", 2)).toBe("breakout");
    expect(getAlertDefaultText(12.345, undefined, 3)).toBe("12.345");
    expect(getAlertDefaultText(12.345, "   ", 2)).toBe("12.35");
    expect(getAlertDefaultText(12.345, undefined, Number.NaN)).toBe("12.35");
  });
});

describe("formatAlertNotification", () => {
  it("prefers the user message", () => {
    expect(formatAlertNotification(alert({ message: "BTC breakout" })).body).toBe(
      "BTC breakout",
    );
  });

  it("falls back to target, direction, and threshold", () => {
    expect(formatAlertNotification(alert({ condition: "crossing_up" })).body).toBe(
      "Price crossed up 100",
    );
    expect(
      formatAlertNotification(
        alert({
          target: { type: "indicator", indicatorId: "RSI", figureKey: "rsi" },
        }),
      ).body,
    ).toBe("RSI rsi crossed 100");
  });
});

describe("advanced public alert helpers", () => {
  it("validates advanced targets through the hook re-export", () => {
    expect(
      isValidAlertTarget({ type: "candle", metric: "percent_move", source: "live", lookbackBars: 2 }),
    ).toBe(true);
    expect(
      isValidAlertTarget({ type: "candle", metric: "volume", source: "live", lookbackBars: 2 }),
    ).toBe(false);
    expect(
      validateAlertSpec({
        price: 100,
        condition: "entering_channel",
        channel: { lower: 90, upper: 110 },
      }),
    ).toEqual([]);
  });

  it("formats full definition labels without changing the legacy price label", () => {
    expect(getAlertDefaultText(100, undefined, 2)).toBe("100.00");
    expect(
      getAlertDefinitionDefaultText({ price: 100, condition: "crossing_up" }, undefined, 2),
    ).toBe("100.00");
    expect(
      getAlertDefinitionDefaultText({ price: 2, condition: "greater_than", target: { type: "candle", metric: "percent_move", source: "live" } }, undefined, 1),
    ).toBe("> 2.0%");
    expect(
      getAlertDefinitionDefaultText(
        { price: 100, condition: "entering_channel", channel: { lower: 90, upper: 110 } },
        undefined,
        0,
      ),
    ).toBe("90–110");
  });

  it("derives channel overlay lines and candle targets omit misleading price lines", () => {
    expect(
      getAlertOverlayLines(alert({
        id: "ch",
        condition: "entering_channel",
        channel: { lower: 90, upper: 110 },
      })).map((line) => line.price),
    ).toEqual([110, 90]);
    expect(
      getAlertOverlayLines(alert({
        target: { type: "candle", metric: "volume", source: "completed" },
      })),
    ).toEqual([]);
  });

  it("builds target-aware notification fallback text", () => {
    expect(
      formatAlertNotification(alert({ condition: "greater_than" })).body,
    ).toBe("Price is above 100");
    expect(
      formatAlertNotification(alert({
        condition: "entering_channel",
        channel: { lower: 90, upper: 110 },
      })).body,
    ).toBe("Price entered channel 90–110");
    expect(
      formatAlertNotification(alert({
        target: { type: "candle", metric: "volume", source: "completed" },
        condition: "less_than",
      })).body,
    ).toBe("completed candle volume is below 100");
  });
});

describe("expiration status", () => {
  it("derives expired status only for finite past expirations", () => {
    expect(getAlertStatus(alert({ expiresAt: 500 }), 500)).toBe("expired");
    expect(getAlertStatus(alert({ expiresAt: 501 }), 500)).toBe("active");
    expect(getAlertStatus(alert({ expiresAt: null }), Number.MAX_SAFE_INTEGER)).toBe("active");
  });
});

describe("renderAlertMessage", () => {
  it("renders the supported vocabulary deterministically", () => {
    expect(renderAlertMessage(
      "{{ticker}} close={{close}} value={{value}} figure={{figure}} comparison={{comparison}} time={{time}}",
      {
        ticker: "BTCUSDT",
        close: 1234.5,
        value: 71.23456,
        figure: 72.2,
        comparison: 70.125,
        time: 0,
        precision: 2,
      },
    )).toBe("BTCUSDT close=1234.5 value=71.23 figure=72.2 comparison=70.13 time=1970-01-01T00:00:00.000Z");
  });

  it("uses empty strings for missing values and leaves unsupported placeholders literal", () => {
    expect(renderAlertMessage(
      "[{{ticker}}][{{close}}][{{time}}][{{figure}}] {{unknown}} {{constructor}}",
      { value: 3, precision: 4 },
    )).toBe("[][][][] {{unknown}} {{constructor}}");
  });
});

describe("aggregated alert notifications", () => {
  const entry = (id: string, timestamp: number): AlertNotificationEntry => ({
    id,
    kind: "trigger",
    alertId: `alert-${id}`,
    timestamp,
    title: "Price alert",
    message: `message ${id}`,
  });

  it("orders newest first, replaces duplicate ids, and caps persisted history", () => {
    let entries: AlertNotificationEntry[] = [];
    for (let index = 0; index < MAX_ALERT_NOTIFICATION_HISTORY + 10; index += 1) {
      entries = appendAlertNotification(entries, entry(String(index), index));
    }
    expect(entries).toHaveLength(MAX_ALERT_NOTIFICATION_HISTORY);
    expect(entries[0]?.timestamp).toBe(MAX_ALERT_NOTIFICATION_HISTORY + 9);
    expect(entries.at(-1)?.timestamp).toBe(10);

    const replacement = { ...entry("10", 10), message: "replacement" };
    const replaced = appendAlertNotification(entries, replacement);
    expect(replaced).toHaveLength(MAX_ALERT_NOTIFICATION_HISTORY);
    expect(replaced.filter((item) => item.id === "10")).toHaveLength(1);
    expect(replaced.find((item) => item.id === "10")?.message).toBe("replacement");
  });

  it("validates hydrated notification entries strictly", () => {
    const trigger = { timestamp: 10, value: 101, barTimestamp: 5, direction: "up" as const };
    const created = createAlertNotificationEntry(alert(), trigger);
    expect(isValidAlertNotificationEntry(created)).toBe(true);
    expect(isValidAlertNotificationEntry({ ...created, kind: "other" })).toBe(false);
    expect(isValidAlertNotificationEntry({ ...created, timestamp: Number.NaN })).toBe(false);
    expect(isValidAlertNotificationEntry({ ...created, alertId: undefined })).toBe(false);
    expect(isValidAlertNotificationEntry({ ...created, readAt: 20 })).toBe(true);
    expect(isValidAlertNotificationEntry({ ...created, readAt: Number.NaN })).toBe(false);
    expect(isValidAlertNotificationEntry({ ...created, extra: true })).toBe(false);
  });
});

describe("bar-close duplicate suppression", () => {
  it("suppresses opposite-direction repeats in once-per-bar mode but not plain repeating mode", () => {
    const trigger = {
      timestamp: 10,
      value: 101,
      barTimestamp: 1000,
      direction: "up" as const,
    };
    const oncePerBar = applyAlertTrigger(alert({ frequency: "once_per_bar" }), trigger);
    expect(oncePerBar.triggered).toBe(false);
    expect(isDuplicateAlertTrigger(oncePerBar, { ...trigger, direction: "down" })).toBe(true);

    const repeating = applyAlertTrigger(alert({ frequency: "repeating" }), trigger);
    expect(isDuplicateAlertTrigger(repeating, { ...trigger, direction: "down" })).toBe(false);
    expect(isDuplicateAlertTrigger(repeating, trigger)).toBe(true);
  });

  it("suppresses any second trigger on the same bar regardless of direction", () => {
    const fired = applyAlertTrigger(alert({ evaluation: "bar_close", frequency: "repeating" }), {
      timestamp: 10,
      value: 101,
      barTimestamp: 1000,
      direction: "up",
    });
    expect(isDuplicateAlertTrigger(fired, {
      timestamp: 20,
      value: 99,
      barTimestamp: 1000,
      direction: "down",
    })).toBe(true);
    expect(isDuplicateAlertTrigger(fired, {
      timestamp: 20,
      value: 99,
      barTimestamp: 2000,
      direction: "down",
    })).toBe(false);
  });
});
