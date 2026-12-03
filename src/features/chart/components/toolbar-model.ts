export interface HorizontalOverflowEdges {
  start: boolean;
  end: boolean;
}

const OVERFLOW_EPSILON_PX = 1;

/**
 * Derive which edges of a horizontally scrolling toolbar can reveal more
 * content. A small epsilon absorbs fractional-pixel scroll positions.
 */
export function getHorizontalOverflowEdges(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): HorizontalOverflowEdges {
  const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
  if (maxScrollLeft <= OVERFLOW_EPSILON_PX) return { start: false, end: false };

  return {
    start: scrollLeft > OVERFLOW_EPSILON_PX,
    end: scrollLeft < maxScrollLeft - OVERFLOW_EPSILON_PX,
  };
}

const PREFERRED_QUICK_PERIOD_LABELS = ["1m", "5m", "15m", "1H", "4H", "D"];

/**
 * Pick a compact set of interval pills without losing access to the complete
 * interval list (which remains in the interval menu). Preferred common trading
 * intervals are selected first, then custom intervals fill remaining slots;
 * the final set follows the configured period order.
 */
export function selectQuickPeriods<T extends { label: string }>(
  periods: readonly T[],
  maxVisible = 6,
): T[] {
  const limit = Math.max(0, Math.floor(maxVisible));
  if (periods.length <= limit) return [...periods];
  if (limit === 0) return [];

  const selected = new Set<T>();
  for (const label of PREFERRED_QUICK_PERIOD_LABELS) {
    if (selected.size >= limit) break;
    const period = periods.find((candidate) => candidate.label === label);
    if (period) selected.add(period);
  }

  for (const period of periods) {
    if (selected.size >= limit) break;
    selected.add(period);
  }

  return periods.filter((period) => selected.has(period));
}
