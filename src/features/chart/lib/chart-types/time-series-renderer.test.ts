import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // The controller import evaluates klinecharts, whose platform detection
  // expects a browser global even though these tests use a mock chart.
  (globalThis as { window?: unknown }).window = { navigator: { userAgent: "vitest" } };
});
import type { KLineData } from "@/core/klinechart";
import {
  isTimeSeriesChartTypeKey,
  nativeCandleTypeForChartType,
  usesCustomTimeSeriesRenderer,
} from "@/core/headless";
import {
  buildTimeSeriesRenderPlan,
  type BuildTimeSeriesRenderPlanInput,
  type TimeSeriesRenderPrimitive,
} from "./time-series-renderer";
import {
  buildNativeChartStyleRestore,
  buildTimeSeriesProxyStyle,
} from "./time-series-controller";

function candle(index: number, open: number, high: number, low: number, close: number): KLineData {
  return { timestamp: (index + 1) * 60_000, open, high, low, close, volume: 10 };
}

function input(
  type: BuildTimeSeriesRenderPlanInput["type"],
  bars: KLineData[],
  overrides: Partial<BuildTimeSeriesRenderPlanInput> = {},
): BuildTimeSeriesRenderPlanInput {
  return {
    type,
    bars,
    visibleFrom: 0,
    visibleToExclusive: bars.length,
    xForIndex: (index) => index * 10 + 5,
    yForValue: (value) => 100 - value,
    viewport: { left: 0, top: 0, width: 100, height: 100 },
    barSpace: { bar: 10, halfBar: 5, gapBar: 8, halfGapBar: 4 },
    compareRule: "previous_close",
    pricePrecision: 2,
    ...overrides,
  };
}

function primitivesOf<K extends TimeSeriesRenderPrimitive["kind"]>(
  primitives: TimeSeriesRenderPrimitive[],
  kind: K,
): Extract<TimeSeriesRenderPrimitive, { kind: K }>[] {
  return primitives.filter((primitive): primitive is Extract<TimeSeriesRenderPrimitive, { kind: K }> => primitive.kind === kind);
}

describe("time-series chart type selection", () => {
  it("recognizes every added type and chooses the native scale proxy without exposing it to klinecharts as a display key", () => {
    for (const type of [
      "line",
      "line_with_markers",
      "step_line",
      "baseline",
      "columns",
      "high_low",
      "hlc_bars",
      "hlc_area",
    ] as const) {
      expect(isTimeSeriesChartTypeKey(type)).toBe(true);
      expect(usesCustomTimeSeriesRenderer(type)).toBe(true);
    }
    expect(nativeCandleTypeForChartType("line")).toBe("area");
    expect(nativeCandleTypeForChartType("baseline")).toBe("area");
    expect(nativeCandleTypeForChartType("columns")).toBe("area");
    expect(nativeCandleTypeForChartType("high_low")).toBe("candle_solid");
    expect(nativeCandleTypeForChartType("hlc_bars")).toBe("candle_solid");
    expect(nativeCandleTypeForChartType("hlc_area")).toBe("candle_solid");
    expect(nativeCandleTypeForChartType("candle_stroke")).toBe("candle_stroke");
    expect(isTimeSeriesChartTypeKey("range")).toBe(false);
  });

  it("builds transparent native proxy styles and a complete native restore patch", () => {
    const areaProxy = buildTimeSeriesProxyStyle("baseline", "previous_close") as any;
    expect(areaProxy.candle.type).toBe("area");
    expect(areaProxy.candle.area.lineColor).toBe("rgba(0, 0, 0, 0)");
    expect(areaProxy.candle.area.point.show).toBe(false);

    const barProxy = buildTimeSeriesProxyStyle("hlc_bars", "previous_close") as any;
    expect(barProxy.candle.type).toBe("candle_solid");
    expect(barProxy.candle.bar.upColor).toBe("rgba(0, 0, 0, 0)");
    expect(barProxy.candle.bar.noChangeWickColor).toBe("rgba(0, 0, 0, 0)");

    const restore = buildNativeChartStyleRestore({
      candleUpColor: "#111111",
      candleDownColor: "#222222",
      compareRule: "current_open",
    }) as any;
    expect(restore.candle.bar.upWickColor).toBe("#111111");
    expect(restore.candle.bar.downWickColor).toBe("#222222");
    expect(restore.candle.bar.compareRule).toBe("current_open");
    expect(restore.candle.area.lineColor).toBe("#1677FF");
    expect(restore.candle.area.point.show).toBe(true);
  });
});

describe("time-series line geometry", () => {
  it("draws a close-price polyline", () => {
    const bars = [candle(0, 10, 15, 8, 20), candle(1, 20, 25, 18, 40)];
    const plan = buildTimeSeriesRenderPlan(input("line", bars));
    const [line] = primitivesOf(plan.primitives, "polyline");
    expect(line.points).toEqual([
      { x: 5, y: 80 },
      { x: 15, y: 60 },
    ]);
  });

  it("draws markers at visible close points in addition to the line", () => {
    const bars = [candle(0, 10, 15, 8, 20), candle(1, 20, 25, 18, 40)];
    const plan = buildTimeSeriesRenderPlan(input("line_with_markers", bars));
    expect(primitivesOf(plan.primitives, "polyline")).toHaveLength(1);
    expect(primitivesOf(plan.primitives, "circle").map((circle) => [circle.x, circle.y])).toEqual([
      [5, 80],
      [15, 60],
    ]);
  });

  it("uses horizontal-then-vertical TradingView step geometry", () => {
    const bars = [candle(0, 10, 15, 8, 20), candle(1, 20, 45, 18, 40)];
    const plan = buildTimeSeriesRenderPlan(input("step_line", bars));
    const [line] = primitivesOf(plan.primitives, "polyline");
    expect(line.points).toEqual([
      { x: 5, y: 80 },
      { x: 15, y: 80 },
      { x: 15, y: 60 },
    ]);
  });

  it("draws a finite horizontal segment when only one continuous point is visible", () => {
    const plan = buildTimeSeriesRenderPlan(input("line", [candle(0, 10, 15, 8, 20)]));
    const [line] = primitivesOf(plan.primitives, "polyline");
    expect(line.points).toEqual([
      { x: 0, y: 80 },
      { x: 10, y: 80 },
    ]);
  });
});

describe("baseline geometry", () => {
  it("splits line and fill exactly at the horizontal baseline crossing", () => {
    const bars = [candle(0, 35, 45, 30, 40), candle(1, 40, 65, 38, 60)];
    const plan = buildTimeSeriesRenderPlan(input("baseline", bars));
    expect(plan.baselineY).toBe(50);

    const lines = primitivesOf(plan.primitives, "polyline");
    expect(lines).toHaveLength(2);
    expect(lines[0].color).toBe("#F92855");
    expect(lines[0].points).toEqual([
      { x: 5, y: 60 },
      { x: 10, y: 50 },
    ]);
    expect(lines[1].color).toBe("#2DC08E");
    expect(lines[1].points).toEqual([
      { x: 10, y: 50 },
      { x: 15, y: 40 },
    ]);

    const fills = primitivesOf(plan.primitives, "polygon");
    expect(fills).toHaveLength(2);
    expect(fills[0].points[0]).toEqual({ x: 5, y: 50 });
    expect(fills[0].points.at(-1)).toEqual({ x: 10, y: 50 });
    expect(fills[1].points[0]).toEqual({ x: 10, y: 50 });
    expect(fills[1].points.at(-1)).toEqual({ x: 15, y: 50 });
  });

  it("rejects out-of-range baseline levels rather than silently misplacing the reference", () => {
    const bars = [candle(0, 35, 45, 30, 40)];
    expect(() => buildTimeSeriesRenderPlan(input("baseline", bars, { baselineLevelPercent: 101 }))).toThrow(/0 through 100/);
  });
});

describe("range and column geometry", () => {
  const bars = [
    candle(0, 30, 50, 20, 40),
    candle(1, 40, 70, 35, 50),
    candle(2, 50, 65, 30, 45),
  ];

  it("draws close columns from the bottom of the scale and colors them by comparison direction", () => {
    const plan = buildTimeSeriesRenderPlan(input("columns", bars));
    const rects = primitivesOf(plan.primitives, "rect");
    expect(rects).toHaveLength(3);
    expect(rects[0].fill).toBe("#76808F");
    expect(rects[1].fill).toBe("#2DC08E");
    expect(rects[2].fill).toBe("#F92855");
    expect(rects[1].y).toBe(50);
    expect(rects[1].y + rects[1].height).toBe(100);
  });

  it("draws high-low columns spanning exactly high through low", () => {
    const plan = buildTimeSeriesRenderPlan(input("high_low", bars, {
      barSpace: { bar: 10, halfBar: 5, gapBar: 8, halfGapBar: 4 },
    }));
    const rects = primitivesOf(plan.primitives, "rect");
    expect(rects[0].y).toBe(50);
    expect(rects[0].height).toBe(30);
    expect(rects[1].y).toBe(30);
    expect(rects[1].height).toBe(35);
    expect(primitivesOf(plan.primitives, "text")).toHaveLength(0);
  });

  it("draws HLC bars with a vertical range and only a right-facing close tick", () => {
    const plan = buildTimeSeriesRenderPlan(input("hlc_bars", bars));
    const groups = primitivesOf(plan.primitives, "segments");
    const segments = groups.flatMap((group) => group.segments);
    expect(segments).toContainEqual({ x1: 5, y1: 50, x2: 5, y2: 80 });
    expect(segments).toContainEqual({ x1: 5, y1: 60, x2: 9, y2: 60 });
    expect(segments.some((segment) => segment.x2 < segment.x1)).toBe(false);
    // Two primitives per bar (range plus close tick); crucially there is no open tick.
    expect(segments).toHaveLength(bars.length * 2);
  });

  it("draws HLC area as high-close and close-low fills plus three lines", () => {
    const plan = buildTimeSeriesRenderPlan(input("hlc_area", bars));
    expect(primitivesOf(plan.primitives, "polygon")).toHaveLength(2);
    expect(primitivesOf(plan.primitives, "polyline")).toHaveLength(3);
    const [highFill, lowFill] = primitivesOf(plan.primitives, "polygon");
    expect(highFill.points[0]).toMatchObject({ x: 5, y: 50 });
    expect(lowFill.points[0]).toMatchObject({ x: 5, y: 60 });
  });
});

describe("time-series controller synchronization", () => {
  type MutableStyles = Record<string, any>;

  function mergePatch(target: MutableStyles, patch: MutableStyles): void {
    for (const [key, value] of Object.entries(patch)) {
      if (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        typeof target[key] === "object" &&
        target[key] !== null &&
        !Array.isArray(target[key])
      ) {
        mergePatch(target[key], value);
      } else {
        target[key] = value;
      }
    }
  }

  function createMockChart() {
    const settings = {
      candle: {
        type: "area",
        bar: {
          upColor: "up",
          upBorderColor: "up",
          upWickColor: "up",
          downColor: "down",
          downBorderColor: "down",
          downWickColor: "down",
          noChangeColor: "neutral",
          noChangeBorderColor: "neutral",
          noChangeWickColor: "neutral",
        },
        area: {
          lineColor: "#1677FF",
          backgroundColor: [],
          point: { show: true },
        },
      },
    };
    const calls = { create: 0, override: 0, setStyles: 0 };
    let indicator: any = null;
    const chart = {
      getIndicators(filter?: { id?: string }) {
        if (!indicator) return [];
        if (filter?.id && indicator.id !== filter.id) return [];
        return [indicator];
      },
      createIndicator(create: any) {
        calls.create += 1;
        indicator = { ...create, extendData: undefined };
        return create.id;
      },
      overrideIndicator(update: any) {
        calls.override += 1;
        indicator = { ...indicator, ...update };
      },
      getStyles() {
        return settings;
      },
      setStyles(patch: any) {
        calls.setStyles += 1;
        mergePatch(settings, patch);
      },
    };
    return { chart: chart as any, calls, styles: settings, indicator: () => indicator };
  }

  const settings = {
    candleUpColor: "#089981",
    candleDownColor: "#F23645",
    compareRule: "previous_close" as const,
    pricePrecision: 2,
  };

  it("hides the area proxy once, keeps synchronization idempotent, and restores real area", async () => {
    const { syncTimeSeriesChartType } = await import("./time-series-controller");
    const mock = createMockChart();

    syncTimeSeriesChartType(mock.chart, "line", settings);
    expect(mock.calls).toEqual({ create: 1, override: 1, setStyles: 1 });
    expect(mock.indicator().visible).toBe(true);
    expect(mock.indicator().extendData.type).toBe("line");
    expect(mock.styles.candle.type).toBe("area");
    expect(mock.styles.candle.area.lineColor).toBe("rgba(0, 0, 0, 0)");
    expect(mock.styles.candle.area.point.show).toBe(false);

    syncTimeSeriesChartType(mock.chart, "line", settings);
    expect(mock.calls).toEqual({ create: 1, override: 1, setStyles: 1 });

    // This is the custom-line → built-in-area transition. The underlying
    // native type remains "area", so restoration cannot rely on a candle.type
    // transition alone.
    syncTimeSeriesChartType(mock.chart, "area", settings);
    expect(mock.calls.override).toBe(2);
    expect(mock.calls.setStyles).toBe(2);
    expect(mock.indicator().visible).toBe(false);
    expect(mock.styles.candle.area.lineColor).toBe("#1677FF");
    expect(mock.styles.candle.area.point.show).toBe(true);
  });

  it("keeps same-id renderer instances independent across simultaneous charts", async () => {
    const { syncTimeSeriesChartType } = await import("./time-series-controller");
    const first = createMockChart();
    const second = createMockChart();

    syncTimeSeriesChartType(first.chart, "line", settings);
    syncTimeSeriesChartType(second.chart, "hlc_bars", settings);

    expect(first.indicator().id).toBe(second.indicator().id);
    expect(first.indicator().extendData.type).toBe("line");
    expect(second.indicator().extendData.type).toBe("hlc_bars");
    expect(first.styles.candle.type).toBe("area");
    expect(second.styles.candle.type).toBe("candle_solid");

    syncTimeSeriesChartType(first.chart, "step_line", settings);
    expect(first.indicator().extendData.type).toBe("step_line");
    expect(second.indicator().extendData.type).toBe("hlc_bars");
    expect(second.indicator().visible).toBe(true);

    syncTimeSeriesChartType(first.chart, "candle_solid", settings);
    expect(first.indicator().visible).toBe(false);
    expect(first.styles.candle.area.lineColor).toBe("#1677FF");
    expect(second.indicator().visible).toBe(true);
    expect(second.indicator().extendData.type).toBe("hlc_bars");
  });
});
