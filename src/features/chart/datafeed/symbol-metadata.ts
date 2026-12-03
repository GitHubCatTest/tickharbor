import { decimalPlacesFromTickSize } from "@/core/headless/utils/pricePrecision";
import type { PartialSymbolInfo } from "./types";

/**
 * TradingView-style instrument metadata normalized from free public exchange
 * REST endpoints (no API keys). Every field is optional: venues expose
 * different subsets, and untrusted payloads are strictly validated field by
 * field — a malformed value drops only that field, never the whole symbol.
 *
 * Numbers are plain finite numbers (not strings) so consumers never re-parse
 * untrusted text. `tickSize`/`stepSize`/`minQuantity`/`minNotional` are in the
 * instrument's own quote/base units exactly as the venue documents them.
 */
export type InstrumentMarketType = "spot" | "perp";

export type InstrumentTradingStatus =
  | "trading"
  | "suspended"
  | "offline"
  | "delisted"
  | "preopen"
  | "unknown";

export interface VenueSymbolMetadata {
  /** Base asset code as the venue reports it (e.g. "BTC"). */
  baseAsset?: string;
  /** Quote asset code as the venue reports it (e.g. "USDT", "USD"). */
  quoteAsset?: string;
  /** Instrument kind. Only values the venue data proves are emitted. */
  marketType?: InstrumentMarketType;
  /** Minimum price increment in quote units. */
  tickSize?: number;
  /**
   * Venue-reported price digit count for venues that expose precision rather
   * than (or in addition to) an exact tick increment. `tickSize` remains the
   * stronger authority when both are present.
   */
  pricePrecision?: number;
  /** Minimum quantity increment in base units. */
  stepSize?: number;
  /** Minimum order quantity in base units, where the venue exposes it. */
  minQuantity?: number;
  /** Minimum order notional in quote units, where the venue exposes it. */
  minNotional?: number;
  /**
   * Venue-native symbol string used in REST/WS calls. Usually identical to
   * the display ticker; differs for mapped instruments (e.g. Hyperliquid
   * `@<pair-index>` spot coins, Kraken ws/alt names).
   */
  venueSymbol?: string;
  /** Normalized venue-reported trading status. */
  status?: InstrumentTradingStatus;
  /** Raw status string as the venue reported it (for display/debugging). */
  statusText?: string;
  /** Listing time in epoch milliseconds where the venue exposes it. */
  listedAt?: number;
}

/**
 * Parse a finite, strictly positive number from a numeric string or number.
 * Rejects empty/whitespace strings, scientific-notation garbage that does not
 * round-trip, NaN/Infinity, zero and negatives. Returns undefined on anything
 * untrusted — callers treat the field as unavailable instead of guessing.
 */
export function parsePositiveNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

/** Like {@link parsePositiveNumber} but accepts zero (for min-notional style fields). */
export function parseNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

/** Parse a non-negative integer (precision digits counts as exposed by Bitget/Kraken). */
export function parseNonNegativeInt(value: unknown): number | undefined {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value.trim())
        : undefined;
  if (
    parsed === undefined ||
    !Number.isFinite(parsed) ||
    !Number.isInteger(parsed) ||
    parsed < 0 ||
    parsed > 32
  ) {
    return undefined;
  }
  return parsed;
}

/** Parse a plausible epoch-milliseconds timestamp (year-2000 or later) from string/number. */
export function parseTimestampMs(value: unknown): number | undefined {
  const parsed = parsePositiveNumber(value);
  if (parsed === undefined || !Number.isInteger(parsed)) return undefined;
  // Reject anything before 2000-01-01 or implausibly far in the future so
  // epoch-seconds fields do not silently pass as milliseconds. Callers that
  // know a venue reports seconds must scale before calling.
  if (parsed < 946_684_800_000 || parsed > 4_102_444_800_000) return undefined;
  return parsed;
}

/** Validate an asset code: short alphanumeric/-/. string, trimmed, length-capped. */
export function parseAssetCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 32) return undefined;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)) return undefined;
  return trimmed;
}

/** Validate a venue symbol string: printable, length-capped, no control chars. */
export function parseVenueSymbol(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(trimmed)) return undefined;
  return trimmed;
}

const MARKET_TYPES: ReadonlySet<string> = new Set(["spot", "perp"]);

export function parseMarketType(value: unknown): InstrumentMarketType | undefined {
  return typeof value === "string" && MARKET_TYPES.has(value)
    ? (value as InstrumentMarketType)
    : undefined;
}

const TRADING_STATUSES: ReadonlySet<string> = new Set([
  "trading",
  "suspended",
  "offline",
  "delisted",
  "preopen",
  "unknown",
]);

/**
 * Normalize an untrusted object into {@link VenueSymbolMetadata}. Every field
 * is independently validated; invalid fields are dropped, never coerced.
 * Returns undefined when nothing valid was present at all.
 */
export function normalizeSymbolMetadata(value: unknown): VenueSymbolMetadata | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const out: VenueSymbolMetadata = {};
  let found = false;

  const baseAsset = parseAssetCode(raw.baseAsset);
  if (baseAsset) {
    out.baseAsset = baseAsset;
    found = true;
  }
  const quoteAsset = parseAssetCode(raw.quoteAsset);
  if (quoteAsset) {
    out.quoteAsset = quoteAsset;
    found = true;
  }
  const marketType = parseMarketType(raw.marketType);
  if (marketType) {
    out.marketType = marketType;
    found = true;
  }
  const tickSize = parsePositiveNumber(raw.tickSize);
  if (tickSize !== undefined) {
    out.tickSize = tickSize;
    found = true;
  }
  const pricePrecision = parseNonNegativeInt(raw.pricePrecision);
  if (pricePrecision !== undefined) {
    out.pricePrecision = pricePrecision;
    found = true;
  }
  const stepSize = parsePositiveNumber(raw.stepSize);
  if (stepSize !== undefined) {
    out.stepSize = stepSize;
    found = true;
  }
  const minQuantity = parsePositiveNumber(raw.minQuantity);
  if (minQuantity !== undefined) {
    out.minQuantity = minQuantity;
    found = true;
  }
  const minNotional = parseNonNegativeNumber(raw.minNotional);
  if (minNotional !== undefined && minNotional > 0) {
    out.minNotional = minNotional;
    found = true;
  }
  const venueSymbol = parseVenueSymbol(raw.venueSymbol);
  if (venueSymbol) {
    out.venueSymbol = venueSymbol;
    found = true;
  }
  if (typeof raw.status === "string" && TRADING_STATUSES.has(raw.status)) {
    out.status = raw.status as InstrumentTradingStatus;
    found = true;
  }
  if (typeof raw.statusText === "string" && raw.statusText.trim() && raw.statusText.length <= 64) {
    out.statusText = raw.statusText;
    found = true;
  }
  const listedAt = parseTimestampMs(raw.listedAt);
  if (listedAt !== undefined) {
    out.listedAt = listedAt;
    found = true;
  }
  return found ? out : undefined;
}

/**
 * Extract validated metadata from a symbol object that may have travelled
 * through JSON storage or a URL. Reads the nested `metadata` field produced
 * by the venue adapters; absent or malformed content yields an empty object
 * (never throws), so consumers can treat metadata as purely additive.
 */
export function getSymbolMetadata(symbol: unknown): VenueSymbolMetadata {
  if (!symbol || typeof symbol !== "object") return {};
  const nested = (symbol as Record<string, unknown>).metadata;
  return normalizeSymbolMetadata(nested) ?? {};
}

/** Whether the metadata carries anything beyond what `pricePrecision` already covers. */
export function hasInstrumentMetadata(meta: VenueSymbolMetadata): boolean {
  return Object.values(meta).some((value) => value !== undefined);
}

/** Merge two metadata snapshots, preferring defined fields of `primary`. */
export function mergeSymbolMetadata(
  primary: VenueSymbolMetadata,
  fallback: VenueSymbolMetadata,
): VenueSymbolMetadata {
  const out: VenueSymbolMetadata = { ...fallback };
  for (const [key, value] of Object.entries(primary)) {
    if (value !== undefined) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

/** Decimal places implied by a step size like 0.001 or 1e-8. */
export function decimalsFromStep(step: number | undefined): number | undefined {
  return decimalPlacesFromTickSize(step);
}

/** Round a quantity/price DOWN to a step multiple without floating-point drift. */
export function roundDownToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  const units = Math.floor((value / step) * (1 + 1e-12));
  const rounded = units * step;
  // Snap back to the step's own decimal precision so 0.1+0.2 style noise is hidden.
  const decimals = decimalsFromStep(step);
  return decimals === undefined ? rounded : Number(rounded.toFixed(decimals));
}

/** True when `value` sits on the step grid within float tolerance. */
export function isOnStep(value: number, step: number): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return true;
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-8;
}

export type OrderConstraintCode =
  | "below-min-quantity"
  | "off-quantity-step"
  | "below-min-notional"
  | "off-price-tick";

export interface OrderConstraintIssue {
  code: OrderConstraintCode;
  /** The venue-imposed boundary relevant to this issue. */
  limit: number;
}

/**
 * Advisory venue-constraint validation for order entry. Purely descriptive:
 * returns the list of violated constraints, never throws, and treats absent
 * metadata as "no constraint known" so unsourced symbols stay unconstrained.
 */
export function validateOrderConstraints(
  input: { quantity?: number; price?: number },
  meta: VenueSymbolMetadata,
): OrderConstraintIssue[] {
  const issues: OrderConstraintIssue[] = [];
  const { quantity, price } = input;

  if (
    quantity !== undefined &&
    Number.isFinite(quantity) &&
    quantity > 0
  ) {
    if (
      meta.minQuantity !== undefined &&
      quantity < meta.minQuantity * (1 - 1e-12)
    ) {
      issues.push({ code: "below-min-quantity", limit: meta.minQuantity });
    }
    if (meta.stepSize !== undefined && !isOnStep(quantity, meta.stepSize)) {
      issues.push({ code: "off-quantity-step", limit: meta.stepSize });
    }
    if (
      meta.minNotional !== undefined &&
      price !== undefined &&
      Number.isFinite(price) &&
      price > 0 &&
      quantity * price < meta.minNotional * (1 - 1e-12)
    ) {
      issues.push({ code: "below-min-notional", limit: meta.minNotional });
    }
  }

  if (
    price !== undefined &&
    Number.isFinite(price) &&
    price > 0 &&
    meta.tickSize !== undefined &&
    !isOnStep(price, meta.tickSize)
  ) {
    issues.push({ code: "off-price-tick", limit: meta.tickSize });
  }

  return issues;
}

/**
 * Format a step/quantity/price boundary value for display: full precision
 * implied by the number itself (no adaptive magnitude rounding), so a tick of
 * 0.00005 renders exactly instead of collapsing to 0.00.
 */
export function formatStepValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  // Plain notation for everyday magnitudes; scientific tail for tiny ticks.
  if (abs >= 1e-6 && abs < 1e15) {
    const decimals = Math.min(20, Math.max(0, decimalsFromStep(abs) ?? 0));
    const rendered = value.toFixed(Math.min(decimals, 12));
    return rendered.includes(".") ? rendered.replace(/0+$/, "").replace(/\.$/, "") : rendered;
  }
  return value.toExponential(2);
}

/**
 * Exact-ticker lookup across source universes. Sources are consulted in
 * priority order with the symbol's own `source` tag first; each universe is
 * the source's already-cached list, so after search has run once this is a
 * local scan. Errors from one source (aborts, offline fallbacks) never
 * prevent trying the next. Returns the first exact ticker match.
 */
export async function lookupSymbolInUniverses(
  sources: readonly {
    id: string;
    listFilteredSymbols(search: string, signal?: AbortSignal): Promise<PartialSymbolInfo[]>;
  }[],
  symbol: { ticker?: unknown; source?: unknown },
  signal?: AbortSignal,
): Promise<PartialSymbolInfo | undefined> {
  const ticker = typeof symbol.ticker === "string" ? symbol.ticker.trim() : "";
  if (!ticker) return undefined;

  const ordered = [...sources];
  const preferred = typeof symbol.source === "string" ? symbol.source : "";
  if (preferred) {
    ordered.sort((a, b) => {
      if (a.id === preferred) return -1;
      if (b.id === preferred) return 1;
      return 0;
    });
  }

  for (const source of ordered) {
    try {
      const universe = await source.listFilteredSymbols("", signal);
      const match = universe.find((entry) => entry.ticker === ticker);
      if (match) return match;
    } catch {
      // A failing/offline source must not mask a match in another venue.
    }
    if (signal?.aborted) return undefined;
  }
  return undefined;
}
