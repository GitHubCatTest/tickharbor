import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  createChartTypeTransformer,
  normalizeAdvancedChartTypeConfigs,
  parseStrictAdvancedChartTypeConfigs,
} from "./index";
import { KagiTransformer } from "./kagi";
import { LineBreakTransformer } from "./line-break";
import { PointFigureTransformer } from "./point-figure";
import { RenkoTransformer } from "./renko";
import { reversalMet, truncBoxUnits } from "./utils";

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

describe("strict chart-type config parsing and transformer construction", () => {
  const valid = {
    renko: { boxSize: 0.25, reversalAmount: 4 },
    line_break: { reversalAmount: 5 },
    kagi: { reversalAmount: 0.75 },
    point_figure: { boxSize: 2, reversalAmount: 3 },
  };

  it("accepts only exact complete interchange objects", () => {
    expect(parseStrictAdvancedChartTypeConfigs(valid)).toEqual(valid);
    expect(parseStrictAdvancedChartTypeConfigs({ ...valid, extra: true })).toBeNull();
    expect(parseStrictAdvancedChartTypeConfigs({ ...valid, renko: { boxSize: 0.25 } })).toBeNull();
    expect(
      parseStrictAdvancedChartTypeConfigs({
        ...valid,
        renko: { ...valid.renko, spread: true },
      }),
    ).toBeNull();
  });

  it("rejects non-finite, non-positive, fractional-count, and non-number fields without defaulting them", () => {
    for (const patch of [
      { renko: { boxSize: 0, reversalAmount: 4 } },
      { renko: { boxSize: 0.25, reversalAmount: 2.5 } },
      { line_break: { reversalAmount: Number.POSITIVE_INFINITY } },
      { kagi: { reversalAmount: "0.75" } },
      { point_figure: { boxSize: Number.NaN, reversalAmount: 3 } },
    ]) {
      expect(parseStrictAdvancedChartTypeConfigs({ ...valid, ...patch })).toBeNull();
    }
  });

  it("factory returns the concrete transformer for every advanced key and rejects unknown keys", () => {
    expect(createChartTypeTransformer("renko", valid)).toBeInstanceOf(RenkoTransformer);
    expect(createChartTypeTransformer("line_break", valid)).toBeInstanceOf(LineBreakTransformer);
    expect(createChartTypeTransformer("kagi", valid)).toBeInstanceOf(KagiTransformer);
    expect(createChartTypeTransformer("point_figure", valid)).toBeInstanceOf(PointFigureTransformer);
    expect(() => createChartTypeTransformer("unknown" as never, valid)).toThrow(/unsupported/);
  });

  it("box truncation tolerates representation dust but rejects unsafe counts", () => {
    expect(truncBoxUnits(3 * 0.1, 0.1)).toBe(3);
    expect(truncBoxUnits(2.9999999999, 1)).toBe(3);
    expect(truncBoxUnits(2.5, 1)).toBe(2);
    expect(truncBoxUnits(-2.5, 1)).toBe(-2);
    expect(() => truncBoxUnits(Number.MAX_SAFE_INTEGER * 2, 1)).toThrow(/safe integer/);
  });

  it("epsilon-tolerant reversal comparison treats exact and representation-noise thresholds as met", () => {
    expect(reversalMet(1, 1)).toBe(true);
    expect(reversalMet(0.1 + 0.2, 0.3)).toBe(true);
    expect(reversalMet(0.29, 0.3)).toBe(false);
  });
});
