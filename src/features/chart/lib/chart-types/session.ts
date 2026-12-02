import type { KLineData, Period } from "@/core/klinechart";
import {
  assertValidPeriod,
  getBarCloseTimestamp,
  isBarClosedAt,
} from "@/features/chart/lib/bar-close";
import { createChartTypeTransformer } from "./factory";
import type {
  AdvancedChartTypeConfigs,
  AdvancedChartTypeKey,
  ChartTypeTransformer,
} from "./types";
import { assertStrictlyAscendingBars, assertValidSourceBar } from "./validation";

export class ChartTypeTransformSession {
  private transformer: ChartTypeTransformer;
  private bars: KLineData[] = [];
  private pendingBar: KLineData | null = null;
  private lastProcessedSourceTimestamp: number | null = null;

  constructor(
    private readonly type: AdvancedChartTypeKey,
    private readonly period: Period,
    private readonly configs: AdvancedChartTypeConfigs,
  ) {
    assertValidPeriod(period);
    this.transformer = createChartTypeTransformer(type, configs);
  }

  reset(): void {
    this.transformer = createChartTypeTransformer(this.type, this.configs);
    this.bars = [];
    this.pendingBar = null;
    this.lastProcessedSourceTimestamp = null;
  }

  loadHistory(bars: KLineData[], now: number): KLineData[] {
    this.reset();
    assertStrictlyAscendingBars(bars);

    let completeCount = bars.length;
    let pending: KLineData | null = null;
    const last = bars[bars.length - 1];
    if (last && !isBarClosedAt(last.timestamp, this.period, now)) {
      completeCount -= 1;
      pending = { ...last };
    }

    for (let index = 0; index < completeCount; index += 1) {
      const bar = bars[index];
      this.lastProcessedSourceTimestamp = bar.timestamp;
      const emissions = this.transformer.processBar(bar, {
        closeTimestamp: getBarCloseTimestamp(bar.timestamp, this.period),
      });
      this.applyEmissions(emissions);
    }

    this.pendingBar = pending;
    return this.getBars();
  }

  updateLive(raw: KLineData): KLineData[] {
    assertValidSourceBar(raw);

    if (!this.pendingBar) {
      if (
        this.lastProcessedSourceTimestamp === null ||
        raw.timestamp > this.lastProcessedSourceTimestamp
      ) {
        this.pendingBar = { ...raw };
      }
      return [];
    }

    if (raw.timestamp < this.pendingBar.timestamp) return [];
    if (raw.timestamp === this.pendingBar.timestamp) {
      this.pendingBar = { ...raw };
      return [];
    }

    const completed = this.pendingBar;
    const emissions = this.transformer.processBar(completed, {
      closeTimestamp: getBarCloseTimestamp(completed.timestamp, this.period),
    });
    this.lastProcessedSourceTimestamp = completed.timestamp;
    this.pendingBar = { ...raw };
    return this.applyEmissions(emissions);
  }

  getBars(): KLineData[] {
    return this.bars.map((bar) => ({ ...bar }));
  }

  private applyEmissions(emissions: KLineData[]): KLineData[] {
    const accepted: KLineData[] = [];
    for (const emission of emissions) {
      const last = this.bars[this.bars.length - 1];
      if (last && emission.timestamp === last.timestamp) {
        this.bars[this.bars.length - 1] = emission;
        accepted.push(emission);
      } else if (!last || emission.timestamp > last.timestamp) {
        this.bars.push(emission);
        accepted.push(emission);
      }
    }
    return accepted;
  }
}
