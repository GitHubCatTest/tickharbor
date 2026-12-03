import { deriveScreenerValues } from "./screener-derived";
import type {
  ScreenerHeatmapColorMetric,
  ScreenerHeatmapSettings,
  ScreenerHeatmapSizeMetric,
  ScreenerTicker,
} from "./types";

export const SCREENER_HEATMAP_SIZE_METRICS: readonly ScreenerHeatmapSizeMetric[] = [
  "volumeValue",
  "volume",
];

export const SCREENER_HEATMAP_COLOR_METRICS: readonly ScreenerHeatmapColorMetric[] = [
  "change",
  "rangePercent",
  "volatilityProxy",
  "volumeValue",
];

export function createDefaultScreenerHeatmapSettings(): ScreenerHeatmapSettings {
  return {
    sizeMetric: "volumeValue",
    colorMetric: "change",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeScreenerHeatmapSettings(input: unknown): ScreenerHeatmapSettings {
  const fallback = createDefaultScreenerHeatmapSettings();
  if (!isRecord(input)) return fallback;
  return {
    sizeMetric: SCREENER_HEATMAP_SIZE_METRICS.find(
      (metric) => metric === input.sizeMetric,
    ) ?? fallback.sizeMetric,
    colorMetric: SCREENER_HEATMAP_COLOR_METRICS.find(
      (metric) => metric === input.colorMetric,
    ) ?? fallback.colorMetric,
  };
}

function finitePositive(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function screenerHeatmapSizeValue(
  row: ScreenerTicker,
  metric: ScreenerHeatmapSizeMetric,
): number {
  if (metric === "volume") return finitePositive(row.volume) ?? 0;
  return (
    finitePositive(deriveScreenerValues(row).volumeValue) ??
    finitePositive(row.volume) ??
    0
  );
}

/**
 * Selects the largest rows for the heatmap without grouping or collapsing
 * same-named tickers. Ties use the source-aware row id so venue rows remain
 * deterministic and independent.
 */
export function selectScreenerHeatmapRows(
  rows: readonly ScreenerTicker[],
  count: number,
  metric: ScreenerHeatmapSizeMetric,
): ScreenerTicker[] {
  const limit = Math.max(0, Math.floor(count));
  if (limit === 0) return [];
  return [...rows]
    .sort((a, b) => {
      const result =
        screenerHeatmapSizeValue(b, metric) - screenerHeatmapSizeValue(a, metric);
      return result || a.id.localeCompare(b.id);
    })
    .slice(0, limit);
}

export function screenerHeatmapColorValue(
  row: ScreenerTicker,
  metric: ScreenerHeatmapColorMetric,
): number | null {
  switch (metric) {
    case "change":
      return Number.isFinite(row.changePercent) ? row.changePercent : null;
    case "rangePercent":
      return deriveScreenerValues(row).rangePercent;
    case "volatilityProxy":
      return deriveScreenerValues(row).volatilityProxy;
    case "volumeValue":
      return deriveScreenerValues(row).volumeValue;
  }
}

/**
 * Returns a theme-aware CSS color-mix. Performance uses a diverging bear/bull
 * scale; one-sided metrics use hue-coded sequential intensity scales. Values
 * are clamped so a single extreme print does not make every other tile flat.
 */
export function screenerHeatmapTileColor(
  input: number | null,
  metric: ScreenerHeatmapColorMetric,
): string {
  if (input == null || !Number.isFinite(input)) {
    return "color-mix(in oklch, var(--muted) 35%, var(--card))";
  }

  let intensity: number;
  let color: string;
  switch (metric) {
    case "change": {
      if (input === 0) {
        color = "var(--muted-foreground)";
        intensity = 0;
      } else {
        color = input > 0 ? "var(--bull)" : "var(--bear)";
        intensity = Math.min(Math.abs(input), 8) / 8;
      }
      break;
    }
    case "rangePercent": {
      color = "var(--warning)";
      intensity = Math.min(Math.max(input, 0), 15) / 15;
      break;
    }
    case "volatilityProxy": {
      color = "var(--info)";
      intensity = Math.min(Math.max(input, 0), 12) / 12;
      break;
    }
    case "volumeValue": {
      color = "var(--primary)";
      intensity =
        input <= 0 ? 0 : Math.min(Math.log10(input + 1) / 9, 1);
      break;
    }
  }

  const strength = 14 + intensity * 38;
  return `color-mix(in oklch, ${color} ${strength}%, var(--card))`;
}
