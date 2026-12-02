import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  normalizeAdvancedChartTypeConfigs,
} from "./index";

describe("normalizeAdvancedChartTypeConfigs", () => {
  it("falls back to defaults for missing and corrupt persisted values", () => {
    expect(normalizeAdvancedChartTypeConfigs(null)).toEqual(DEFAULT_ADVANCED_CHART_TYPE_CONFIGS);
    expect(normalizeAdvancedChartTypeConfigs({ renko: { boxSize: 0 } })).toEqual(
      DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
    );
  });

  it("preserves valid persisted values independently per chart type", () => {
    expect(
      normalizeAdvancedChartTypeConfigs({
        renko: { boxSize: 0.25, reversalAmount: 4 },
        kagi: { reversalAmount: 0.5 },
      }),
    ).toEqual({
      ...DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
      renko: { boxSize: 0.25, reversalAmount: 4 },
      kagi: { reversalAmount: 0.5 },
    });
  });

  it("rejects fractional reversal counts for count-based chart types", () => {
    expect(
      normalizeAdvancedChartTypeConfigs({
        renko: { reversalAmount: 2.5 },
        point_figure: { reversalAmount: 3.2 },
      }).renko.reversalAmount,
    ).toBe(DEFAULT_ADVANCED_CHART_TYPE_CONFIGS.renko.reversalAmount);
  });
});
