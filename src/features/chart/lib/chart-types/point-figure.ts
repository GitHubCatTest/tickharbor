import type { KLineData } from "@/core/klinechart";
import type { ChartTypeTransformer, PointFigureConfig, TransformContext } from "./types";
import {
  assertValidSourceBar,
  resolveCloseTimestamp,
  validatePointFigureConfig,
} from "./validation";
import { allocateNonTimeTimestamp, createNonTimeBar, truncBoxUnits } from "./utils";

interface PointFigureColumn {
  direction: -1 | 1;
  startUnits: number;
  endUnits: number;
  timestamp: number;
  index: number;
  startSourceTimestamp: number;
  endSourceTimestamp: number;
}

export class PointFigureTransformer implements ChartTypeTransformer {
  private readonly boxSize: number;
  private readonly reversalAmount: number;
  private baseClose: number | null = null;
  private baseTimestamp: number | null = null;
  private column: PointFigureColumn | null = null;
  private lastTimestamp = Number.NEGATIVE_INFINITY;
  private sequence = 0;

  constructor(config: PointFigureConfig) {
    validatePointFigureConfig(config);
    this.boxSize = config.boxSize;
    this.reversalAmount = config.reversalAmount;
  }

  private price(units: number): number {
    return this.baseClose! + units * this.boxSize;
  }

  private toBar(
    column: PointFigureColumn,
    bar: KLineData,
    closeTimestamp: number,
  ): KLineData {
    const open = this.price(column.startUnits);
    const close = this.price(column.endUnits);
    return createNonTimeBar({
      chartType: "point_figure",
      timestamp: column.timestamp,
      open,
      close,
      sequence: column.index,
      sourceBar: bar,
      sourceCloseTimestamp: closeTimestamp,
      sourceRangeStartTimestamp: column.startSourceTimestamp,
      extra: {
        _pointFigureDirection: column.direction,
        _pointFigureColumnIndex: column.index,
        _pointFigureBoxes: Math.abs(column.endUnits - column.startUnits),
        _boxSize: this.boxSize,
        _reversalAmount: this.reversalAmount,
      },
    });
  }

  private createColumn(
    direction: -1 | 1,
    startUnits: number,
    endUnits: number,
    startSourceTimestamp: number,
    bar: KLineData,
    closeTimestamp: number,
  ): KLineData {
    const timestamp = allocateNonTimeTimestamp(closeTimestamp, 0, this.lastTimestamp);
    this.lastTimestamp = timestamp;
    this.sequence += 1;
    this.column = {
      direction,
      startUnits,
      endUnits,
      timestamp,
      index: this.sequence,
      startSourceTimestamp,
      endSourceTimestamp: closeTimestamp,
    };
    return this.toBar(this.column, bar, closeTimestamp);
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

    const units = truncBoxUnits(close - this.baseClose, this.boxSize);
    if (!this.column) {
      if (units === 0) return [];
      return [
        this.createColumn(
          units > 0 ? 1 : -1,
          0,
          units,
          this.baseTimestamp ?? bar.timestamp,
          bar,
          closeTimestamp,
        ),
      ];
    }

    const column = this.column;
    const columnEndPrice = this.price(column.endUnits);
    if (column.direction === 1) {
      const continuationUnits = truncBoxUnits(close - columnEndPrice, this.boxSize);
      if (continuationUnits > 0) {
        column.endUnits += continuationUnits;
        column.endSourceTimestamp = closeTimestamp;
        return [this.toBar(column, bar, closeTimestamp)];
      }
      const reversalUnits = truncBoxUnits(columnEndPrice - close, this.boxSize);
      if (reversalUnits >= this.reversalAmount) {
        return [
          this.createColumn(
            -1,
            column.endUnits,
            column.endUnits - reversalUnits,
            column.endSourceTimestamp,
            bar,
            closeTimestamp,
          ),
        ];
      }
      return [];
    }

    const continuationUnits = truncBoxUnits(columnEndPrice - close, this.boxSize);
    if (continuationUnits > 0) {
      column.endUnits -= continuationUnits;
      column.endSourceTimestamp = closeTimestamp;
      return [this.toBar(column, bar, closeTimestamp)];
    }
    const reversalUnits = truncBoxUnits(close - columnEndPrice, this.boxSize);
    if (reversalUnits >= this.reversalAmount) {
      return [
        this.createColumn(
          1,
          column.endUnits,
          column.endUnits + reversalUnits,
          column.endSourceTimestamp,
          bar,
          closeTimestamp,
        ),
      ];
    }
    return [];
  }
}
