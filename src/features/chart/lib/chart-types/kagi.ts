import type { KLineData } from "@/core/klinechart";
import type { ChartTypeTransformer, KagiConfig, TransformContext } from "./types";
import {
  assertValidSourceBar,
  resolveCloseTimestamp,
  validateKagiConfig,
} from "./validation";
import { allocateNonTimeTimestamp, createNonTimeBar, reversalMet } from "./utils";

interface KagiSegment {
  direction: -1 | 1;
  startPrice: number;
  endPrice: number;
  timestamp: number;
  index: number;
  startSourceTimestamp: number;
  endSourceTimestamp: number;
}

export class KagiTransformer implements ChartTypeTransformer {
  private readonly reversalAmount: number;
  private baseClose: number | null = null;
  private baseTimestamp: number | null = null;
  private segment: KagiSegment | null = null;
  private lastTimestamp = Number.NEGATIVE_INFINITY;
  private sequence = 0;

  constructor(config: KagiConfig) {
    validateKagiConfig(config);
    this.reversalAmount = config.reversalAmount;
  }

  private toBar(
    segment: KagiSegment,
    bar: KLineData,
    closeTimestamp: number,
  ): KLineData {
    return createNonTimeBar({
      chartType: "kagi",
      timestamp: segment.timestamp,
      open: segment.startPrice,
      close: segment.endPrice,
      sequence: segment.index,
      sourceBar: bar,
      sourceCloseTimestamp: closeTimestamp,
      sourceRangeStartTimestamp: segment.startSourceTimestamp,
      extra: {
        _kagiDirection: segment.direction,
        _kagiSegmentIndex: segment.index,
        _reversalAmount: this.reversalAmount,
      },
    });
  }

  private createSegment(
    direction: -1 | 1,
    startPrice: number,
    endPrice: number,
    startSourceTimestamp: number,
    bar: KLineData,
    closeTimestamp: number,
  ): KLineData {
    const timestamp = allocateNonTimeTimestamp(closeTimestamp, 0, this.lastTimestamp);
    this.lastTimestamp = timestamp;
    this.sequence += 1;
    this.segment = {
      direction,
      startPrice,
      endPrice,
      timestamp,
      index: this.sequence,
      startSourceTimestamp,
      endSourceTimestamp: closeTimestamp,
    };
    return this.toBar(this.segment, bar, closeTimestamp);
  }

  processBar(bar: KLineData, context?: TransformContext): KLineData[] {
    assertValidSourceBar(bar);
    const closeTimestamp = resolveCloseTimestamp(bar, context);
    const close = bar.close;

    if (this.baseClose === null) {
      this.baseClose = close;
      this.baseTimestamp = bar.timestamp;
      return [];
    }

    if (!this.segment) {
      if (close === this.baseClose) return [];
      return [
        this.createSegment(
          close > this.baseClose ? 1 : -1,
          this.baseClose,
          close,
          this.baseTimestamp ?? bar.timestamp,
          bar,
          closeTimestamp,
        ),
      ];
    }

    const segment = this.segment;
    if (segment.direction === 1) {
      if (close > segment.endPrice) {
        segment.endPrice = close;
        segment.endSourceTimestamp = closeTimestamp;
        return [this.toBar(segment, bar, closeTimestamp)];
      }
      if (reversalMet(segment.endPrice - close, this.reversalAmount)) {
        return [
          this.createSegment(
            -1,
            segment.endPrice,
            close,
            segment.endSourceTimestamp,
            bar,
            closeTimestamp,
          ),
        ];
      }
      return [];
    }

    if (close < segment.endPrice) {
      segment.endPrice = close;
      segment.endSourceTimestamp = closeTimestamp;
      return [this.toBar(segment, bar, closeTimestamp)];
    }
    if (reversalMet(close - segment.endPrice, this.reversalAmount)) {
      return [
        this.createSegment(
          1,
          segment.endPrice,
          close,
          segment.endSourceTimestamp,
          bar,
          closeTimestamp,
        ),
      ];
    }
    return [];
  }
}
