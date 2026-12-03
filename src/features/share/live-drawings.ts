import type { TerminalPeriod } from "@/core/headless/data/periods";
import type { PortableDrawingEntry } from "@/core/headless/utils/drawingState";
import { normalizePortableDrawingEntries } from "@/core/headless/utils/drawingState";
import {
  collectRegisteredLiveDrawings,
  liveDrawingContextKey,
  type LiveDrawingRegistryContext,
} from "@/core/headless/utils/liveDrawingRegistry";
import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";

const PENDING_DRAWINGS_KEY = "share.drawings";
const PREFIX = "tickharbor:chart:";

export type LiveDrawingContext = LiveDrawingRegistryContext;

interface PendingDrawingHandoff {
  version: 1;
  ticker: string;
  source: string;
  period: string;
  drawings: PortableDrawingEntry[];
}

function normalizeTicker(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function normalizeSource(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function contextParts(context: {
  ticker?: unknown;
  source?: unknown;
  period?: Pick<TerminalPeriod, "label"> | null;
}): { ticker: string; source: string; period: string } | null {
  const ticker = normalizeTicker(context.ticker);
  const period = typeof context.period?.label === "string" ? context.period.label : "";
  if (!ticker || !period) return null;
  return { ticker, source: normalizeSource(context.source), period };
}

/** Collect exact live drawings for the active context, or null when no live chart owns it. */
export function collectLiveDrawings(context: LiveDrawingContext): PortableDrawingEntry[] | null {
  return collectRegisteredLiveDrawings(context);
}

function normalizePending(input: unknown): PendingDrawingHandoff | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  if (record.version !== 1) return null;
  const context = contextParts({
    ticker: record.ticker,
    source: record.source,
    period: { label: typeof record.period === "string" ? record.period : "" },
  });
  const drawings = normalizePortableDrawingEntries(record.drawings);
  if (!context || !drawings) return null;
  return { version: 1, ...context, drawings };
}

/** Persist a one-shot receiver-side handoff for a shared drawing snapshot. */
export function writePendingSharedDrawings(
  context: LiveDrawingContext,
  drawings: PortableDrawingEntry[],
): void {
  const parts = contextParts(context);
  if (!parts) return;
  savePersisted(PENDING_DRAWINGS_KEY, {
    version: 1,
    ...parts,
    drawings,
  } satisfies PendingDrawingHandoff);
}

/** Read the handoff only when it belongs to this chart context. */
export function peekPendingSharedDrawings(context: LiveDrawingContext): PortableDrawingEntry[] | null {
  const pending = normalizePending(loadPersisted(PENDING_DRAWINGS_KEY, null));
  if (!pending) return null;
  if (liveDrawingContextKey(context) !== `${pending.ticker}|${pending.source}|${pending.period}`) {
    return null;
  }
  return pending.drawings;
}

/** Consume a handoff after it has been successfully instantiated on the chart. */
export function clearPendingSharedDrawings(): void {
  try {
    localStorage.removeItem(PREFIX + PENDING_DRAWINGS_KEY);
  } catch {
    // storage failure is non-fatal
  }
}
