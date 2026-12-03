import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";
import { defaultSymbol, type PartialSymbolInfo } from "@/features/chart/datafeed";
import { ensureChartSymbolSource } from "@/features/chart/utils/chart-symbol-url";
import {
  loadPersistedIndicators,
  type PersistedChartIndicators,
} from "@/features/chart/utils/chart-indicator-persistence";
import {
  CHART_TYPE_CONFIGS_STORAGE_KEY,
  HEIKIN_ASHI_KEY,
} from "@/features/chart/hooks/use-chart-candle-types";
import {
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  isAdvancedChartTypeKey,
  normalizeAdvancedChartTypeConfigs,
} from "@/features/chart/lib/chart-types";
import { CANDLE_TYPES, isTimeSeriesChartTypeKey } from "@/core/headless/data/candle-types";
import { DEFAULT_PERIODS } from "@/core/headless/data/periods";
import {
  compareSeriesSnapshotMatches,
  createCompareSeriesSnapshot,
  normalizeCompareSeriesSnapshot,
} from "@/core/headless/utils/compareState";
import {
  collectLiveDrawings,
  writePendingSharedDrawings,
} from "./live-drawings";
import {
  DEFAULT_WORKSPACE_SYNC_SETTINGS,
  normalizeWorkspaceCellSnapshot,
  normalizeWorkspaceLayoutId,
  normalizeWorkspaceRatiosSnapshot,
  normalizeWorkspaceSyncSettings,
} from "@/features/workspace/workspace-layout";
import {
  DEFAULT_SHARE_CHART_SETTINGS,
  SHARE_STATE_VERSION,
  buildShareUrl,
  decodeShareStateFromUrl,
  normalizeShareChartSettings,
  validateShareState,
  type ShareChartSettings,
  type ShareState,
} from "./share-state";

const WORKSPACE_RATIOS_STORAGE_KEY = "workspace.grid-ratios";
const CHART_SETTINGS_STORAGE_KEY = "settings";

function normalizeChartType(value: unknown): string {
  return typeof value === "string" &&
    (CANDLE_TYPES.some((type) => type.key === value) ||
      isTimeSeriesChartTypeKey(value) ||
      value === HEIKIN_ASHI_KEY ||
      isAdvancedChartTypeKey(value))
    ? value
    : "candle_solid";
}

function normalizeIndicators(input: PersistedChartIndicators): PersistedChartIndicators {
  return {
    main: input.main.filter((entry) => typeof entry === "string" && entry.trim()).slice(0, 100),
    sub: input.sub.filter((entry) => typeof entry === "string" && entry.trim()).slice(0, 100),
    params: input.params,
    // Visibility overrides are already sanitized by loadPersistedIndicators;
    // pass them through so a share link carries the hidden-indicator state.
    ...(input.visibility ? { visibility: input.visibility } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Read provider chart settings with the same missing-key semantics as the
 * settings hook (defaults first, persisted values overlaid), then validate the
 * complete object. Unknown future keys are not carried into a v2 link.
 */
function collectChartSettings(): ShareChartSettings | null {
  const persisted = loadPersisted<unknown>(CHART_SETTINGS_STORAGE_KEY, null);
  const merged: Record<string, unknown> = { ...DEFAULT_SHARE_CHART_SETTINGS };
  if (isRecord(persisted)) {
    for (const key of Object.keys(DEFAULT_SHARE_CHART_SETTINGS)) {
      if (Object.prototype.hasOwnProperty.call(persisted, key)) merged[key] = persisted[key];
    }
  }
  return normalizeShareChartSettings(merged);
}

/**
 * Collect the durable browser-local state represented by a share link.
 *
 * Compare entries use the same durable, source-aware handoff the provider
 * restores on boot. Projected values, anchors and live drawings remain absent:
 * those are runtime artifacts rather than portable declarative state.
 */
export function collectShareState(): ShareState | null {
  const persistedSymbol = ensureChartSymbolSource(
    loadPersisted<PartialSymbolInfo>("symbol", defaultSymbol),
  );
  const source = String(persistedSymbol.source ?? "").trim().toLowerCase();
  const ticker = String(persistedSymbol.ticker ?? "").trim().toUpperCase();
  const persistedPeriod = loadPersisted("period", "15m");
  const period = typeof persistedPeriod === "string" ? persistedPeriod : "15m";
  const indicators = normalizeIndicators(loadPersistedIndicators());
  const settings = collectChartSettings();
  if (!settings) return null;
  const persistedCompare = normalizeCompareSeriesSnapshot(loadPersisted("compare", null));
  const terminalPeriod = DEFAULT_PERIODS.find((candidate) => candidate.label === period) ?? null;
  const compareSeries =
    persistedCompare &&
    compareSeriesSnapshotMatches(
      persistedCompare,
      { source, ticker },
      terminalPeriod,
    )
      ? persistedCompare.series
      : [];
  const drawings = collectLiveDrawings({ source, ticker, period: terminalPeriod });
  const candidate: ShareState = {
    version: SHARE_STATE_VERSION,
    chart: {
      symbol: { source, ticker },
      period,
      chartType: normalizeChartType(loadPersisted("candleType", "candle_solid")),
      chartTypeConfigs: normalizeAdvancedChartTypeConfigs(
        loadPersisted(CHART_TYPE_CONFIGS_STORAGE_KEY, DEFAULT_ADVANCED_CHART_TYPE_CONFIGS),
      ),
      indicators,
      settings,
      compareSeries,
      ...(drawings !== null ? { drawings } : {}),
    },
    workspace: {
      layout: normalizeWorkspaceLayoutId(loadPersisted("workspace.layout", "1x1")),
      cells: normalizeWorkspaceCellSnapshot(loadPersisted("workspace.cells", [])),
      sync: normalizeWorkspaceSyncSettings(
        loadPersisted("workspace.sync", DEFAULT_WORKSPACE_SYNC_SETTINGS),
      ),
      ratios: normalizeWorkspaceRatiosSnapshot(loadPersisted(WORKSPACE_RATIOS_STORAGE_KEY, {})),
    },
  };
  const validated = validateShareState(candidate);
  return validated.ok ? validated.state : null;
}

export function createCurrentShareUrl(currentUrl: string | URL): string | null {
  const state = collectShareState();
  if (!state) return null;
  try {
    return buildShareUrl(currentUrl, state);
  } catch {
    return null;
  }
}

/** Persist a fully validated shared state. No partial state is constructed before this point. */
export function applyShareState(state: ShareState): void {
  savePersisted("symbol", {
    source: state.chart.symbol.source,
    ticker: state.chart.symbol.ticker,
  });
  savePersisted("period", state.chart.period);
  savePersisted("candleType", state.chart.chartType);
  savePersisted(CHART_TYPE_CONFIGS_STORAGE_KEY, state.chart.chartTypeConfigs);
  savePersisted("indicators", state.chart.indicators);
  // Migrated v1 links deliberately have no settings slice. Leave the receiving
  // browser's settings untouched for those links instead of overwriting them
  // with defaults the sender never expressed.
  if (state.chart.settings) {
    savePersisted(CHART_SETTINGS_STORAGE_KEY, state.chart.settings);
  }
  // Compare entries are context-bound by construction: persist the same full
  // snapshot shape the provider owns so boot can validate symbol/period before
  // restoring them.
  if (state.chart.compareSeries !== undefined) {
    savePersisted(
      "compare",
      createCompareSeriesSnapshot(
        state.chart.symbol,
        DEFAULT_PERIODS.find((candidate) => candidate.label === state.chart.period) ?? null,
        state.chart.compareSeries,
      ),
    );
  }
  if (state.chart.drawings !== undefined) {
    writePendingSharedDrawings(
      {
        source: state.chart.symbol.source,
        ticker: state.chart.symbol.ticker,
        period: DEFAULT_PERIODS.find((candidate) => candidate.label === state.chart.period) ?? null,
      },
      state.chart.drawings,
    );
  }

  if (state.workspace) {
    savePersisted("workspace.layout", state.workspace.layout);
    savePersisted("workspace.cells", state.workspace.cells);
    savePersisted("workspace.sync", state.workspace.sync);
    savePersisted(WORKSPACE_RATIOS_STORAGE_KEY, state.workspace.ratios);
  }
}

/**
 * Consume `#s=` before React bootstraps. Returns validation errors for logging;
 * malformed payloads are removed from the address bar without any storage write.
 */
export function consumeShareStateFromLocation(): string[] {
  if (typeof window === "undefined") return [];
  const hash = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  if (!new URLSearchParams(hash).has("s")) return [];

  const result = decodeShareStateFromUrl(window.location.href);
  if (result.ok) applyShareState(result.state);

  const url = new URL(window.location.href);
  const params = new URLSearchParams(hash);
  params.delete("s");
  const nextHash = params.toString();
  url.hash = nextHash;
  window.history.replaceState(null, "", url);
  return result.ok ? [] : result.errors;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the DOM fallback
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}
