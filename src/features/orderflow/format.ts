import { formatCompact } from "@/lib/utils";

/** Dense size formatting: exact enough at small sizes, compact when large. */
export function formatOrderflowSize(value: number, precision: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1000) return formatCompact(value);
  return value.toLocaleString("en-US", { maximumFractionDigits: precision });
}

export function formatSignedCompact(value: number, precision = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  if (Math.abs(value) >= 1000) return `${sign}${formatCompact(value)}`;
  return `${sign}${value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: precision,
  })}`;
}

export function formatTapeTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
