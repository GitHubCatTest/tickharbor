import type { KLineData } from "@/core/klinechart";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  type AdvancedChartTypeConfigs,
  type KagiConfig,
  type LineBreakConfig,
  type PointFigureConfig,
  type RenkoConfig,
  type TransformContext,
} from "./types";

export class ChartTypeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChartTypeValidationError";
  }
}

export function assertPositiveFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new ChartTypeValidationError(`${name} must be a positive finite number`);
  }
}

export function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ChartTypeValidationError(`${name} must be a positive integer`);
  }
}

export function validateRenkoConfig(config: RenkoConfig): void {
  assertPositiveFinite(config?.boxSize, "renko boxSize");
  assertPositiveInteger(config?.reversalAmount, "renko reversalAmount");
}

export function validateLineBreakConfig(config: LineBreakConfig): void {
  assertPositiveInteger(config?.reversalAmount, "line break reversalAmount");
}

export function validateKagiConfig(config: KagiConfig): void {
  assertPositiveFinite(config?.reversalAmount, "kagi reversalAmount");
}

export function validatePointFigureConfig(config: PointFigureConfig): void {
  assertPositiveFinite(config?.boxSize, "point and figure boxSize");
  assertPositiveInteger(config?.reversalAmount, "point and figure reversalAmount");
}

export function validateAdvancedChartTypeConfigs(configs: AdvancedChartTypeConfigs): void {
  validateRenkoConfig(configs?.renko);
  validateLineBreakConfig(configs?.line_break);
  validateKagiConfig(configs?.kagi);
  validatePointFigureConfig(configs?.point_figure);
}

function validPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function validPositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export function normalizeAdvancedChartTypeConfigs(value: unknown): AdvancedChartTypeConfigs {
  const root = objectRecord(value);
  const renko = objectRecord(root.renko);
  const lineBreak = objectRecord(root.line_break);
  const kagi = objectRecord(root.kagi);
  const pointFigure = objectRecord(root.point_figure);
  const defaults = DEFAULT_ADVANCED_CHART_TYPE_CONFIGS;

  return {
    renko: {
      boxSize: validPositiveNumber(renko.boxSize, defaults.renko.boxSize),
      reversalAmount: validPositiveInteger(
        renko.reversalAmount,
        defaults.renko.reversalAmount,
      ),
    },
    line_break: {
      reversalAmount: validPositiveInteger(
        lineBreak.reversalAmount,
        defaults.line_break.reversalAmount,
      ),
    },
    kagi: {
      reversalAmount: validPositiveNumber(kagi.reversalAmount, defaults.kagi.reversalAmount),
    },
    point_figure: {
      boxSize: validPositiveNumber(pointFigure.boxSize, defaults.point_figure.boxSize),
      reversalAmount: validPositiveInteger(
        pointFigure.reversalAmount,
        defaults.point_figure.reversalAmount,
      ),
    },
  };
}


function strictRecord(value: unknown, allowedKeys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  const allowed = new Set(allowedKeys);
  if (keys.length !== allowedKeys.length || keys.some((key) => !allowed.has(key))) return null;
  return record;
}

function strictPositiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function strictPositiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Strict interchange validation for shared/imported chart-type configs. Unlike
 * normalizeAdvancedChartTypeConfigs (which repairs browser-local state), this
 * never silently replaces malformed or omitted values with defaults.
 */
export function parseStrictAdvancedChartTypeConfigs(value: unknown): AdvancedChartTypeConfigs | null {
  const root = strictRecord(value, ["renko", "line_break", "kagi", "point_figure"]);
  if (!root) return null;
  const renko = strictRecord(root.renko, ["boxSize", "reversalAmount"]);
  const lineBreak = strictRecord(root.line_break, ["reversalAmount"]);
  const kagi = strictRecord(root.kagi, ["reversalAmount"]);
  const pointFigure = strictRecord(root.point_figure, ["boxSize", "reversalAmount"]);
  if (!renko || !lineBreak || !kagi || !pointFigure) return null;

  const renkoBoxSize = strictPositiveNumber(renko.boxSize);
  const renkoReversal = strictPositiveInteger(renko.reversalAmount);
  const lineBreakReversal = strictPositiveInteger(lineBreak.reversalAmount);
  const kagiReversal = strictPositiveNumber(kagi.reversalAmount);
  const pointFigureBoxSize = strictPositiveNumber(pointFigure.boxSize);
  const pointFigureReversal = strictPositiveInteger(pointFigure.reversalAmount);
  if (
    renkoBoxSize === null ||
    renkoReversal === null ||
    lineBreakReversal === null ||
    kagiReversal === null ||
    pointFigureBoxSize === null ||
    pointFigureReversal === null
  ) {
    return null;
  }

  return {
    renko: { boxSize: renkoBoxSize, reversalAmount: renkoReversal },
    line_break: { reversalAmount: lineBreakReversal },
    kagi: { reversalAmount: kagiReversal },
    point_figure: { boxSize: pointFigureBoxSize, reversalAmount: pointFigureReversal },
  };
}

export function assertValidSourceBar(bar: KLineData): void {
  if (!bar || typeof bar !== "object") {
    throw new ChartTypeValidationError("source bar must be an object");
  }
  for (const key of ["timestamp", "open", "high", "low", "close"] as const) {
    if (!Number.isFinite(bar[key])) {
      throw new ChartTypeValidationError(`source bar ${key} must be finite`);
    }
  }
  if (bar.high < bar.low) {
    throw new ChartTypeValidationError("source bar high must be greater than or equal to low");
  }
}

export function resolveCloseTimestamp(bar: KLineData, context?: TransformContext): number {
  const closeTimestamp = context?.closeTimestamp ?? bar.timestamp;
  if (!Number.isFinite(closeTimestamp) || closeTimestamp < bar.timestamp) {
    throw new ChartTypeValidationError("source close timestamp must be finite and not precede the bar timestamp");
  }
  return closeTimestamp;
}

export function assertStrictlyAscendingBars(bars: KLineData[]): void {
  let previous: number | null = null;
  for (const bar of bars) {
    assertValidSourceBar(bar);
    if (previous !== null && bar.timestamp <= previous) {
      throw new ChartTypeValidationError("source bars must be strictly ascending by timestamp");
    }
    previous = bar.timestamp;
  }
}
