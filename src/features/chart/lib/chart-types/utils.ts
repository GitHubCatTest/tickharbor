import type { KLineData } from "@/core/klinechart";
import type { AdvancedChartTypeKey } from "./types";

export const NON_TIME_TIMESTAMP_STEP_MS = 1;
export const MAX_RENKO_BRICKS_PER_SOURCE_BAR = 1_000;

export function allocateNonTimeTimestamp(
  sourceCloseTimestamp: number,
  occurrenceInSourceBar: number,
  previousTimestamp: number,
): number {
  const desired = sourceCloseTimestamp + occurrenceInSourceBar * NON_TIME_TIMESTAMP_STEP_MS;
  const timestamp = Math.max(desired, previousTimestamp + NON_TIME_TIMESTAMP_STEP_MS);
  if (!Number.isFinite(timestamp)) {
    throw new RangeError("allocated non-time timestamp must be finite");
  }
  return timestamp;
}

export function truncBoxUnits(distance: number, boxSize: number): number {
  const scaled = distance / boxSize;
  if (!Number.isFinite(scaled)) {
    throw new RangeError("box unit count must be finite");
  }
  const rounded = Math.round(scaled);
  const units = Math.abs(scaled - rounded) < 1e-9 ? rounded : Math.trunc(scaled);
  if (!Number.isSafeInteger(units)) {
    throw new RangeError("box unit count exceeds the safe integer range");
  }
  return units;
}

export interface NonTimeBarInput {
  chartType: AdvancedChartTypeKey;
  timestamp: number;
  open: number;
  close: number;
  sequence: number;
  sourceBar: KLineData;
  sourceCloseTimestamp: number;
  sourceRangeStartTimestamp?: number;
  extra?: Record<string, unknown>;
}

export function createNonTimeBar({
  chartType,
  timestamp,
  open,
  close,
  sequence,
  sourceBar,
  sourceCloseTimestamp,
  sourceRangeStartTimestamp,
  extra,
}: NonTimeBarInput): KLineData {
  return {
    ...(extra ?? {}),
    timestamp,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    _chartType: chartType,
    _sequence: sequence,
    _sourceTimestamp: sourceBar.timestamp,
    _sourceCloseTimestamp: sourceCloseTimestamp,
    ...(sourceRangeStartTimestamp !== undefined
      ? {
          _sourceRangeStartTimestamp: sourceRangeStartTimestamp,
          _sourceRangeEndTimestamp: sourceCloseTimestamp,
        }
      : {}),
    _rawOpen: sourceBar.open,
    _rawHigh: sourceBar.high,
    _rawLow: sourceBar.low,
    _rawClose: sourceBar.close,
  };
}

export function coalesceEmissions(emissions: KLineData[]): KLineData[] {
  const order: number[] = [];
  const byTimestamp = new Map<number, KLineData>();
  for (const bar of emissions) {
    if (!byTimestamp.has(bar.timestamp)) {
      order.push(bar.timestamp);
    }
    byTimestamp.set(bar.timestamp, bar);
  }
  return order.map((timestamp) => byTimestamp.get(timestamp)!);
}

export function reversalMet(distance: number, threshold: number): boolean {
  const scale = Math.max(Math.abs(distance), Math.abs(threshold), Number.MIN_VALUE);
  return distance + scale * Number.EPSILON * 8 >= threshold;
}
