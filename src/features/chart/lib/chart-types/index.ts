import type { KLineData, Period } from "@/core/klinechart";
import { getBarCloseTimestamp } from "@/features/chart/lib/bar-close";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  type AdvancedChartTypeConfigs,
  type AdvancedChartTypeKey,
  type KagiConfig,
  type LineBreakConfig,
  type PointFigureConfig,
  type RenkoConfig,
} from "./types";
import { createChartTypeTransformer } from "./factory";
import { assertStrictlyAscendingBars } from "./validation";
import { coalesceEmissions } from "./utils";

export {
  ADVANCED_CHART_TYPE_KEYS,
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  isAdvancedChartTypeKey,
  usesBoxSize,
} from "./types";
export type {
  AdvancedChartTypeConfigs,
  AdvancedChartTypeKey,
  ChartTransformRequest,
  ChartTypeTransformer,
  KagiConfig,
  LineBreakConfig,
  PointFigureConfig,
  RenkoConfig,
  TransformContext,
} from "./types";
export {
  ChartTypeValidationError,
  normalizeAdvancedChartTypeConfigs,
  parseStrictAdvancedChartTypeConfigs,
  validateAdvancedChartTypeConfigs,
} from "./validation";
export { createChartTypeTransformer } from "./factory";
export { ChartTypeTransformSession } from "./session";
export { KagiTransformer } from "./kagi";
export { LineBreakTransformer } from "./line-break";
export { PointFigureTransformer } from "./point-figure";
export { RenkoTransformer } from "./renko";
export {
  DEFAULT_TIME_SERIES_RENDER_COLORS,
  buildTimeSeriesRenderPlan,
  colorWithAlpha,
  drawTimeSeriesRenderPlan,
  type BuildTimeSeriesRenderPlanInput,
  type TimeSeriesRenderColors,
  type TimeSeriesRenderPlan,
  type TimeSeriesRenderPrimitive,
} from "./time-series-renderer";
// The controller is intentionally not re-exported here: it imports the
// klinecharts browser runtime, while this index must remain safe for pure
// Node-side validation and transform tests. Import it from
// "./time-series-controller" in browser/chart integration code instead.

export function transformChartTypeBars(
  type: AdvancedChartTypeKey,
  bars: KLineData[],
  configs: AdvancedChartTypeConfigs,
  period?: Period,
): KLineData[] {
  assertStrictlyAscendingBars(bars);
  const transformer = createChartTypeTransformer(type, configs);
  const emissions: KLineData[] = [];
  bars.forEach((bar, index) => {
    const closeTimestamp = period
      ? getBarCloseTimestamp(bar.timestamp, period)
      : (bars[index + 1]?.timestamp ?? bar.timestamp);
    emissions.push(...transformer.processBar(bar, { closeTimestamp }));
  });
  return coalesceEmissions(emissions);
}

function configsWithDefaults(
  patch: Partial<AdvancedChartTypeConfigs>,
): AdvancedChartTypeConfigs {
  return {
    ...DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
    ...patch,
  };
}

export function transformRenkoBars(
  bars: KLineData[],
  config: RenkoConfig,
  period?: Period,
): KLineData[] {
  return transformChartTypeBars("renko", bars, configsWithDefaults({ renko: config }), period);
}

export function transformLineBreakBars(
  bars: KLineData[],
  config: LineBreakConfig,
  period?: Period,
): KLineData[] {
  return transformChartTypeBars(
    "line_break",
    bars,
    configsWithDefaults({ line_break: config }),
    period,
  );
}

export function transformKagiBars(
  bars: KLineData[],
  config: KagiConfig,
  period?: Period,
): KLineData[] {
  return transformChartTypeBars("kagi", bars, configsWithDefaults({ kagi: config }), period);
}

export function transformPointFigureBars(
  bars: KLineData[],
  config: PointFigureConfig,
  period?: Period,
): KLineData[] {
  return transformChartTypeBars(
    "point_figure",
    bars,
    configsWithDefaults({ point_figure: config }),
    period,
  );
}
