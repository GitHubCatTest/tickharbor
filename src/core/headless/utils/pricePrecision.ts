import type { KLineData } from "klinecharts";

/** klinecharts renders tick labels via `toFixed(precision)` — beyond 12 the
 * label width alone would eat the axis, and no real instrument ticks finer. */
const MAX_HEURISTIC_PRICE_PRECISION = 12;

/**
 * Precision values can arrive through JSON storage or a URL, so cap hostile
 * digit counts instead of letting a huge value trip `toFixed`/layout code.
 * Venue precision digit fields elsewhere in the app use the same bound.
 */
export const MAX_SYMBOL_PRICE_PRECISION = 32;

/** The klinecharts default when a symbol carries no pricePrecision. */
const DEFAULT_PRICE_PRECISION = 2;

/** A usable price precision is a bounded non-negative integer. */
export function validPricePrecision(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SYMBOL_PRICE_PRECISION
    ? value
    : undefined;
}

function stripMantissaTrailingZeros(text: string): string {
  const exponentIndex = text.indexOf("e");
  const mantissa = exponentIndex === -1 ? text : text.slice(0, exponentIndex);
  const exponent = exponentIndex === -1 ? "" : text.slice(exponentIndex);
  const stripped = mantissa
    .replace(/(\.\d*?[1-9])0+$/, "$1")
    .replace(/\.0+$/, "");
  return `${stripped}${exponent}`;
}

/**
 * Return the decimal string JavaScript most likely intended for a venue step.
 *
 * A step parsed directly from venue text (`"0.00001"`) already stringifies
 * cleanly. Steps copied through arithmetic can accumulate the familiar binary
 * tail (`0.1 + 0.2` -> `0.30000000000000004`); treating that tail as real
 * would invent seventeen decimal places for a one-decimal tick. Only the
 * classic long run of zeros/nines near the representation boundary is
 * canonicalized — unrelated many-digit steps keep their full precision.
 */
function canonicalStepString(step: number): string {
  const text = stripMantissaTrailingZeros(step.toString().toLowerCase());
  const mantissa = text.split("e", 1)[0];
  const fraction = mantissa.includes(".") ? mantissa.split(".", 2)[1] : "";
  const hasFloatNoise =
    /0{8,}\d{1,2}$/.test(fraction) || /9{8,}\d{0,2}$/.test(fraction);
  if (!hasFloatNoise) return text;
  return stripMantissaTrailingZeros(step.toPrecision(15).toLowerCase());
}

/**
 * Decimal places implied by a positive decimal step size such as 0.001,
 * 0.25, or 1e-8. Returns undefined for non-positive/non-finite input and
 * clamps implausibly deep values to the same bound as explicit precisions.
 */
export function decimalPlacesFromTickSize(tickSize: unknown): number | undefined {
  if (
    typeof tickSize !== "number" ||
    !Number.isFinite(tickSize) ||
    tickSize <= 0
  ) {
    return undefined;
  }

  const text = canonicalStepString(tickSize);
  const exponentIndex = text.indexOf("e");
  const mantissa = exponentIndex === -1 ? text : text.slice(0, exponentIndex);
  const exponent =
    exponentIndex === -1
      ? 0
      : Number.parseInt(text.slice(exponentIndex + 1), 10);
  if (!Number.isFinite(exponent)) return undefined;

  const dot = mantissa.indexOf(".");
  const mantissaDecimals = dot === -1 ? 0 : mantissa.length - dot - 1;
  return Math.min(
    MAX_SYMBOL_PRICE_PRECISION,
    Math.max(0, mantissaDecimals - exponent),
  );
}

export type VenuePricePrecisionSource =
  /** Derived from the venue's exact minimum price increment. */
  | "tickSize"
  /** Digit precision explicitly embedded in normalized venue metadata. */
  | "metadataPricePrecision"
  /** Digit precision on a symbol returned by a venue universe. */
  | "symbolPricePrecision";

export interface VenuePricePrecisionDecision {
  precision: number;
  source: VenuePricePrecisionSource;
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Read authoritative price precision hints from a symbol object without
 * trusting the procedural default klinecharts may merge into its internal
 * SymbolInfo. Nested venue `tickSize` wins because it is the exact increment;
 * metadata digit precision is next. Top-level `pricePrecision` is included
 * only when the caller knows the object came from a venue universe — for a
 * user/restored symbol it may just as easily be an explicit manual value or
 * klinecharts' procedural default.
 */
export function readVenuePricePrecision(
  symbol: unknown,
  options: { includeSymbolPricePrecision?: boolean } = {},
): VenuePricePrecisionDecision | null {
  const record = objectRecord(symbol);
  if (!record) return null;
  const metadata = objectRecord(record.metadata);

  if (metadata) {
    const tickPrecision = decimalPlacesFromTickSize(metadata.tickSize);
    if (tickPrecision !== undefined) {
      return { precision: tickPrecision, source: "tickSize" };
    }
    const metadataPrecision = validPricePrecision(metadata.pricePrecision);
    if (metadataPrecision !== undefined) {
      return { precision: metadataPrecision, source: "metadataPricePrecision" };
    }
  }

  if (options.includeSymbolPricePrecision === true) {
    const symbolPrecision = validPricePrecision(record.pricePrecision);
    if (symbolPrecision !== undefined) {
      return { precision: symbolPrecision, source: "symbolPricePrecision" };
    }
  }
  return null;
}

/** Prefer fresher universe data within one authority class, but never let a
 * lower-authority digit field outrank an exact tick size. */
export function preferVenuePricePrecision(
  embedded: VenuePricePrecisionDecision | null,
  resolved: VenuePricePrecisionDecision | null,
): VenuePricePrecisionDecision | null {
  if (!embedded) return resolved;
  if (!resolved) return embedded;
  const rank: Record<VenuePricePrecisionSource, number> = {
    tickSize: 3,
    metadataPricePrecision: 2,
    symbolPricePrecision: 1,
  };
  return rank[resolved.source] >= rank[embedded.source] ? resolved : embedded;
}

/**
 * Decimals of the order of magnitude of `v`: the minimal `d` such that
 * `10^-d <= v`. Rounding to ONE significant digit first makes the result
 * immune to float-subtraction noise — noise perturbs the mantissa, never the
 * exponent, and a rounding boundary crossing only ever yields a harmless ±1.
 */
function orderDecimals(v: number): number {
  const exp = Number(v.toExponential(0).split("e")[1]);
  return Math.max(0, -exp);
}

/**
 * Detects the price precision implied by the smallest movement in `data`.
 *
 * klinecharts clamps the candle-pane Y axis to `10^-pricePrecision` per tick
 * (default 0.01): for sub-cent instruments (PEPE @ 5e-6, ticks of 1e-8) the
 * axis force-expands to ±0.04 and every `toFixed(2)` label reads "0.00" —
 * the chart renders as a flat line. Detecting the precision from the loaded
 * bars and feeding it back into the symbol fixes both the scale and labels.
 *
 * Returns `null` when the data implies the default (or nothing detectable),
 * so normal symbols never trigger a symbol refresh. This is strictly the
 * last-resort fallback: venue tick/precision metadata and a valid explicit
 * `pricePrecision` are resolved before it by the data loader.
 */
export function detectPricePrecision(data: KLineData[]): number | null {
  let minDelta = Infinity;
  let minPrice = Infinity;
  let prevClose: number | undefined;

  const track = (delta: number) => {
    if (delta > 0 && delta < minDelta) minDelta = delta;
  };

  for (const { open, high, low, close } of data) {
    if (
      !Number.isFinite(open) || !Number.isFinite(high) ||
      !Number.isFinite(low) || !Number.isFinite(close)
    ) {
      continue;
    }
    for (const price of [open, high, low, close]) {
      if (price > 0 && price < minPrice) minPrice = price;
    }
    track(Math.abs(high - low));
    track(Math.abs(close - open));
    const bodyTop = Math.max(open, close);
    const bodyBottom = Math.min(open, close);
    track(high - bodyTop);
    track(bodyBottom - low);
    if (prevClose !== undefined) track(Math.abs(close - prevClose));
    prevClose = close;
  }

  const base =
    minDelta !== Infinity
      ? orderDecimals(minDelta)
      : minPrice !== Infinity
        ? orderDecimals(minPrice)
        : 0;
  return base > DEFAULT_PRICE_PRECISION
    ? Math.min(base, MAX_HEURISTIC_PRICE_PRECISION)
    : null;
}
