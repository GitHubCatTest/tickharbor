import type { TerminalPeriod } from "../data/periods";
import {
  normalizePortableDrawingEntries,
  type PortableDrawingEntry,
} from "./drawingState";

export interface LiveDrawingRegistryContext {
  ticker?: unknown;
  source?: unknown;
  period?: Pick<TerminalPeriod, "label"> | null;
}

type Collector = () => PortableDrawingEntry[] | null;
const collectors = new Map<string, Collector>();

function normalizeTicker(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function normalizeSource(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function liveDrawingContextKey(context: LiveDrawingRegistryContext): string {
  const ticker = normalizeTicker(context.ticker);
  const period = typeof context.period?.label === "string" ? context.period.label : "";
  if (!ticker || !period) return "";
  return `${ticker}|${normalizeSource(context.source)}|${period}`;
}

/** Register the exact live drawing collector for one chart context. */
export function registerLiveDrawingCollector(
  context: LiveDrawingRegistryContext,
  collector: Collector,
): () => void {
  const key = liveDrawingContextKey(context);
  if (!key) return () => undefined;
  collectors.set(key, collector);
  return () => {
    if (collectors.get(key) === collector) collectors.delete(key);
  };
}

/** Collect exact live drawings for a context, or null when no live chart owns it. */
export function collectRegisteredLiveDrawings(
  context: LiveDrawingRegistryContext,
): PortableDrawingEntry[] | null {
  const collector = collectors.get(liveDrawingContextKey(context));
  if (!collector) return null;
  try {
    return normalizePortableDrawingEntries(collector() ?? []);
  } catch {
    return null;
  }
}
