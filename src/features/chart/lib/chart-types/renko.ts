import type { KLineData } from "@/core/klinechart";
import type { ChartTypeTransformer, RenkoConfig, TransformContext } from "./types";
import {
  ChartTypeValidationError,
  assertValidSourceBar,
  resolveCloseTimestamp,
  validateRenkoConfig,
} from "./validation";
import {
  MAX_RENKO_BRICKS_PER_SOURCE_BAR,
  allocateNonTimeTimestamp,
  createNonTimeBar,
  truncBoxUnits,
} from "./utils";

export class RenkoTransformer implements ChartTypeTransformer {
  private readonly boxSize: number;
  private readonly reversalAmount: number;
  private baseClose: number | null = null;
  private referenceUnits = 0;
  private direction: -1 | 0 | 1 = 0;
  private lastTimestamp = Number.NEGATIVE_INFINITY;
  private sequence = 0;
  private movementStartTimestamp: number | null = null;

  constructor(config: RenkoConfig) {
    validateRenkoConfig(config);
    this.boxSize = config.boxSize;
    this.reversalAmount = config.reversalAmount;
  }

  processBar(bar: KLineData, context?: TransformContext): KLineData[] {
    assertValidSourceBar(bar);
    const closeTimestamp = resolveCloseTimestamp(bar, context);
    const close = bar.close;

    if (this.baseClose === null) {
      this.baseClose = close;
      this.movementStartTimestamp = bar.timestamp;
      return [];
    }

    const referencePrice = this.baseClose + this.referenceUnits * this.boxSize;
    const unitDiff = truncBoxUnits(close - referencePrice, this.boxSize);
    const shouldEmit =
      this.direction === 1
        ? unitDiff >= 1 || unitDiff <= -this.reversalAmount
        : this.direction === -1
          ? unitDiff <= -1 || unitDiff >= this.reversalAmount
          : unitDiff !== 0;

    if (!shouldEmit || unitDiff === 0) return [];

    const count = Math.abs(unitDiff);
    if (count > MAX_RENKO_BRICKS_PER_SOURCE_BAR) {
      throw new ChartTypeValidationError(
        `renko boxSize would emit ${count} bricks from one source bar; increase the box size`,
      );
    }

    const direction = unitDiff > 0 ? 1 : -1;
    const emissions: KLineData[] = [];
    const rangeStart = this.movementStartTimestamp ?? bar.timestamp;

    for (let index = 0; index < count; index += 1) {
      const openUnits = this.referenceUnits;
      const closeUnits = openUnits + direction;
      this.referenceUnits = closeUnits;
      this.sequence += 1;
      const timestamp = allocateNonTimeTimestamp(closeTimestamp, index, this.lastTimestamp);
      this.lastTimestamp = timestamp;
      const open = this.baseClose + openUnits * this.boxSize;
      const closePrice = this.baseClose + closeUnits * this.boxSize;
      emissions.push(
        createNonTimeBar({
          chartType: "renko",
          timestamp,
          open,
          close: closePrice,
          sequence: this.sequence,
          sourceBar: bar,
          sourceCloseTimestamp: closeTimestamp,
          sourceRangeStartTimestamp: rangeStart,
          extra: {
            _renkoDirection: direction,
            _brickIndex: this.sequence,
            _boxSize: this.boxSize,
            _reversalAmount: this.reversalAmount,
          },
        }),
      );
    }

    this.direction = direction;
    this.movementStartTimestamp = closeTimestamp;
    return emissions;
  }
}
