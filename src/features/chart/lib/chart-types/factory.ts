import { KagiTransformer } from "./kagi";
import { LineBreakTransformer } from "./line-break";
import { PointFigureTransformer } from "./point-figure";
import { RenkoTransformer } from "./renko";
import type {
  AdvancedChartTypeConfigs,
  AdvancedChartTypeKey,
  ChartTypeTransformer,
} from "./types";

export function createChartTypeTransformer(
  type: AdvancedChartTypeKey,
  configs: AdvancedChartTypeConfigs,
): ChartTypeTransformer {
  switch (type) {
    case "renko":
      return new RenkoTransformer(configs.renko);
    case "line_break":
      return new LineBreakTransformer(configs.line_break);
    case "kagi":
      return new KagiTransformer(configs.kagi);
    case "point_figure":
      return new PointFigureTransformer(configs.point_figure);
    default:
      throw new Error(`unsupported advanced chart type: ${String(type)}`);
  }
}
