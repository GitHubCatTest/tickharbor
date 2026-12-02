import type { IndicatorTemplate, KLineData } from "klinecharts";

const OPEN = [9, 10, 11, 12, 11, 10];
const HIGH = [10, 12, 13, 13, 12, 11];
const LOW = [8, 9, 10, 10, 9, 9];
const CLOSE = [9, 11, 12, 11, 10, 10];
const VOLUME = [100, 150, 200, 50, 100, 120];

export function fixtureBars(): KLineData[] {
  return OPEN.map((open, index) => ({
    timestamp: index * 60_000,
    open,
    high: HIGH[index],
    low: LOW[index],
    close: CLOSE[index],
    volume: VOLUME[index],
  }));
}

export function barsFromCloses(closeValues: number[]): KLineData[] {
  return closeValues.map((close, index) => ({
    timestamp: index * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 100,
  }));
}

export function constantBars(length = 40, price = 10, volume = 100): KLineData[] {
  return Array.from({ length }, (_, index) => ({
    timestamp: index * 60_000,
    open: price,
    high: price,
    low: price,
    close: price,
    volume,
  }));
}

export function runCalc(
  template: IndicatorTemplate,
  dataList: KLineData[],
  calcParams = template.calcParams,
): Record<string, number | null>[] {
  return template.calc(dataList, { calcParams } as never) as Record<string, number | null>[];
}

export function expectClose(actual: number | null | undefined, expected: number, digits = 8): void {
  if (actual === null || actual === undefined) {
    throw new Error(`expected ${actual} to be close to ${expected}`);
  }
  const tolerance = 0.5 * 10 ** -digits;
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`expected ${actual} to be within ${tolerance} of ${expected}`);
  }
}

export function figureKeys(template: IndicatorTemplate): string[] {
  return (template.figures ?? []).map((figure) => figure.key);
}
