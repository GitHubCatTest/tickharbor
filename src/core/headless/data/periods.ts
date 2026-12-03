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
