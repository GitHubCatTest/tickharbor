import type { Chart } from "klinecharts";
import type { Datafeed } from "./types";
import type { TerminalPeriod } from "../data/periods";

/** Minimal runtime-owned resources that must be released exactly once. */
export interface CompareSeriesRuntimeReleasable {
  key: string;
  feed: Datafeed;
  symbolInfo: {
    ticker: string;
    pricePrecision: number;
    volumePrecision: number;
    source?: string;
  };
  period: TerminalPeriod;
  subscribed: boolean;
  chart: Chart;
  indicatorName: string;
}

/**
 * Release the mutable runtime resources owned by one compare series.
 *
 * Both operations deliberately use the feed/chart captured when the series was
 * created. Using current provider objects here would unsubscribe the wrong feed
 * or remove an indicator from the wrong chart after a hot swap.
 */
export function releaseCompareSeriesRuntimeRecord(
  record: CompareSeriesRuntimeReleasable,
  recalcTimers: Map<string, ReturnType<typeof setTimeout>>,
): void {
  const timer = recalcTimers.get(record.key);
  if (timer !== undefined) {
    clearTimeout(timer);
    recalcTimers.delete(record.key);
  }
  if (record.subscribed) {
    try {
      record.feed.unsubscribe(record.symbolInfo as never, record.period);
    } catch {
      // a failing feed must not break series management
    }
    record.subscribed = false;
  }
  try {
    record.chart.removeIndicator({ name: record.indicatorName });
  } catch {
    // indicator/chart may already be disposed
  }
}
