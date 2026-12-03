import { describe, expect, it } from "vitest";
import {
  DEFAULT_KLINECHARTS_UI_SETTINGS,
  EXTENDED_SETTINGS_KEYS,
  LEGACY_SETTINGS_KEYS,
  addChartPeriod,
  barCountdownText,
  buildChartInteractionBehavior,
  buildKlinechartsSettingsStyles,
  buildPriceAxisOverride,
  createBarCountdownFormatter,
  extendedSettingsStorageKey,
  formatCountdownDuration,
  normalizeKlinechartsUISettings,
  splitKlinechartsUISettingsForPersistence,
} from "./klinechartsUISettingsModel";

function nested(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>((current, key) => {
    if (typeof current !== "object" || current === null) return undefined;
    return (current as Record<string, unknown>)[key];
  }, value);
}

describe("klinecharts UI settings normalization and migration", () => {
  it("returns defaults for missing or corrupt persisted payloads", () => {
    expect(normalizeKlinechartsUISettings(undefined)).toEqual(DEFAULT_KLINECHARTS_UI_SETTINGS);
    expect(normalizeKlinechartsUISettings("not-json-object")).toEqual(DEFAULT_KLINECHARTS_UI_SETTINGS);
    expect(normalizeKlinechartsUISettings(null)).toEqual(DEFAULT_KLINECHARTS_UI_SETTINGS);
  });

  it("migrates sparse legacy v1 settings without requiring additive keys", () => {
    const migrated = normalizeKlinechartsUISettings({
      candleType: "ohlc",
      candleUpColor: "#123456",
      showCrosshair: false,
      priceAxisType: "percentage",
      tooltipShowRule: "follow_cross",
    });

    expect(migrated).toMatchObject({
      candleType: "ohlc",
      candleUpColor: "#123456",
      showCrosshair: false,
      priceAxisType: "percentage",
      tooltipShowRule: "follow_cross",
      // Additive settings did not exist in v1 and receive safe defaults.
      showCrosshairHorizontalLine: true,
      showBarCountdown: false,
      scrollEnabled: true,
      zoomEnabled: true,
      zoomAnchor: "cursor",
    });
  });

  it("lifts accidentally embedded additive keys, then lets the sidecar override them", () => {
    const embedded = normalizeKlinechartsUISettings({
      showBarCountdown: true,
      zoomEnabled: false,
      zoomAnchor: "last_bar",
    });
    expect(embedded).toMatchObject({
      showBarCountdown: true,
      zoomEnabled: false,
      zoomAnchor: "last_bar",
    });

    const overlaid = normalizeKlinechartsUISettings(
      { zoomEnabled: true, showCrosshairPriceLabel: false },
      embedded,
    );
    expect(overlaid).toMatchObject({
      showBarCountdown: true,
      zoomEnabled: true,
      zoomAnchor: "last_bar",
      showCrosshairPriceLabel: false,
    });
  });

  it("drops unknown keys and falls back per-field for invalid enum and boolean values", () => {
    const base = {
      ...DEFAULT_KLINECHARTS_UI_SETTINGS,
      showGrid: false,
      priceAxisType: "logarithm" as const,
    };
    const normalized = normalizeKlinechartsUISettings(
      {
        candleType: "not-a-type",
        priceAxisType: "index",
        yAxisPosition: "top",
        tooltipShowRule: true,
        showGrid: "false",
        zoomAnchor: "middle",
        unexpected: { nested: true },
      },
      base,
    );

    expect(normalized.candleType).toBe(base.candleType);
    expect(normalized.priceAxisType).toBe("logarithm");
    expect(normalized.yAxisPosition).toBe(base.yAxisPosition);
    expect(normalized.tooltipShowRule).toBe(base.tooltipShowRule);
    expect(normalized.showGrid).toBe(false);
    expect(normalized.zoomAnchor).toBe(base.zoomAnchor);
    expect("unexpected" in normalized).toBe(false);
  });

  it("splits persistence into the strict legacy backup schema and a separate interaction slice", () => {
    const settings = normalizeKlinechartsUISettings({
      ...DEFAULT_KLINECHARTS_UI_SETTINGS,
      showBarCountdown: true,
      scrollEnabled: false,
    });
    const { legacy, extended } = splitKlinechartsUISettingsForPersistence(settings);

    expect(Object.keys(legacy)).toEqual([...LEGACY_SETTINGS_KEYS]);
    expect(Object.keys(extended)).toEqual([...EXTENDED_SETTINGS_KEYS]);
    // This is the compatibility invariant: none of the additive keys may leak
    // into the strictly validated legacy backup object.
    for (const key of EXTENDED_SETTINGS_KEYS) {
      expect(legacy).not.toHaveProperty(key);
    }
    expect(extended).toMatchObject({ showBarCountdown: true, scrollEnabled: false });
    expect(extendedSettingsStorageKey("tickharbor:chart:settings")).toBe(
      "tickharbor:chart:settings.interaction",
    );
  });
});

describe("klinecharts behavior mapping", () => {
  it("maps granular grid, axis-label, price-mark, and countdown settings into native styles", () => {
    const styles = buildKlinechartsSettingsStyles({
      ...DEFAULT_KLINECHARTS_UI_SETTINGS,
      showGrid: true,
      showHorizontalGrid: false,
      showVerticalGrid: true,
      showPriceAxisLabels: false,
      showTimeAxisLabels: false,
      showLastPrice: true,
      showLastPriceLine: false,
      showBarCountdown: true,
    });

    expect(nested(styles, ["grid", "show"])).toBe(true);
    expect(nested(styles, ["grid", "horizontal", "show"])).toBe(false);
    expect(nested(styles, ["grid", "vertical", "show"])).toBe(true);
    expect(nested(styles, ["yAxis", "tickText", "show"])).toBe(false);
    expect(nested(styles, ["xAxis", "tickText", "show"])).toBe(false);
    expect(nested(styles, ["candle", "priceMark", "last", "show"])).toBe(true);
    expect(nested(styles, ["candle", "priceMark", "last", "line", "show"])).toBe(false);

    const extendTexts = nested(styles, ["candle", "priceMark", "last", "extendTexts"]);
    expect(Array.isArray(extendTexts)).toBe(true);
    expect((extendTexts as Record<string, unknown>[])[0]).toMatchObject({
      show: true,
      position: "below_price",
      updateInterval: 1_000,
    });
  });

  it("keeps a crosshair direction mounted when only its axis label is visible", () => {
    const styles = buildKlinechartsSettingsStyles({
      ...DEFAULT_KLINECHARTS_UI_SETTINGS,
      showCrosshairHorizontalLine: false,
      showCrosshairPriceLabel: true,
      showCrosshairVerticalLine: false,
      showCrosshairTimeLabel: false,
    });

    // klinecharts uses horizontal.show/vertical.show as a gate for both line
    // and label. It therefore has to be the OR of the granular settings;
    // hiding it merely because the line is off would make labels impossible.
    expect(nested(styles, ["crosshair", "horizontal", "show"])).toBe(true);
    expect(nested(styles, ["crosshair", "horizontal", "line", "show"])).toBe(false);
    expect(nested(styles, ["crosshair", "horizontal", "text", "show"])).toBe(true);
    expect(nested(styles, ["crosshair", "vertical", "show"])).toBe(false);
    expect(nested(styles, ["crosshair", "vertical", "line", "show"])).toBe(false);
    expect(nested(styles, ["crosshair", "vertical", "text", "show"])).toBe(false);
  });

  it("builds a complete deterministic price-axis override for every scale type change", () => {
    expect(
      buildPriceAxisOverride({
        ...DEFAULT_KLINECHARTS_UI_SETTINGS,
        priceAxisType: "logarithm",
        reverseCoordinate: true,
        yAxisPosition: "left",
        yAxisInside: true,
      }),
    ).toEqual({
      paneId: "candle_pane",
      name: "logarithm",
      reverse: true,
      position: "left",
      inside: true,
    });

    // Resetting to normal is explicit too; omission would leave a recreated
    // or previously overridden axis dependent on transient library state.
    expect(buildPriceAxisOverride(DEFAULT_KLINECHARTS_UI_SETTINGS)).toEqual({
      paneId: "candle_pane",
      name: "normal",
      reverse: false,
      position: "right",
      inside: false,
    });
  });

  it("maps interaction settings to klinecharts APIs and synchronizes cursor affordance", () => {
    expect(
      buildChartInteractionBehavior({
        ...DEFAULT_KLINECHARTS_UI_SETTINGS,
        scrollEnabled: false,
        zoomEnabled: false,
        zoomAnchor: "last_bar",
      }),
    ).toEqual({
      scrollEnabled: false,
      zoomEnabled: false,
      zoomAnchor: "last_bar",
      cursor: "crosshair",
    });

    expect(
      buildChartInteractionBehavior({
        ...DEFAULT_KLINECHARTS_UI_SETTINGS,
        showCrosshair: false,
      }).cursor,
    ).toBe("default");
  });
});

describe("last-price bar countdown", () => {
  it("formats remaining time from the bar open timestamp and period", () => {
    const open = Date.UTC(2026, 0, 2, 10, 0, 0);
    const now = Date.UTC(2026, 0, 2, 10, 3, 30);
    expect(barCountdownText(open, { type: "minute", span: 5 }, now)).toBe("01:30");
    expect(formatCountdownDuration(3_723_000)).toBe("01:02:03");
    expect(formatCountdownDuration(2 * 86_400_000 + 3_723_000)).toBe("2d 01:02:03");
    expect(formatCountdownDuration(-1)).toBe("00:00");
  });

  it("uses UTC-aware month and year addition rather than fixed-day approximations", () => {
    expect(addChartPeriod(Date.UTC(2026, 0, 31), { type: "month", span: 1 })).toBe(
      Date.UTC(2026, 1, 28),
    );
    expect(addChartPeriod(Date.UTC(2024, 0, 31), { type: "month", span: 1 })).toBe(
      Date.UTC(2024, 1, 29),
    );
    expect(addChartPeriod(Date.UTC(2026, 0, 1), { type: "year", span: 1 })).toBe(
      Date.UTC(2027, 0, 1),
    );
  });

  it("formats index zero and delegates all other extend-text requests to the fallback", () => {
    const fallback = (params: { index: number }) => `fallback-${params.index}`;
    const formatter = createBarCountdownFormatter({
      enabled: true,
      period: { type: "minute", span: 5 },
      fallback,
      now: () => Date.UTC(2026, 0, 2, 10, 3, 30),
    });
    const data = {
      timestamp: Date.UTC(2026, 0, 2, 10, 0, 0),
      open: 1,
      high: 1,
      low: 1,
      close: 1,
    };

    expect(formatter({ type: "last_price", data, index: 0 })).toBe("01:30");
    expect(formatter({ type: "last_price", data, index: 1 })).toBe("fallback-1");

    const disabled = createBarCountdownFormatter({
      enabled: false,
      period: { type: "minute", span: 5 },
      fallback,
      now: () => Date.UTC(2026, 0, 2, 10, 3, 30),
    });
    expect(disabled({ type: "last_price", data, index: 0 })).toBe("fallback-0");
  });

  it("returns an empty countdown for malformed periods instead of throwing inside rendering", () => {
    expect(
      barCountdownText(Date.UTC(2026, 0, 1), { type: "minute", span: 0 }, Date.UTC(2026, 0, 1)),
    ).toBe("");
    expect(addChartPeriod(Number.NaN, { type: "minute", span: 1 })).toBeNull();
  });
});
