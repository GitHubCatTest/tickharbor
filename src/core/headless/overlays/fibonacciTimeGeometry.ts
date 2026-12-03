export interface FibonacciTimeBounds {
  width: number;
}

export interface FibonacciTimeZoneLine {
  /** Fibonacci multiple of the user-selected base interval. */
  ratio: number;
  /** Vertical line x coordinate in pane pixels. */
  x: number;
  /** True for the two lines that delimit the user-selected base interval. */
  anchor: boolean;
}

/**
 * The standard sequence used by time-zone drawings. The repeated non-Fibonacci
 * value 1 is intentional: ratio 0 marks the first anchor and ratio 1 marks the
 * second; the projection then continues 2, 3, 5, … without duplicating 1.
 */
export const FIBONACCI_TIME_ZONE_RATIOS = [
  0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144,
] as const;

/**
 * Project Fibonacci time-zone x positions from two anchor x coordinates.
 *
 * klinecharts' time axis is categorical (bar index × bar width), so using pane
 * pixels is both correct and stable: scrolling/zooming recomputes the anchors
 * from their persisted timestamps and the projected spacing remains a whole
 * number of bars. The direction is signed, allowing a user to draw the base
 * interval leftwards. Lines outside the current viewport are omitted; the
 * finite ratio set keeps very small intervals from exploding into thousands of
 * canvas figures.
 */
export function computeFibonacciTimeZoneLines(
  firstX: number,
  secondX: number,
  bounds: FibonacciTimeBounds,
  ratios: readonly number[] = FIBONACCI_TIME_ZONE_RATIOS,
): FibonacciTimeZoneLine[] {
  if (
    !Number.isFinite(firstX) ||
    !Number.isFinite(secondX) ||
    !Number.isFinite(bounds.width) ||
    bounds.width < 0 ||
    firstX === secondX
  ) {
    return [];
  }

  const interval = secondX - firstX;
  const lines: FibonacciTimeZoneLine[] = [];
  const epsilon = 1e-9;
  for (const ratio of ratios) {
    if (!Number.isFinite(ratio) || ratio < 0) continue;
    const x = firstX + interval * ratio;
    if (x < -epsilon || x > bounds.width + epsilon) continue;
    lines.push({
      ratio,
      x: x === 0 ? 0 : x,
      anchor: ratio === 0 || ratio === 1,
    });
  }
  return lines;
}
