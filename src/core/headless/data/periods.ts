import type { Period as KlinechartsPeriod } from "klinecharts";

export interface TerminalPeriod extends KlinechartsPeriod {
  label: string;
}

/**
 * Canonical terminal timeframes, ordered like a TradingView interval menu.
 *
 * Every entry is part of the terminal's public contract: persisted layouts,
 * shared workspaces and URLs reference these labels, and every data source
 * must reproduce each period exactly — either through a venue-native candle
 * interval or through deterministic client-side aggregation of a documented
 * native base interval (never by substituting a different timeframe).
 */
export const DEFAULT_PERIODS: TerminalPeriod[] = [
  { span: 1, type: "minute", label: "1m" },
  { span: 3, type: "minute", label: "3m" },
  { span: 5, type: "minute", label: "5m" },
  { span: 10, type: "minute", label: "10m" },
  { span: 15, type: "minute", label: "15m" },
  { span: 30, type: "minute", label: "30m" },
  { span: 45, type: "minute", label: "45m" },
  { span: 1, type: "hour", label: "1H" },
  { span: 2, type: "hour", label: "2H" },
  { span: 3, type: "hour", label: "3H" },
  { span: 4, type: "hour", label: "4H" },
  { span: 6, type: "hour", label: "6H" },
  { span: 8, type: "hour", label: "8H" },
  { span: 12, type: "hour", label: "12H" },
  { span: 1, type: "day", label: "D" },
  { span: 1, type: "week", label: "W" },
  { span: 1, type: "month", label: "M" },
  { span: 1, type: "year", label: "Y" },
];


/** Longest numeric span accepted through custom-interval UI/persistence. */
export const MAX_TERMINAL_PERIOD_SPAN = 9_999;

/** Canonical display label for a terminal period (`7m`, `2H`, `3D`, `2W`, `3M`, `2Y`). */
export function formatTerminalPeriodLabel(
  span: number,
  type: TerminalPeriod["type"],
): string {
  const suffix: Record<string, string> = {
    minute: "m",
    hour: "H",
    day: "D",
    week: "W",
    month: "M",
    year: "Y",
  };
  return `${span}${suffix[type] ?? "m"}`;
}

/** Validate numeric/unit shape shared by custom intervals and restored state. */
export function isValidTerminalPeriodShape(
  span: unknown,
  type: unknown,
): span is number {
  return (
    typeof span === "number" &&
    Number.isInteger(span) &&
    span >= 1 &&
    span <= MAX_TERMINAL_PERIOD_SPAN &&
    (type === "minute" ||
      type === "hour" ||
      type === "day" ||
      type === "week" ||
      type === "month" ||
      type === "year")
  );
}

/** Construct a canonical validated period, or null for invalid input. */
export function createTerminalPeriod(
  span: unknown,
  type: unknown,
): TerminalPeriod | null {
  if (!isValidTerminalPeriodShape(span, type)) return null;
  return {
    span: span as number,
    type: type as TerminalPeriod["type"],
    label: formatTerminalPeriodLabel(span as number, type as TerminalPeriod["type"]),
  };
}

/**
 * Parse canonical/legacy compact interval labels. Lowercase `m` is minutes;
 * uppercase `M` is months. Hour/day/week/year letters are accepted in either
 * case because they are unambiguous.
 */
export function parseTerminalPeriodLabel(label: unknown): TerminalPeriod | null {
  if (typeof label !== "string") return null;
  const match = /^(\d{1,4})(m|h|H|d|D|w|W|M|y|Y)$/.exec(label.trim());
  if (!match) return null;
  const span = Number(match[1]);
  const suffix = match[2];
  const type: TerminalPeriod["type"] =
    suffix === "m"
      ? "minute"
      : suffix === "M"
        ? "month"
        : suffix.toLowerCase() === "h"
          ? "hour"
          : suffix.toLowerCase() === "d"
            ? "day"
            : suffix.toLowerCase() === "w"
              ? "week"
              : "year";
  return createTerminalPeriod(span, type);
}

/** Normalize persisted/restored period-like input into canonical form. */
export function normalizeTerminalPeriod(value: unknown): TerminalPeriod | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const direct = createTerminalPeriod(record.span, record.type);
  if (direct) return direct;
  return parseTerminalPeriodLabel(record.label);
}
