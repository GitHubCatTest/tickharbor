function validPeriod(period: number): void {
  if (!Number.isInteger(period) || period <= 0) {
    throw new Error("Indicator period must be a positive integer.");
  }
}

/** Simple moving average aligned to input indexes; null until enough samples. */
export function sma(values: readonly number[], period: number): Array<number | null> {
  validPeriod(period);
  const output: Array<number | null> = Array(values.length).fill(null);
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!Number.isFinite(value)) return output;
    sum += value;
    if (index >= period) sum -= values[index - period];
    if (index >= period - 1) output[index] = sum / period;
  }
  return output;
}

/**
 * Exponential moving average aligned to input indexes. The first value is the
 * SMA seed at `period - 1`, matching the common charting-library convention.
 */
export function ema(values: readonly number[], period: number): Array<number | null> {
  validPeriod(period);
  const output: Array<number | null> = Array(values.length).fill(null);
  if (values.length < period) return output;

  let seed = 0;
  for (let index = 0; index < period; index += 1) {
    if (!Number.isFinite(values[index])) return output;
    seed += values[index];
  }

  const smoothing = 2 / (period + 1);
  let previous = seed / period;
  output[period - 1] = previous;
  for (let index = period; index < values.length; index += 1) {
    if (!Number.isFinite(values[index])) return output;
    previous = (values[index] - previous) * smoothing + previous;
    output[index] = previous;
  }
  return output;
}

/** Wilder-smoothed RSI aligned to input indexes; null until `period` samples. */
export function rsi(values: readonly number[], period = 14): Array<number | null> {
  validPeriod(period);
  const output: Array<number | null> = Array(values.length).fill(null);
  if (values.length <= period) return output;

  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) return output;
    if (change > 0) gains += change;
    else losses -= change;
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;
  output[period] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);

  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) return output;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    averageGain = (averageGain * (period - 1) + gain) / period;
    averageLoss = (averageLoss * (period - 1) + loss) / period;
    output[index] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  }
  return output;
}

export function crossover(
  fast: readonly (number | null)[],
  slow: readonly (number | null)[],
  index: number,
): "up" | "down" | null {
  if (index <= 0) return null;
  const fastPrevious = fast[index - 1];
  const slowPrevious = slow[index - 1];
  const fastCurrent = fast[index];
  const slowCurrent = slow[index];
  if (
    fastPrevious == null ||
    slowPrevious == null ||
    fastCurrent == null ||
    slowCurrent == null
  ) {
    return null;
  }
  if (fastPrevious <= slowPrevious && fastCurrent > slowCurrent) return "up";
  if (fastPrevious >= slowPrevious && fastCurrent < slowCurrent) return "down";
  return null;
}
