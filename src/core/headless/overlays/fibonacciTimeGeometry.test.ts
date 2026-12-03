import { describe, expect, it } from "vitest";
import {
  computeFibonacciTimeZoneLines,
  FIBONACCI_TIME_ZONE_RATIOS,
} from "./fibonacciTimeGeometry";

describe("Fibonacci time-zone geometry", () => {
  it("uses the standard deterministic ratio sequence", () => {
    expect(FIBONACCI_TIME_ZONE_RATIOS).toEqual([
      0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144,
    ]);
  });

  it("projects signed bar-space intervals forward from the second anchor", () => {
    const lines = computeFibonacciTimeZoneLines(10, 20, { width: 115 });
    expect(lines).toEqual([
      { ratio: 0, x: 10, anchor: true },
      { ratio: 1, x: 20, anchor: true },
      { ratio: 2, x: 30, anchor: false },
      { ratio: 3, x: 40, anchor: false },
      { ratio: 5, x: 60, anchor: false },
      { ratio: 8, x: 90, anchor: false },
    ]);
  });

  it("supports a leftwards base interval without reversing the ratio order", () => {
    const lines = computeFibonacciTimeZoneLines(100, 90, { width: 120 });
    expect(lines.map((line) => [line.ratio, line.x])).toEqual([
      [0, 100],
      [1, 90],
      [2, 80],
      [3, 70],
      [5, 50],
      [8, 20],
    ]);
  });

  it("omits off-screen projections but keeps lines on exact pane boundaries", () => {
    const lines = computeFibonacciTimeZoneLines(0, 10, { width: 20 });
    expect(lines.map((line) => line.x)).toEqual([0, 10, 20]);
  });

  it("rejects degenerate or invalid input instead of producing NaN figures", () => {
    expect(computeFibonacciTimeZoneLines(10, 10, { width: 100 })).toEqual([]);
    expect(computeFibonacciTimeZoneLines(Number.NaN, 10, { width: 100 })).toEqual([]);
    expect(computeFibonacciTimeZoneLines(0, 10, { width: Number.NaN })).toEqual([]);
    expect(computeFibonacciTimeZoneLines(0, 10, { width: -1 })).toEqual([]);
  });
});
