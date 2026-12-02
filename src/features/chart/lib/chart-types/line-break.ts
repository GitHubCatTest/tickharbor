import type { KLineData } from "@/core/klinechart";
import type { ChartTypeTransformer, LineBreakConfig, TransformContext } from "./types";
import {
  assertValidSourceBar,
  resolveCloseTimestamp,
  validateLineBreakConfig,
} from "./validation";
import { allocateNonTimeTimestamp, createNonTimeBar } from "./utils";

interface LineBreakLine {
  open: number;
  close: number;
}

export class LineBreakTransformer implements ChartTypeTransformer {
  private readonly reversalAmount: number;
  private seedClose: number | null = null;
  private lines: LineBreakLine[] = [];
  private lastTimestamp = Number.NEGATIVE_INFINITY;
  private sequence = 0;
  private pendingRangeStartTimestamp: number | null = null;

  constructor(config: LineBreakConfig) {
    validateLineBreakConfig(config);
    this.reversalAmount = config.reversalAmount;
  }

  private appendLine(
    open: number,
    close: number,
    bar: KLineData,
    closeTimestamp: number,
  ): KLineData {
    const timestamp = allocateNonTimeTimestamp(closeTimestamp, 0, this.lastTimestamp);
    this.lastTimestamp = timestamp;
    this.sequence += 1;
    const direction = close > open ? 1 : -1;
    this.lines.push({ open, close });
    if (this.lines.length > this.reversalAmount) {
      this.lines.shift();
    }
    const rangeStart = this.pendingRangeStartTimestamp ?? bar.timestamp;
    this.pendingRangeStartTimestamp = closeTimestamp;

    return createNonTimeBar({
      chartType: "line_break",
      timestamp,
      open,
      close,
      sequence: this.sequence,
      sourceBar: bar,
      sourceCloseTimestamp: closeTimestamp,
      sourceRangeStartTimestamp: rangeStart,
      extra: {
        _lineBreakDirection: direction,
        _lineIndex: this.sequence,
        _reversalAmount: this.reversalAmount,
      },
    });
  }

  processBar(bar: KLineData, context?: TransformContext): KLineData[] {
    assertValidSourceBar(bar);
    const closeTimestamp = resolveCloseTimestamp(bar, context);
    const close = bar.close;

    if (this.seedClose === null) {
      this.seedClose = close;
      this.pendingRangeStartTimestamp = bar.timestamp;
      return [];
    }

    const current = this.lines[this.lines.length - 1];
    if (!current) {
      if (close === this.seedClose) return [];
      return [this.appendLine(this.seedClose, close, bar, closeTimestamp)];
    }

    const direction = current.close > current.open ? 1 : -1;
    if ((direction === 1 && close > current.close) || (direction === -1 && close < current.close)) {
      return [this.appendLine(current.close, close, bar, closeTimestamp)];
    }

    const recent = this.lines.slice(-this.reversalAmount);
    const recentHigh = Math.max(...recent.map((line) => Math.max(line.open, line.close)));
    const recentLow = Math.min(...recent.map((line) => Math.min(line.open, line.close)));

    if (direction === 1 && close < recentLow) {
      return [this.appendLine(current.close, close, bar, closeTimestamp)];
    }
    if (direction === -1 && close > recentHigh) {
      return [this.appendLine(current.close, close, bar, closeTimestamp)];
    }
    return [];
  }
}
