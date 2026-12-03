import {
  CHART_TYPE_RENDERER_INDICATOR_NAME,
  isTimeSeriesChartTypeKey,
  nativeCandleTypeForChartType,
  type CompareRule,
  type TimeSeriesChartTypeKey,
} from "@/core/headless";
import {
  registerIndicator,
  type Chart,
  type IndicatorTemplate,
} from "@/core/klinechart";
import {
  buildTimeSeriesRenderPlan,
  drawTimeSeriesRenderPlan,
  type TimeSeriesRenderColors,
} from "./time-series-renderer";

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const NO_CHANGE_COLOR = "#76808F";
const AREA_BLUE = "#1677FF";

/** klinecharts v10's built-in area defaults (identical in its light/dark themes). */
export const DEFAULT_AREA_STYLE = {
  lineSize: 2,
  lineColor: AREA_BLUE,
  value: "close",
  smooth: false,
  backgroundColor: [
    { offset: 0, color: "rgba(22, 119, 255, 0.01)" },
    { offset: 1, color: "rgba(22, 119, 255, 0.2)" },
  ],
  point: {
    show: true,
    color: AREA_BLUE,
    radius: 4,
    rippleColor: "rgba(22, 119, 255, 0.3)",
    rippleRadius: 8,
    animation: true,
    animationDuration: 1000,
  },
} as const;

export interface TimeSeriesChartStyleSettings {
  candleUpColor: string;
  candleDownColor: string;
  compareRule: CompareRule;
  pricePrecision: number;
}

interface RendererExtendData {
  type: TimeSeriesChartTypeKey;
  colors: TimeSeriesRenderColors;
  compareRule: CompareRule;
  pricePrecision: number;
}

function isRendererExtendData(value: unknown): value is RendererExtendData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Partial<RendererExtendData>;
  return isTimeSeriesChartTypeKey(data.type) && typeof data.colors === "object" && data.colors !== null;
}

function hiddenAreaStyle() {
  return {
    lineColor: TRANSPARENT,
    backgroundColor: TRANSPARENT,
    value: "close",
    point: { show: false },
  };
}

function hiddenBarStyle(compareRule: CompareRule) {
  return {
    upColor: TRANSPARENT,
    upBorderColor: TRANSPARENT,
    upWickColor: TRANSPARENT,
    downColor: TRANSPARENT,
    downBorderColor: TRANSPARENT,
    downWickColor: TRANSPARENT,
    noChangeColor: TRANSPARENT,
    noChangeBorderColor: TRANSPARENT,
    noChangeWickColor: TRANSPARENT,
    compareRule,
  };
}

/** Style patch that hides only the native proxy series; the custom canvas renderer remains responsible for the visible geometry. */
export function buildTimeSeriesProxyStyle(
  type: TimeSeriesChartTypeKey,
  compareRule: CompareRule,
): Record<string, unknown> {
  const nativeType = nativeCandleTypeForChartType(type);
  if (nativeType === "area") {
    return {
      candle: {
        type: "area",
        area: hiddenAreaStyle(),
      },
    };
  }
  return {
    candle: {
      type: "candle_solid",
      bar: hiddenBarStyle(compareRule),
    },
  };
}

/** Restore the native series after a custom time-series type is deselected. */
export function buildNativeChartStyleRestore(
  settings: Pick<TimeSeriesChartStyleSettings, "candleUpColor" | "candleDownColor" | "compareRule">,
): Record<string, unknown> {
  return {
    candle: {
      bar: {
        upColor: settings.candleUpColor,
        upBorderColor: settings.candleUpColor,
        upWickColor: settings.candleUpColor,
        downColor: settings.candleDownColor,
        downBorderColor: settings.candleDownColor,
        downWickColor: settings.candleDownColor,
        noChangeColor: NO_CHANGE_COLOR,
        noChangeBorderColor: NO_CHANGE_COLOR,
        noChangeWickColor: NO_CHANGE_COLOR,
        compareRule: settings.compareRule,
      },
      area: DEFAULT_AREA_STYLE,
    },
  };
}

function areaIsHidden(area: Record<string, unknown> | undefined): boolean {
  return area?.lineColor === TRANSPARENT && area?.backgroundColor === TRANSPARENT;
}

function barsAreHidden(bar: Record<string, unknown> | undefined): boolean {
  return (
    bar?.upColor === TRANSPARENT &&
    bar?.upBorderColor === TRANSPARENT &&
    bar?.upWickColor === TRANSPARENT &&
    bar?.downColor === TRANSPARENT &&
    bar?.downBorderColor === TRANSPARENT &&
    bar?.downWickColor === TRANSPARENT &&
    bar?.noChangeColor === TRANSPARENT &&
    bar?.noChangeBorderColor === TRANSPARENT &&
    bar?.noChangeWickColor === TRANSPARENT
  );
}

function rendererColors(settings: TimeSeriesChartStyleSettings): TimeSeriesRenderColors {
  return {
    line: AREA_BLUE,
    up: settings.candleUpColor,
    down: settings.candleDownColor,
    neutral: NO_CHANGE_COLOR,
    baseline: NO_CHANGE_COLOR,
    high: settings.candleUpColor,
    low: settings.candleDownColor,
    close: AREA_BLUE,
  };
}

function drawChartType(params: Parameters<NonNullable<IndicatorTemplate["draw"]>>[0]): boolean {
  const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
  if (!yAxis) return true;
  const extendData = indicator.extendData;
  if (!isRendererExtendData(extendData)) return true;

  const range = chart.getVisibleRange();
  const plan = buildTimeSeriesRenderPlan({
    type: extendData.type,
    bars: chart.getDataList(),
    visibleFrom: range.realFrom,
    visibleToExclusive: range.realTo,
    xForIndex: (index) => xAxis.convertToPixel(index),
    yForValue: (value) => yAxis.convertToPixel(value),
    // Widget bounding left/top describe DOM placement inside the pane. Canvas
    // drawing coordinates are local to the widget, whose drawable origin is 0,0.
    viewport: { left: 0, top: 0, width: bounding.width, height: bounding.height },
    barSpace: chart.getBarSpace(),
    colors: extendData.colors,
    compareRule: extendData.compareRule,
    pricePrecision: extendData.pricePrecision,
  });

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, bounding.width, bounding.height);
  ctx.clip();
  drawTimeSeriesRenderPlan(ctx, plan);
  ctx.restore();
  return true;
}

export const chartTypeRendererIndicatorTemplate: IndicatorTemplate = {
  name: CHART_TYPE_RENDERER_INDICATOR_NAME,
  shortName: "",
  series: "price",
  figures: [],
  zLevel: 0,
  calc: () => [],
  shouldUpdate: (previous, current) => ({
    calc: false,
    draw: previous.extendData !== current.extendData || previous.visible !== current.visible,
  }),
  draw: drawChartType,
};

let registered = false;

export function ensureChartTypeRendererRegistered(): void {
  if (registered) return;
  registerIndicator(chartTypeRendererIndicatorTemplate);
  registered = true;
}

export function ensureChartTypeRendererIndicator(chart: Chart): void {
  ensureChartTypeRendererRegistered();
  if (chart.getIndicators({ id: CHART_TYPE_RENDERER_INDICATOR_NAME }).length > 0) return;
  chart.createIndicator(
    {
      name: CHART_TYPE_RENDERER_INDICATOR_NAME,
      id: CHART_TYPE_RENDERER_INDICATOR_NAME,
      paneId: "candle_pane",
      visible: false,
    },
    true,
  );
}

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

/**
 * Idempotently synchronize native proxy styles and the internal canvas
 * renderer. This is deliberately safe to call after every React commit: chart
 * settings own the native style layer, while this function reasserts only the
 * proxy hiding needed by the selected type.
 */
export function syncTimeSeriesChartType(
  chart: Chart,
  selectedType: string,
  settings: TimeSeriesChartStyleSettings,
): void {
  ensureChartTypeRendererIndicator(chart);
  const indicator = chart.getIndicators({ id: CHART_TYPE_RENDERER_INDICATOR_NAME })[0];
  if (!indicator) return;

  if (!isTimeSeriesChartTypeKey(selectedType)) {
    if (indicator.visible !== false) {
      chart.overrideIndicator({
        name: CHART_TYPE_RENDERER_INDICATOR_NAME,
        id: CHART_TYPE_RENDERER_INDICATOR_NAME,
        visible: false,
      });
    }
    const candle = chart.getStyles().candle as unknown as {
      bar?: Record<string, unknown>;
      area?: Record<string, unknown>;
    };
    if (areaIsHidden(candle.area) || barsAreHidden(candle.bar)) {
      chart.setStyles(buildNativeChartStyleRestore(settings));
    }
    return;
  }

  const extendData: RendererExtendData = {
    type: selectedType,
    colors: rendererColors(settings),
    compareRule: settings.compareRule,
    pricePrecision: settings.pricePrecision,
  };
  if (indicator.visible !== true || !sameJson(indicator.extendData, extendData)) {
    chart.overrideIndicator({
      name: CHART_TYPE_RENDERER_INDICATOR_NAME,
      id: CHART_TYPE_RENDERER_INDICATOR_NAME,
      visible: true,
      extendData,
    });
  }

  const nativeType = nativeCandleTypeForChartType(selectedType);
  const candle = chart.getStyles().candle as unknown as {
    type?: string;
    bar?: Record<string, unknown>;
    area?: Record<string, unknown>;
  };
  const proxyHidden =
    nativeType === "area" ? areaIsHidden(candle.area) : barsAreHidden(candle.bar);
  if (candle.type !== nativeType || !proxyHidden) {
    chart.setStyles(buildTimeSeriesProxyStyle(selectedType, settings.compareRule));
  }
}
