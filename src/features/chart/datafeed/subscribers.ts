import type { CandleAggregator } from "./candles";
import type { KLineData } from "./types";

/**
 * Fan-out set for one shared venue stream/topic.
 *
 * A single base-interval stream can serve subscribers of different periods at
 * once (e.g. a native 5m chart and a 10m chart aggregating the same 5m base
 * candles), so each entry owns its callback and — when its period is not
 * venue-native — its own incremental aggregator. Publishing pushes every base
 * candle through the entry's aggregator; entries whose bucket is still
 * incomplete simply emit nothing rather than a fabricated bar.
 */
export class BarSubscriberSet {
  private readonly entries: Array<{
    callback: (data: KLineData) => void;
    aggregator?: CandleAggregator;
  }> = [];

  add(callback: (data: KLineData) => void, aggregator?: CandleAggregator): void {
    this.entries.push({ callback, aggregator });
  }

  /**
   * Remove the most recently added entry. The Datafeed unsubscribe contract
   * does not identify which callback is being withdrawn, so LIFO is the least
   * surprising approximation while still releasing a consumer reference.
   */
  removeLatest(): boolean {
    return this.entries.pop() !== undefined;
  }

  get size(): number {
    return this.entries.length;
  }

  /** Publish one base-interval candle to every subscriber. */
  publish(baseBar: KLineData): void {
    for (const entry of [...this.entries]) {
      const bar = entry.aggregator ? entry.aggregator.push(baseBar) : baseBar;
      if (!bar) continue;
      try {
        entry.callback(bar);
      } catch (error) {
        console.error("Datafeed subscriber callback failed", error);
      }
    }
  }
}
