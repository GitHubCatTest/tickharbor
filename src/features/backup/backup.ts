import type { Alert, AlertNotificationEntry } from "@/core/headless/provider/featureTypes";
import {
  MAX_ALERT_NOTIFICATION_HISTORY,
  isValidAlertNotificationEntry,
  validateAlertSpec,
} from "@/core/headless/provider/featureTypes";
import type { LayoutEntry } from "@/core/headless/provider/layouts";
import {
  parseLayoutImport,
  serializeLayoutEntry,
} from "@/core/headless/utils/layoutTransfer";
import {
  normalizeCompareSeriesSnapshot,
  type CompareSeriesSnapshot,
} from "@/core/headless/utils/compareState";
import {
  normalizePortableDrawingEntries,
  type PortableDrawingEntry,
} from "@/core/headless/utils/drawingState";
import { collectRegisteredLiveDrawings } from "@/core/headless/utils/liveDrawingRegistry";
import {
  inspectJsonTree,
  isCredentialKey,
  isPlainObject,
  validateDrawingPresetStyle,
} from "@/features/presets/validation";
import { makeUniquePresetName, validatePresetImportEntry } from "@/features/presets/import-export";
import type {
  ChartPreset,
  DrawingPreset,
  IndicatorPreset,
} from "@/features/presets/types";
import {
  createDefaultWatchlistsState,
  normalizeWatchlistsState,
  validateWatchlistImport,
  type WatchlistsState,
} from "@/features/watchlist/watchlist-utils";
import type { PersistedChartIndicators } from "@/features/chart/utils/chart-indicator-persistence";
import {
  ADVANCED_CHART_TYPE_KEYS,
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  isAdvancedChartTypeKey,
  normalizeAdvancedChartTypeConfigs,
  parseStrictAdvancedChartTypeConfigs,
  validateAdvancedChartTypeConfigs,
  type AdvancedChartTypeConfigs,
} from "@/features/chart/lib/chart-types";
import {
  CANDLE_TYPES,
  TIME_SERIES_CHART_TYPE_KEYS,
  COMPARE_RULES,
  PRICE_AXIS_TYPES,
  TOOLTIP_SHOW_RULES,
  YAXIS_POSITIONS,
} from "@/core/headless/data/candle-types";
import { DEFAULT_PERIODS } from "@/core/headless/data/periods";
import { INTERFACE_DENSITIES } from "@/features/chart/hooks/use-interface-density";
import {
  normalizeScriptEditorDraft,
  SCRIPT_EDITOR_STORAGE_KEY,
  type ScriptEditorDraft,
} from "@/features/scripts/script-persistence";
import {
  createEmptyLibraryState,
  normalizeScriptLibraryState,
  SCRIPT_LIBRARY_STORAGE_KEY,
  type ScriptLibraryState,
} from "@/features/scripts/script-library";
import {
  DRAWING_TOOL_DEFAULTS_STORAGE_KEY,
  isDrawingToolName,
} from "@/features/presets/drawing-tool-defaults";
import {
  CHART_ZOOM_ANCHORS,
  DEFAULT_KLINECHARTS_UI_SETTINGS,
  EXTENDED_SETTINGS_KEYS,
  extendedSettingsStorageKey,
  type ExtendedKlinechartsUISettings,
} from "@/core/headless/hooks/klinechartsUISettingsModel";
import {
  DEFAULT_SHARE_CHART_SETTINGS,
  SHARE_STATE_VERSION,
  validateShareState,
  type ShareWorkspaceState,
} from "@/features/share/share-state";
import {
  DEFAULT_WORKSPACE_SYNC_SETTINGS,
  normalizeWorkspaceRatiosSnapshot,
  normalizeWorkspaceSyncSettings,
} from "@/features/workspace/workspace-layout";

export const BACKUP_FORMAT = "tickharbor/backup";
export const BACKUP_VERSION = 5;
/**
 * Oldest backup version this build can migrate forward. Version 1 predates
 * the notifications section; versions 1-2 predate the compare section, and
 * versions 1-3 predate the additive interaction/script-library/tool-default
 * slices, and versions 1-4 predate live drawing state. Missing older slices
 * are migrated to empty/default state.
 */
export const MIN_SUPPORTED_BACKUP_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 2 * 1024 * 1024;
export const STORAGE_KEY_PREFIX = "tickharbor:chart:";
export const BACKUP_SECTION_KEYS = [
  "watchlists",
  "alerts",
  "notifications",
  "compare",
  "drawings",
  "layouts",
  "presets",
  "settings",
  "workspace",
  "scripts",
] as const;

export type BackupSectionKey = (typeof BACKUP_SECTION_KEYS)[number];
export type BackupSectionSelection = Partial<Record<BackupSectionKey, boolean>>;

export interface BackupStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BackupChartSettings {
  candleType: string;
  candleUpColor: string;
  candleDownColor: string;
  compareRule: string;
  showLastPrice: boolean;
  showLastPriceLine: boolean;
  showHighPrice: boolean;
  showLowPrice: boolean;
  showIndicatorLastValue: boolean;
  priceAxisType: string;
  yAxisPosition: string;
  yAxisInside: boolean;
  reverseCoordinate: boolean;
  showTimeAxis: boolean;
  showGrid: boolean;
  showCrosshair: boolean;
  showCandleTooltip: boolean;
  showIndicatorTooltip: boolean;
  tooltipShowRule: string;
}

export interface BackupUiSettings {
  theme?: string;
  density?: string;
  showDrawingPanel?: boolean;
  dockWidth?: number;
  tradeMode?: boolean;
  rrMode?: boolean;
  symbol?: { source: string; ticker: string };
  period?: string;
  candleType?: string;
  chartTypeConfigs?: AdvancedChartTypeConfigs;
  indicators?: PersistedChartIndicators;
}

export interface BackupSettingsSection {
  chart: BackupChartSettings;
  interaction: ExtendedKlinechartsUISettings;
  ui: BackupUiSettings;
}

export interface BackupLayoutsSection {
  entries: LayoutEntry[];
}

export interface BackupPresetsSection {
  version: 1;
  drawing: DrawingPreset[];
  indicator: IndicatorPreset[];
  activeDrawingPresetId: string | null;
  toolDefaults: Record<string, DrawingPreset["style"]>;
}

export interface BackupScriptsSection {
  draft: ScriptEditorDraft | null;
  library: ScriptLibraryState;
}

export interface BackupDrawingsSection {
  context: { source: string; ticker: string; period: string } | null;
  entries: PortableDrawingEntry[] | null;
}

export interface TerminalBackupSections {
  watchlists: WatchlistsState;
  alerts: Alert[];
  notifications: AlertNotificationEntry[];
  compare: Record<string, CompareSeriesSnapshot>;
  drawings: BackupDrawingsSection;
  layouts: BackupLayoutsSection;
  presets: BackupPresetsSection;
  settings: BackupSettingsSection;
  workspace: ShareWorkspaceState;
  scripts: BackupScriptsSection;
}

export interface TerminalBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  sections: TerminalBackupSections;
}

export type BackupValidationResult =
  | { ok: true; backup: TerminalBackup; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

export interface BackupApplyResult {
  ok: boolean;
  applied: BackupSectionKey[];
  errors: string[];
  warnings: string[];
}

const MAX_ALERTS = 200;
const MAX_LAYOUTS = 100;
const MAX_PRESETS = 200;
const MAX_INDICATORS = 100;
const VALID_CHART_TYPES = new Set([
  ...CANDLE_TYPES.map((type) => type.key),
  ...TIME_SERIES_CHART_TYPE_KEYS,
  "heikin_ashi",
  ...ADVANCED_CHART_TYPE_KEYS,
]);
const SOURCE_PATTERN = /^[a-z0-9_-]{1,32}$/;
const TICKER_PATTERN = /^[\p{L}\p{N}._:/-]{1,64}$/u;

function pass(backup: TerminalBackup, warnings: string[] = []): BackupValidationResult {
  return { ok: true, backup, warnings };
}

function fail(errors: string[], warnings: string[] = []): BackupValidationResult {
  return { ok: false, errors, warnings };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value);
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function allowedKeys(value: Record<string, unknown>, keys: readonly string[]): string[] {
  const allowed = new Set(keys);
  return Object.keys(value)
    .filter((key) => !allowed.has(key))
    .map((key) => `unknown-key:${key}`);
}

function validIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validSymbol(value: unknown): value is { source: string; ticker: string } {
  if (!isRecord(value)) return false;
  return (
    typeof value.source === "string" &&
    SOURCE_PATTERN.test(value.source) &&
    typeof value.ticker === "string" &&
    TICKER_PATTERN.test(value.ticker)
  );
}

function validateId(value: unknown, max = 128): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateOptionalNumber(value: unknown, min = 0): boolean {
  return value === undefined || (finiteNumber(value) && value >= min);
}

function validateAlertArray(input: unknown, warnings: string[]): { alerts: Alert[] } | { errors: string[] } {
  if (!Array.isArray(input) || input.length > MAX_ALERTS) {
    return { errors: ["alerts:invalid-or-too-many"] };
  }
  const errors: string[] = [];
  const alerts: Alert[] = [];
  const ids = new Set<string>();
  for (const [index, candidate] of input.entries()) {
    const path = `alerts[${index}]`;
    if (!isRecord(candidate)) {
      errors.push(`${path}:not-object`);
      continue;
    }
    const unknown = allowedKeys(candidate, [
      "id",
      "price",
      "condition",
      "message",
      "triggered",
      "target",
      // Strictly additive alert-series comparison field introduced with
      // browser-local indicator-crossing alerts; validation is delegated to
      // validateAlertSpec below just like target/channel.
      "comparison",
      "channel",
      "createdAt",
      "enabled",
      "frequency",
      "evaluation",
      "expiresAt",
      "triggerCount",
      "lastTriggeredAt",
      "lastTriggerValue",
      "lastTriggerBarTimestamp",
      "lastTriggerDirection",
      "triggerHistory",
      "extendData",
    ]);
    if (unknown.length > 0) {
      errors.push(...unknown.map((error) => `${path}:${error}`));
      continue;
    }
    if (!validateId(candidate.id)) {
      errors.push(`${path}:invalid-id`);
      continue;
    }
    const specErrors = validateAlertSpec(candidate);
    if (specErrors.length > 0) {
      errors.push(`${path}:${specErrors.join(",")}`);
      continue;
    }
    if (typeof candidate.triggered !== "boolean") {
      errors.push(`${path}:invalid-triggered`);
      continue;
    }
    if (candidate.enabled !== undefined && typeof candidate.enabled !== "boolean") {
      errors.push(`${path}:invalid-enabled`);
      continue;
    }
    if (candidate.message !== undefined && (typeof candidate.message !== "string" || candidate.message.length > 500)) {
      errors.push(`${path}:invalid-message`);
      continue;
    }
    if (
      !validateOptionalNumber(candidate.createdAt) ||
      !validateOptionalNumber(candidate.triggerCount) ||
      !validateOptionalNumber(candidate.lastTriggeredAt) ||
      (candidate.lastTriggerValue !== undefined && !finiteNumber(candidate.lastTriggerValue)) ||
      !validateOptionalNumber(candidate.lastTriggerBarTimestamp)
    ) {
      errors.push(`${path}:invalid-trigger-metadata`);
      continue;
    }
    if (
      candidate.lastTriggerDirection !== undefined &&
      candidate.lastTriggerDirection !== "up" &&
      candidate.lastTriggerDirection !== "down"
    ) {
      errors.push(`${path}:invalid-trigger-direction`);
      continue;
    }
    if (candidate.triggerHistory !== undefined) {
      if (!Array.isArray(candidate.triggerHistory) || candidate.triggerHistory.length > 20) {
        errors.push(`${path}:invalid-trigger-history`);
        continue;
      }
      const validHistory = candidate.triggerHistory.every((trigger) => {
        if (!isRecord(trigger)) return false;
        if (allowedKeys(trigger, ["timestamp", "value", "barTimestamp", "direction", "message"]).length > 0) return false;
        return (
          finiteNumber(trigger.timestamp) &&
          trigger.timestamp >= 0 &&
          finiteNumber(trigger.value) &&
          validateOptionalNumber(trigger.barTimestamp) &&
          (trigger.direction === undefined || trigger.direction === "up" || trigger.direction === "down") &&
          (trigger.message === undefined || (typeof trigger.message === "string" && trigger.message.length <= 500))
        );
      });
      if (!validHistory) {
        errors.push(`${path}:invalid-trigger-history`);
        continue;
      }
    }
    if (candidate.extendData !== undefined) {
      const treeErrors = inspectJsonTree(candidate.extendData, {
        maxDepth: 8,
        maxObjectKeys: 80,
        maxArrayLength: 200,
        maxStringLength: 2_000,
        maxNodes: 2_000,
      });
      if (!isRecord(candidate.extendData) || treeErrors.length > 0) {
        errors.push(`${path}:invalid-extend-data`);
        continue;
      }
    }
    if (ids.has(candidate.id)) {
      warnings.push(`${path}:duplicate-id-skipped`);
      continue;
    }
    ids.add(candidate.id);
    alerts.push(JSON.parse(JSON.stringify(candidate)) as Alert);
  }
  return errors.length > 0 ? { errors } : { alerts };
}

function validateNotificationArray(
  input: unknown,
  warnings: string[],
): { notifications: AlertNotificationEntry[] } | { errors: string[] } {
  if (!Array.isArray(input) || input.length > MAX_ALERT_NOTIFICATION_HISTORY) {
    return { errors: ["notifications:invalid-or-too-many"] };
  }
  const errors: string[] = [];
  const notifications: AlertNotificationEntry[] = [];
  const ids = new Set<string>();
  for (const [index, candidate] of input.entries()) {
    const path = `notifications[${index}]`;
    if (!isValidAlertNotificationEntry(candidate)) {
      errors.push(`${path}:invalid-entry`);
      continue;
    }
    if (ids.has(candidate.id)) {
      warnings.push(`${path}:duplicate-id-skipped`);
      continue;
    }
    ids.add(candidate.id);
    notifications.push(JSON.parse(JSON.stringify(candidate)) as AlertNotificationEntry);
  }
  if (errors.length > 0) return { errors };
  // Mirror the provider's own normalization: newest first, capped history.
  notifications.sort((a, b) => b.timestamp - a.timestamp);
  return { notifications: notifications.slice(0, MAX_ALERT_NOTIFICATION_HISTORY) };
}

function validateCompareSection(
  input: unknown,
): { section: Record<string, CompareSeriesSnapshot> } | { errors: string[] } {
  if (!isRecord(input) || Object.keys(input).length > 100) {
    return { errors: ["compare:invalid-or-too-many"] };
  }
  const section: Record<string, CompareSeriesSnapshot> = {};
  for (const key of Object.keys(input).sort()) {
    // Keys are provider storage suffixes (currently the canonical "compare").
    // Keep them bounded and reject credential-shaped/internal arbitrary keys.
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key) || isCredentialKey(key)) {
      return { errors: [`compare:${key}:invalid-key`] };
    }
    const snapshot = normalizeCompareSeriesSnapshot(input[key]);
    if (!snapshot) return { errors: [`compare:${key}:invalid-snapshot`] };
    Object.defineProperty(section, key, {
      value: snapshot,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return { section };
}

function validateDrawingsSection(
  input: unknown,
): { section: BackupDrawingsSection } | { errors: string[] } {
  if (!isRecord(input)) return { errors: ["drawings:not-object"] };
  const unknown = allowedKeys(input, ["context", "entries"]);
  if (unknown.length > 0) return { errors: unknown.map((error) => `drawings:${error}`) };
  let context: BackupDrawingsSection["context"] = null;
  if (input.context !== null) {
    if (!isRecord(input.context)) return { errors: ["drawings:context-invalid"] };
    const unknownContext = allowedKeys(input.context, ["source", "ticker", "period"]);
    if (unknownContext.length > 0) return { errors: ["drawings:context-invalid"] };
    const { source, ticker, period } = input.context;
    if (
      typeof source !== "string" || source.length > 40 ||
      typeof ticker !== "string" || ticker.length > 80 ||
      typeof period !== "string" || period.length > 20
    ) {
      return { errors: ["drawings:context-invalid"] };
    }
    context = { source, ticker, period };
  }
  if (input.entries === null) {
    return { section: { context, entries: null } };
  }
  const entries = normalizePortableDrawingEntries(input.entries);
  if (!entries || !context) return { errors: ["drawings:entries-invalid"] };
  return { section: { context, entries } };
}

function validateLayoutEntries(input: unknown, warnings: string[]): { entries: LayoutEntry[] } | { errors: string[] } {
  if (!isRecord(input) || !Array.isArray(input.entries) || input.entries.length > MAX_LAYOUTS) {
    return { errors: ["layouts:invalid-or-too-many"] };
  }
  const errors: string[] = [];
  const entries: LayoutEntry[] = [];
  const ids = new Set<string>();
  for (const [index, candidate] of input.entries.entries()) {
    const path = `layouts.entries[${index}]`;
    if (!isRecord(candidate)) {
      errors.push(`${path}:not-object`);
      continue;
    }
    const unknown = allowedKeys(candidate, ["id", "name", "symbol", "period", "timestamp", "lastModified", "state"]);
    if (unknown.length > 0) {
      errors.push(...unknown.map((error) => `${path}:${error}`));
      continue;
    }
    if (
      !validateId(candidate.id) ||
      typeof candidate.name !== "string" ||
      candidate.name.trim().length === 0 ||
      candidate.name.length > 120 ||
      typeof candidate.symbol !== "string" ||
      candidate.symbol.length > 64 ||
      typeof candidate.period !== "string" ||
      candidate.period.length > 32 ||
      !finiteNumber(candidate.timestamp) ||
      candidate.timestamp < 0 ||
      !finiteNumber(candidate.lastModified) ||
      candidate.lastModified < 0
    ) {
      errors.push(`${path}:invalid-metadata`);
      continue;
    }
    const serialized = serializeLayoutEntry({ name: candidate.name, state: candidate.state as LayoutEntry["state"] });
    if (!serialized.ok) {
      errors.push(...serialized.errors.map((error) => `${path}:${error}`));
      continue;
    }
    const reparsed = parseLayoutImport(serialized.json);
    if (!reparsed.ok) {
      errors.push(...reparsed.errors.map((error) => `${path}:${error}`));
      continue;
    }
    if (ids.has(candidate.id)) {
      warnings.push(`${path}:duplicate-id-skipped`);
      continue;
    }
    ids.add(candidate.id);
    entries.push({
      id: candidate.id,
      name: candidate.name.trim(),
      symbol: candidate.symbol,
      period: candidate.period,
      timestamp: candidate.timestamp,
      lastModified: candidate.lastModified,
      state: reparsed.layout.state,
    });
    warnings.push(...serialized.warnings.map((warning) => `${path}:${warning}`));
  }
  return errors.length > 0 ? { errors } : { entries };
}

function validatePresetCollection(input: unknown, warnings: string[]): { section: BackupPresetsSection } | { errors: string[] } {
  if (!isRecord(input) || !Array.isArray(input.drawing) || !Array.isArray(input.indicator)) {
    return { errors: ["presets:invalid"] };
  }
  if (input.drawing.length + input.indicator.length > MAX_PRESETS) return { errors: ["presets:too-many"] };
  if (input.version !== 1) return { errors: ["presets:unsupported-version"] };
  const errors: string[] = [];
  const ids = new Set<string>();
  const scopedNames = new Map<string, Set<string>>();
  const drawing: DrawingPreset[] = [];
  const indicator: IndicatorPreset[] = [];

  for (const [collectionName, collection] of [["drawing", input.drawing], ["indicator", input.indicator]] as const) {
    for (const [index, candidate] of collection.entries()) {
      const path = `presets.${collectionName}[${index}]`;
      if (!isRecord(candidate)) {
        errors.push(`${path}:not-object`);
        continue;
      }
      const validated = validatePresetImportEntry(candidate);
      if (!validated.ok) {
        errors.push(...validated.errors.map((error) => `${path}:${error}`));
        continue;
      }
      if (!validateId(candidate.id)) {
        errors.push(`${path}:invalid-id`);
        continue;
      }
      if (ids.has(candidate.id)) {
        warnings.push(`${path}:duplicate-id-skipped`);
        continue;
      }
      ids.add(candidate.id);
      const scope = validated.value.kind === "drawing" ? "drawing" : `indicator:${validated.value.indicator}`;
      if (!scopedNames.has(scope)) scopedNames.set(scope, new Set());
      const names = scopedNames.get(scope)!;
      const uniqueName = makeUniquePresetName(validated.value.name, names);
      if (uniqueName !== validated.value.name) warnings.push(`${path}:duplicate-name-renamed`);
      names.add(uniqueName.trim().toLocaleLowerCase());
      const base = {
        id: candidate.id,
        name: uniqueName,
        createdAt: String(candidate.createdAt),
        updatedAt: String(candidate.updatedAt),
      };
      if (validated.value.kind === "drawing" && collectionName === "drawing") {
        drawing.push({ ...base, kind: "drawing", style: validated.value.style });
      } else if (validated.value.kind === "indicator" && collectionName === "indicator") {
        indicator.push({
          ...base,
          kind: "indicator",
          indicator: validated.value.indicator,
          calcParams: [...validated.value.calcParams],
          ...(validated.value.styles ? { styles: validated.value.styles } : {}),
        });
      } else {
        errors.push(`${path}:kind-collection-mismatch`);
      }
      warnings.push(...validated.warnings.map((warning) => `${path}:${warning}`));
    }
  }
  const toolDefaults: Record<string, DrawingPreset["style"]> = {};
  if (input.toolDefaults !== undefined) {
    if (!isRecord(input.toolDefaults)) {
      errors.push("presets.toolDefaults:not-object");
    } else {
      for (const [tool, styleInput] of Object.entries(input.toolDefaults)) {
        if (!isDrawingToolName(tool)) {
          errors.push(`presets.toolDefaults:${tool}:unknown-tool`);
          continue;
        }
        const validated = validateDrawingPresetStyle(styleInput);
        if (!validated.ok) {
          errors.push(`presets.toolDefaults:${tool}:invalid-style`);
          continue;
        }
        toolDefaults[tool] = validated.value;
      }
    }
  }
  if (errors.length > 0) return { errors };
  const active = input.activeDrawingPresetId;
  return {
    section: {
      version: 1,
      drawing,
      indicator,
      activeDrawingPresetId:
        typeof active === "string" && drawing.some((preset) => preset.id === active) ? active : null,
      toolDefaults,
    },
  };
}

function inSet(value: unknown, values: readonly string[]): boolean {
  return typeof value === "string" && values.includes(value);
}

function validateChartSettings(input: unknown): { settings: BackupChartSettings } | { errors: string[] } {
  if (!isRecord(input)) return { errors: ["settings.chart:not-object"] };
  const unknown = allowedKeys(input, [
    "candleType",
    "candleUpColor",
    "candleDownColor",
    "compareRule",
    "showLastPrice",
    "showLastPriceLine",
    "showHighPrice",
    "showLowPrice",
    "showIndicatorLastValue",
    "priceAxisType",
    "yAxisPosition",
    "yAxisInside",
    "reverseCoordinate",
    "showTimeAxis",
    "showGrid",
    "showCrosshair",
    "showCandleTooltip",
    "showIndicatorTooltip",
    "tooltipShowRule",
  ]);
  if (unknown.length > 0) return { errors: unknown.map((error) => `settings.chart:${error}`) };
  const booleans = [
    "showLastPrice",
    "showLastPriceLine",
    "showHighPrice",
    "showLowPrice",
    "showIndicatorLastValue",
    "yAxisInside",
    "reverseCoordinate",
    "showTimeAxis",
    "showGrid",
    "showCrosshair",
    "showCandleTooltip",
    "showIndicatorTooltip",
  ] as const;
  const errors: string[] = [];
  if (!inSet(input.candleType, CANDLE_TYPES.map((type) => type.key))) errors.push("settings.chart:candleType");
  if (typeof input.candleUpColor !== "string" || input.candleUpColor.length > 64) errors.push("settings.chart:candleUpColor");
  if (typeof input.candleDownColor !== "string" || input.candleDownColor.length > 64) errors.push("settings.chart:candleDownColor");
  if (!inSet(input.compareRule, COMPARE_RULES)) errors.push("settings.chart:compareRule");
  if (!inSet(input.priceAxisType, PRICE_AXIS_TYPES)) errors.push("settings.chart:priceAxisType");
  if (!inSet(input.yAxisPosition, YAXIS_POSITIONS)) errors.push("settings.chart:yAxisPosition");
  if (!inSet(input.tooltipShowRule, TOOLTIP_SHOW_RULES)) errors.push("settings.chart:tooltipShowRule");
  for (const key of booleans) {
    if (typeof input[key] !== "boolean") errors.push(`settings.chart:${key}`);
  }
  if (errors.length > 0) return { errors };
  return { settings: JSON.parse(JSON.stringify(input)) as BackupChartSettings };
}

const BACKUP_INDICATOR_ID_PATTERN = /^(main|sub)_.{1,80}$/;

function validateIndicators(input: unknown): PersistedChartIndicators | null {
  if (!isRecord(input) || !Array.isArray(input.main) || !Array.isArray(input.sub) || !isRecord(input.params)) return null;
  if (input.main.length > MAX_INDICATORS || input.sub.length > MAX_INDICATORS) return null;
  if (![...input.main, ...input.sub].every((entry) => typeof entry === "string" && entry.trim().length > 0 && entry.length <= 80)) return null;
  const params: Record<string, number[]> = {};
  for (const [name, values] of Object.entries(input.params)) {
    if (
      name === "__proto__" ||
      name === "prototype" ||
      name === "constructor" ||
      !Array.isArray(values) ||
      values.length > 50 ||
      values.some((value) => !finiteNumber(value))
    ) {
      return null;
    }
    Object.defineProperty(params, name, {
      value: [...values],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  // Optional sparse hidden-indicator map (`main_<name>`/`sub_<name>` → false).
  // Absent in pre-v2 backups and whenever every indicator is visible.
  let visibility: Record<string, boolean> | undefined;
  if (input.visibility !== undefined) {
    if (!isRecord(input.visibility)) return null;
    const entries = Object.entries(input.visibility);
    if (entries.length > MAX_INDICATORS * 2) return null;
    const normalized: Record<string, boolean> = {};
    for (const [id, visible] of entries) {
      if (!BACKUP_INDICATOR_ID_PATTERN.test(id) || typeof visible !== "boolean") return null;
      if (visible === false) {
        Object.defineProperty(normalized, id, {
          value: false,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
    if (Object.keys(normalized).length > 0) visibility = normalized;
  }
  return {
    main: [...input.main],
    sub: [...input.sub],
    params,
    ...(visibility ? { visibility } : {}),
  };
}

function validateUiSettings(input: unknown): { settings: BackupUiSettings } | { errors: string[] } {
  if (!isRecord(input)) return { errors: ["settings.ui:not-object"] };
  const unknown = allowedKeys(input, [
    "theme",
    "density",
    "showDrawingPanel",
    "dockWidth",
    "tradeMode",
    "rrMode",
    "symbol",
    "period",
    "candleType",
    "chartTypeConfigs",
    "indicators",
  ]);
  if (unknown.length > 0) return { errors: unknown.map((error) => `settings.ui:${error}`) };
  const errors: string[] = [];
  if (input.theme !== undefined && (typeof input.theme !== "string" || input.theme.length > 32)) errors.push("settings.ui:theme");
  if (input.density !== undefined && !inSet(input.density, INTERFACE_DENSITIES)) errors.push("settings.ui:density");
  for (const key of ["showDrawingPanel", "tradeMode", "rrMode"] as const) {
    if (input[key] !== undefined && typeof input[key] !== "boolean") errors.push(`settings.ui:${key}`);
  }
  if (input.dockWidth !== undefined && (!finiteNumber(input.dockWidth) || input.dockWidth < 180 || input.dockWidth > 800)) errors.push("settings.ui:dockWidth");
  if (input.symbol !== undefined && !validSymbol(input.symbol)) errors.push("settings.ui:symbol");
  if (input.period !== undefined && !DEFAULT_PERIODS.some((period) => period.label === input.period)) errors.push("settings.ui:period");
  if (
    input.candleType !== undefined &&
    !VALID_CHART_TYPES.has(input.candleType as string) &&
    !(typeof input.candleType === "string" && isAdvancedChartTypeKey(input.candleType))
  ) {
    errors.push("settings.ui:candleType");
  }
  let chartTypeConfigs: AdvancedChartTypeConfigs | undefined;
  if (input.chartTypeConfigs !== undefined) {
    chartTypeConfigs = parseStrictAdvancedChartTypeConfigs(input.chartTypeConfigs) ?? undefined;
    if (!chartTypeConfigs) errors.push("settings.ui:chartTypeConfigs");
  }
  let indicators: PersistedChartIndicators | undefined;
  if (input.indicators !== undefined) {
    const validated = validateIndicators(input.indicators);
    if (!validated) errors.push("settings.ui:indicators");
    else indicators = validated;
  }
  if (errors.length > 0) return { errors };
  return {
    settings: {
      ...(input.theme !== undefined ? { theme: input.theme as string } : {}),
      ...(input.density !== undefined ? { density: input.density as string } : {}),
      ...(input.showDrawingPanel !== undefined ? { showDrawingPanel: input.showDrawingPanel as boolean } : {}),
      ...(input.dockWidth !== undefined ? { dockWidth: input.dockWidth as number } : {}),
      ...(input.tradeMode !== undefined ? { tradeMode: input.tradeMode as boolean } : {}),
      ...(input.rrMode !== undefined ? { rrMode: input.rrMode as boolean } : {}),
      ...(input.symbol !== undefined ? { symbol: input.symbol as { source: string; ticker: string } } : {}),
      ...(input.period !== undefined ? { period: input.period as string } : {}),
      ...(input.candleType !== undefined ? { candleType: input.candleType as string } : {}),
      ...(chartTypeConfigs ? { chartTypeConfigs } : {}),
      ...(indicators ? { indicators } : {}),
    },
  };
}

function defaultInteractionSettings(): ExtendedKlinechartsUISettings {
  const output = {} as Record<(typeof EXTENDED_SETTINGS_KEYS)[number], unknown>;
  for (const key of EXTENDED_SETTINGS_KEYS) output[key] = DEFAULT_KLINECHARTS_UI_SETTINGS[key];
  return output as ExtendedKlinechartsUISettings;
}

function validateInteractionSettings(input: unknown): { settings: ExtendedKlinechartsUISettings } | { errors: string[] } {
  const defaults = defaultInteractionSettings();
  if (input === undefined) return { settings: defaults };
  if (!isRecord(input)) return { errors: ["settings.interaction:not-object"] };
  const unknown = allowedKeys(input, EXTENDED_SETTINGS_KEYS);
  if (unknown.length > 0) return { errors: unknown.map((error) => `settings.interaction:${error}`) };
  const output = { ...defaults };
  const errors: string[] = [];
  for (const key of EXTENDED_SETTINGS_KEYS) {
    if (input[key] === undefined) continue;
    if (key === "zoomAnchor") {
      if (!inSet(input[key], CHART_ZOOM_ANCHORS)) errors.push("settings.interaction:zoomAnchor");
      else output.zoomAnchor = input[key] as ExtendedKlinechartsUISettings["zoomAnchor"];
    } else if (typeof input[key] !== "boolean") {
      errors.push(`settings.interaction:${key}`);
    } else {
      (output as Record<string, unknown>)[key] = input[key];
    }
  }
  return errors.length > 0 ? { errors } : { settings: output };
}

function validateSettingsSection(input: unknown): { section: BackupSettingsSection } | { errors: string[] } {
  if (!isRecord(input)) return { errors: ["settings:not-object"] };
  const unknown = allowedKeys(input, ["chart", "interaction", "ui"]);
  if (unknown.length > 0) return { errors: unknown.map((error) => `settings:${error}`) };
  const chart = validateChartSettings(input.chart);
  if ("errors" in chart) return chart;
  const interaction = validateInteractionSettings(input.interaction);
  if ("errors" in interaction) return interaction;
  const ui = validateUiSettings(input.ui ?? {});
  if ("errors" in ui) return ui;
  return { section: { chart: chart.settings, interaction: interaction.settings, ui: ui.settings } };
}


function strictKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const allowed = new Set(keys);
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => allowed.has(key));
}

function strictWorkspaceShape(input: unknown): boolean {
  if (!strictKeys(input, ["layout", "cells", "sync", "ratios"]) || !Array.isArray(input.cells)) return false;
  if (!strictKeys(input.sync, ["crosshair", "range", "zoom", "symbol", "interval"])) return false;
  if (!isRecord(input.ratios)) return false;
  for (const ratio of Object.values(input.ratios)) {
    if (!strictKeys(ratio, ["columns", "rows"])) return false;
  }
  return input.cells.every((cell) => {
    if (!strictKeys(cell, ["id", "symbol", "period"])) return false;
    return strictKeys(cell.symbol, ["source", "ticker"]) && strictKeys(cell.period, ["span", "type", "label"]);
  });
}

function validateWorkspaceSection(input: unknown): { section: ShareWorkspaceState } | { errors: string[] } {
  if (!strictWorkspaceShape(input)) return { errors: ["workspace:invalid-shape"] };
  const validChart = {
    symbol: { source: "binance", ticker: "BTCUSDT" },
    period: "15m",
    chartType: "candle_solid",
    chartTypeConfigs: DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
    indicators: { main: ["MA"], sub: ["VOL"], params: {} },
  };
  const result = validateShareState({ version: SHARE_STATE_VERSION, chart: validChart, workspace: input });
  if (!result.ok || !result.state.workspace) return { errors: result.ok ? ["workspace:missing"] : result.errors };
  return { section: result.state.workspace };
}

function validateScriptsSection(input: unknown): { section: BackupScriptsSection } | { errors: string[] } {
  if (!isRecord(input)) return { errors: ["scripts:not-object"] };
  const unknown = allowedKeys(input, ["draft", "library"]);
  if (unknown.length > 0) return { errors: unknown.map((error) => `scripts:${error}`) };
  let draft: ScriptEditorDraft | null = null;
  if (input.draft !== null) {
    if (!strictKeys(input.draft, ["code", "scriptName", "params", "placement"])) {
      return { errors: ["scripts:invalid-draft"] };
    }
    draft = normalizeScriptEditorDraft(input.draft);
    if (!draft) return { errors: ["scripts:invalid-draft"] };
  }
  const library = input.library === undefined
    ? createEmptyLibraryState()
    : normalizeScriptLibraryState(input.library);
  if (!library) return { errors: ["scripts:invalid-library"] };
  return { section: { draft, library } };
}


function findCredentialKeys(value: unknown, path = "backup", depth = 0): string[] {
  if (depth > 14) return [];
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => findCredentialKeys(entry, `${path}[${index}]`, depth + 1));
  }
  if (!isRecord(value)) return [];
  const output: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const childPath = `${path}.${key}`;
    if (isCredentialKey(key)) output.push(`credential-key:${childPath}`);
    output.push(...findCredentialKeys(child, childPath, depth + 1));
  }
  return output;
}

/** Validate the complete parsed backup object before any storage mutation is contemplated. */
export function validateTerminalBackup(input: unknown): BackupValidationResult {
  if (!isRecord(input)) return fail(["backup:root-not-object"]);
  const warnings: string[] = [];
  const errors = allowedKeys(input, ["format", "version", "exportedAt", "sections"]);
  if (input.format !== BACKUP_FORMAT) errors.push("backup:format");
  const version = input.version;
  const isSupportedVersion =
    typeof version === "number" &&
    Number.isInteger(version) &&
    version >= MIN_SUPPORTED_BACKUP_VERSION &&
    version <= BACKUP_VERSION;
  if (!isSupportedVersion) errors.push("backup:unsupported-version");
  if (!validIsoDate(input.exportedAt)) errors.push("backup:exportedAt");
  if (!isRecord(input.sections)) errors.push("backup:sections-missing");
  if (errors.length > 0 || !isRecord(input.sections)) return fail(errors, warnings);

  const sections = input.sections;
  const sectionErrors = allowedKeys(sections, BACKUP_SECTION_KEYS);
  if (sectionErrors.length > 0) return fail(sectionErrors, warnings);
  // Version 1 backups predate notifications; versions 1-2 predate compare.
  // Those missing slices are migrated to empty state rather than rejected. Every
  // other section — and every section of a current-version backup — must be
  // present, because treating a missing slice as empty would make a selective
  // restore overwrite browser data that the backup never represented.
  const migratedKeys: BackupSectionKey[] =
    version === 1
      ? ["notifications", "compare", "drawings"]
      : version === 2 || version === 3 || version === 4
        ? version === 2
          ? ["compare", "drawings"]
          : ["drawings"]
        : [];
  const missing = BACKUP_SECTION_KEYS.filter(
    (key) => sections[key] === undefined && !migratedKeys.includes(key),
  );
  if (missing.length > 0) {
    return fail(missing.map((key) => `backup:missing-section:${key}`), warnings);
  }
  if (migratedKeys.some((key) => sections[key] === undefined)) {
    warnings.push(`backup:migrated-from-v${version as number}`);
  }

  const watchlists = validateWatchlistImport(sections.watchlists ?? createDefaultWatchlistsState());
  if (!watchlists.ok || !watchlists.state) return fail(watchlists.errors.map((error) => `watchlists:${error}`), warnings);
  warnings.push(...watchlists.warnings.map((warning) => `watchlists:${warning}`));

  const alerts = validateAlertArray(sections.alerts ?? [], warnings);
  if ("errors" in alerts) return fail(alerts.errors, warnings);

  const notifications = validateNotificationArray(sections.notifications ?? [], warnings);
  if ("errors" in notifications) return fail(notifications.errors, warnings);

  const compare = validateCompareSection(sections.compare ?? {});
  if ("errors" in compare) return fail(compare.errors, warnings);

  const drawings = validateDrawingsSection(sections.drawings ?? { context: null, entries: null });
  if ("errors" in drawings) return fail(drawings.errors, warnings);

  const layouts = validateLayoutEntries(sections.layouts ?? { entries: [] }, warnings);
  if ("errors" in layouts) return fail(layouts.errors, warnings);

  const presets = validatePresetCollection(
    sections.presets ?? { version: 1, drawing: [], indicator: [], activeDrawingPresetId: null, toolDefaults: {} },
    warnings,
  );
  if ("errors" in presets) return fail(presets.errors, warnings);

  const settings = validateSettingsSection(
    sections.settings ?? { chart: defaultChartSettings(), ui: {} },
  );
  if ("errors" in settings) return fail(settings.errors, warnings);

  const workspace = validateWorkspaceSection(
    sections.workspace ?? {
      layout: "1x1",
      cells: [],
      sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS },
      ratios: {},
    },
  );
  if ("errors" in workspace) return fail(workspace.errors, warnings);

  const scripts = validateScriptsSection(sections.scripts ?? { draft: null, library: createEmptyLibraryState() });
  if ("errors" in scripts) return fail(scripts.errors, warnings);

  return pass(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: input.exportedAt as string,
      sections: {
        watchlists: watchlists.state,
        alerts: alerts.alerts,
        notifications: notifications.notifications,
        compare: compare.section,
        drawings: drawings.section,
        layouts: { entries: layouts.entries },
        presets: presets.section,
        settings: settings.section,
        workspace: workspace.section,
        scripts: scripts.section,
      },
    },
    [...new Set(warnings)],
  );
}

export function parseTerminalBackup(text: unknown): BackupValidationResult {
  if (typeof text !== "string" || text.trim().length === 0) return fail(["backup:empty"]);
  if (utf8Bytes(text) > MAX_BACKUP_FILE_BYTES) return fail(["backup:too-large"]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(["backup:invalid-json"]);
  }
  const treeErrors = inspectJsonTree(parsed, {
    maxDepth: 14,
    maxObjectKeys: 160,
    maxArrayLength: 5_000,
    maxStringLength: 60_000,
    maxNodes: 100_000,
  });
  if (treeErrors.length > 0) return fail(treeErrors.map((error) => `backup:${error}`));
  const credentialErrors = findCredentialKeys(parsed);
  if (credentialErrors.length > 0) return fail(credentialErrors.map((error) => `backup:${error}`));
  return validateTerminalBackup(parsed);
}

export function serializeTerminalBackup(backup: TerminalBackup): string {
  return JSON.stringify(backup, null, 2);
}

function readJson(storage: BackupStorage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw == null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function writeJson(storage: BackupStorage, key: string, value: unknown): void {
  storage.setItem(key, JSON.stringify(value));
}

function appKey(key: string): string {
  return `${STORAGE_KEY_PREFIX}${key}`;
}

function browserBackupStorage(): BackupStorage | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

function readTheme(storage: BackupStorage): string | undefined {
  try {
    const direct = storage.getItem("theme");
    if (typeof direct === "string" && direct.length > 0 && direct.length <= 32) {
      return direct.startsWith('"') ? JSON.parse(direct) : direct;
    }
  } catch {
    // fall through
  }
  const persisted = readJson(storage, appKey("theme"));
  return typeof persisted === "string" ? persisted : undefined;
}

function defaultChartSettings(): BackupChartSettings {
  // Share and backup intentionally use one defaults source so the two
  // interchange formats cannot drift when a provider setting is added/tuned.
  return { ...DEFAULT_SHARE_CHART_SETTINGS };
}

function normalizeBackupChartSettingsForExport(input: unknown): BackupChartSettings {
  const validated = validateChartSettings(input);
  return "settings" in validated ? validated.settings : defaultChartSettings();
}

function normalizeBackupUiSettingsForExport(storage: BackupStorage): BackupUiSettings {
  const rawChartTypeConfigs = readJson(storage, appKey("chartTypeConfigs"));
  let chartTypeConfigs: AdvancedChartTypeConfigs | undefined;
  try {
    chartTypeConfigs = normalizeAdvancedChartTypeConfigs(rawChartTypeConfigs ?? DEFAULT_ADVANCED_CHART_TYPE_CONFIGS);
    validateAdvancedChartTypeConfigs(chartTypeConfigs);
  } catch {
    chartTypeConfigs = undefined;
  }
  const rawIndicators = readJson(storage, appKey("indicators"));
  const indicators = rawIndicators === undefined ? undefined : validateIndicators(rawIndicators);
  const symbolInput = readJson(storage, appKey("symbol"));
  const symbol = validSymbol(symbolInput) ? symbolInput : undefined;
  const periodInput = readJson(storage, appKey("period"));
  const period = DEFAULT_PERIODS.some((entry) => entry.label === periodInput)
    ? (periodInput as string)
    : undefined;
  const candleTypeInput = readJson(storage, appKey("candleType"));
  const candleType = typeof candleTypeInput === "string" && VALID_CHART_TYPES.has(candleTypeInput)
    ? candleTypeInput
    : undefined;
  const densityInput = readJson(storage, appKey("ui.density"));
  const density = inSet(densityInput, INTERFACE_DENSITIES) ? (densityInput as string) : undefined;
  const widthInput = readJson(storage, appKey("dock.width"));

  return {
    ...(readTheme(storage) ? { theme: readTheme(storage) } : {}),
    ...(density ? { density } : {}),
    ...(typeof readJson(storage, appKey("panel.drawing")) === "boolean"
      ? { showDrawingPanel: readJson(storage, appKey("panel.drawing")) as boolean }
      : {}),
    ...(finiteNumber(widthInput) ? { dockWidth: widthInput } : {}),
    ...(typeof readJson(storage, appKey("trade.mode")) === "boolean"
      ? { tradeMode: readJson(storage, appKey("trade.mode")) as boolean }
      : {}),
    ...(typeof readJson(storage, appKey("rr.mode")) === "boolean"
      ? { rrMode: readJson(storage, appKey("rr.mode")) as boolean }
      : {}),
    ...(symbol ? { symbol } : {}),
    ...(period ? { period } : {}),
    ...(candleType ? { candleType } : {}),
    ...(chartTypeConfigs ? { chartTypeConfigs } : {}),
    ...(indicators ? { indicators } : {}),
  };
}

function exportCompare(storage: BackupStorage): Record<string, CompareSeriesSnapshot> {
  const snapshot = normalizeCompareSeriesSnapshot(readJson(storage, appKey("compare")));
  return snapshot ? { compare: snapshot } : {};
}

function exportLayouts(storage: BackupStorage): BackupLayoutsSection {
  const rawIds = readJson(storage, `${STORAGE_KEY_PREFIX}layout_index`);
  const ids = Array.isArray(rawIds) ? rawIds.filter((id): id is string => typeof id === "string") : [];
  const entries: LayoutEntry[] = [];
  for (const id of ids.slice(0, MAX_LAYOUTS)) {
    const entry = readJson(storage, `${STORAGE_KEY_PREFIX}layout:${id}`);
    const validated = validateLayoutEntries({ entries: entry ? [entry] : [] }, []);
    if ("entries" in validated && validated.entries.length === 1) entries.push(validated.entries[0]);
  }
  return { entries };
}

function exportPresets(storage: BackupStorage): BackupPresetsSection {
  const fallback: BackupPresetsSection = {
    version: 1,
    drawing: [],
    indicator: [],
    activeDrawingPresetId: null,
    toolDefaults: {},
  };
  const raw = readJson(storage, appKey("presets"));
  const validated = validatePresetCollection(raw ?? fallback, []);
  const section = "section" in validated ? validated.section : fallback;

  const storedDefaults = readJson(storage, appKey(DRAWING_TOOL_DEFAULTS_STORAGE_KEY));
  const tools = isRecord(storedDefaults) && isRecord(storedDefaults.tools)
    ? storedDefaults.tools
    : {};
  const toolDefaults: Record<string, DrawingPreset["style"]> = {};
  for (const [tool, styleInput] of Object.entries(tools)) {
    if (!isDrawingToolName(tool)) continue;
    const validatedStyle = validateDrawingPresetStyle(styleInput);
    if (validatedStyle.ok) toolDefaults[tool] = validatedStyle.value;
  }
  return { ...section, toolDefaults };
}

function exportScripts(storage: BackupStorage | null, draftInput: unknown): BackupScriptsSection {
  const libraryInput = storage ? readJson(storage, appKey(SCRIPT_LIBRARY_STORAGE_KEY)) : null;
  return {
    draft: normalizeScriptEditorDraft(draftInput),
    library: normalizeScriptLibraryState(libraryInput) ?? createEmptyLibraryState(),
  };
}

function exportInteractionSettings(storage: BackupStorage): ExtendedKlinechartsUISettings {
  const input = readJson(storage, appKey(extendedSettingsStorageKey("settings")));
  const validated = validateInteractionSettings(input);
  return "settings" in validated ? validated.settings : defaultInteractionSettings();
}

function canonicalWorkspaceCellsForExport(input: unknown): unknown[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((cell) => {
    if (!isRecord(cell) || !isRecord(cell.symbol) || !isRecord(cell.period)) return [];
    return [{
      id: cell.id,
      symbol: { source: cell.symbol.source, ticker: cell.symbol.ticker },
      period: { span: cell.period.span, type: cell.period.type, label: cell.period.label },
    }];
  });
}

function exportWorkspace(storage: BackupStorage): ShareWorkspaceState {
  const input = {
    layout: readJson(storage, appKey("workspace.layout")) ?? "1x1",
    cells: canonicalWorkspaceCellsForExport(readJson(storage, appKey("workspace.cells")) ?? []),
    sync: normalizeWorkspaceSyncSettings(
      readJson(storage, appKey("workspace.sync")) ?? DEFAULT_WORKSPACE_SYNC_SETTINGS,
    ),
    ratios: normalizeWorkspaceRatiosSnapshot(readJson(storage, appKey("workspace.grid-ratios")) ?? {}),
  };
  const validated = validateWorkspaceSection(input);
  if ("section" in validated) return validated.section;
  return {
    layout: "1x1",
    cells: [],
    sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS },
    ratios: {},
  };
}

/** Collect a complete browser-local backup. Unreadable/corrupt slices degrade to safe empty sections. */
export function collectTerminalBackup(
  storage: BackupStorage | null = browserBackupStorage(),
  now: Date = new Date(),
): TerminalBackup {
  const alertsInput = storage ? readJson(storage, appKey("alerts")) : [];
  const alertsValidation = validateAlertArray(Array.isArray(alertsInput) ? alertsInput : [], []);
  const notificationsInput = storage ? readJson(storage, appKey("notifications")) : [];
  const notificationsValidation = validateNotificationArray(
    Array.isArray(notificationsInput) ? notificationsInput : [],
    [],
  );
  const watchlistInput = storage ? readJson(storage, appKey("watchlists.v3")) : undefined;
  const watchlists = validateWatchlistImport(watchlistInput ?? createDefaultWatchlistsState());
  const settingsInput = storage ? readJson(storage, appKey("settings")) : undefined;
  const scriptsInput = storage ? readJson(storage, appKey(SCRIPT_EDITOR_STORAGE_KEY)) : null;
  const ui = storage ? normalizeBackupUiSettingsForExport(storage) : {};
  const drawingContext =
    ui.symbol && typeof ui.period === "string"
      ? {
          ticker: ui.symbol.ticker,
          source: ui.symbol.source,
          period: { label: ui.period },
        }
      : null;
  const liveDrawings = drawingContext ? collectRegisteredLiveDrawings(drawingContext) : null;

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    sections: {
      watchlists:
        watchlists.ok && watchlists.state ? watchlists.state : createDefaultWatchlistsState(),
      alerts: "alerts" in alertsValidation ? alertsValidation.alerts : [],
      notifications:
        "notifications" in notificationsValidation ? notificationsValidation.notifications : [],
      compare: storage ? exportCompare(storage) : {},
      drawings: {
        context:
          drawingContext && liveDrawings !== null
            ? {
                source: drawingContext.source,
                ticker: drawingContext.ticker,
                period: drawingContext.period.label,
              }
            : null,
        entries: liveDrawings,
      },
      layouts: storage ? exportLayouts(storage) : { entries: [] },
      presets: storage
        ? exportPresets(storage)
        : { version: 1, drawing: [], indicator: [], activeDrawingPresetId: null, toolDefaults: {} },
      settings: {
        chart: normalizeBackupChartSettingsForExport(settingsInput),
        interaction: storage ? exportInteractionSettings(storage) : defaultInteractionSettings(),
        ui,
      },
      workspace: storage
        ? exportWorkspace(storage)
        : { layout: "1x1", cells: [], sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS }, ratios: {} },
      scripts: exportScripts(storage, scriptsInput),
    },
  };
}

function selectedSections(selection: BackupSectionSelection): BackupSectionKey[] {
  return BACKUP_SECTION_KEYS.filter((key) => selection[key] !== false);
}

function removeReplacedLayoutEntries(storage: BackupStorage): void {
  const raw = readJson(storage, `${STORAGE_KEY_PREFIX}layout_index`);
  if (!Array.isArray(raw)) return;
  for (const id of raw) {
    if (typeof id === "string") storage.removeItem(`${STORAGE_KEY_PREFIX}layout:${id}`);
  }
}

/**
 * Apply already-validated sections. Validation is intentionally a separate,
 * complete step so malformed input never reaches storage; adapter failures are
 * reported per write and cannot be made transactional by Web Storage.
 */
export function applyTerminalBackupSections(
  backup: TerminalBackup,
  selection: BackupSectionSelection,
  storage: BackupStorage | null = browserBackupStorage(),
): BackupApplyResult {
  const applied: BackupSectionKey[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!storage) {
    return { ok: false, applied, errors: ["storage:unavailable"], warnings };
  }

  const write = (section: BackupSectionKey, key: string, value: unknown) => {
    try {
      writeJson(storage, key, value);
      applied.push(section);
    } catch {
      errors.push(`${section}:write-failed`);
    }
  };

  for (const section of selectedSections(selection)) {
    try {
      if (section === "watchlists") {
        write(section, appKey("watchlists.v3"), backup.sections.watchlists);
      } else if (section === "alerts") {
        write(section, appKey("alerts"), backup.sections.alerts);
      } else if (section === "notifications") {
        write(section, appKey("notifications"), backup.sections.notifications);
      } else if (section === "compare") {
        // The current terminal uses one canonical compare storage key. Replace
        // it even when the backup section is empty so stale comparisons do not
        // survive a selective restore.
        storage.removeItem(appKey("compare"));
        for (const key of Object.keys(backup.sections.compare).sort()) {
          writeJson(storage, appKey(key), backup.sections.compare[key]);
        }
        applied.push(section);
      } else if (section === "drawings") {
        if (backup.sections.drawings.entries !== null && backup.sections.drawings.context) {
          write(section, appKey("share.drawings"), {
            version: 1,
            ...backup.sections.drawings.context,
            drawings: backup.sections.drawings.entries,
          });
        } else {
          applied.push(section);
        }
      } else if (section === "layouts") {
        removeReplacedLayoutEntries(storage);
        const ids = backup.sections.layouts.entries.map((entry) => entry.id);
        writeJson(storage, `${STORAGE_KEY_PREFIX}layout_index`, ids);
        backup.sections.layouts.entries.forEach((entry) => {
          writeJson(storage, `${STORAGE_KEY_PREFIX}layout:${entry.id}`, entry);
        });
        applied.push(section);
      } else if (section === "presets") {
        const { toolDefaults, ...presetLibrary } = backup.sections.presets;
        writeJson(storage, appKey("presets"), presetLibrary);
        writeJson(storage, appKey(DRAWING_TOOL_DEFAULTS_STORAGE_KEY), {
          version: 1,
          tools: toolDefaults,
        });
        applied.push(section);
      } else if (section === "workspace") {
        writeJson(storage, appKey("workspace.layout"), backup.sections.workspace.layout);
        writeJson(storage, appKey("workspace.cells"), backup.sections.workspace.cells);
        writeJson(storage, appKey("workspace.sync"), backup.sections.workspace.sync);
        writeJson(storage, appKey("workspace.grid-ratios"), backup.sections.workspace.ratios);
        applied.push(section);
      } else if (section === "scripts") {
        if (backup.sections.scripts.draft) {
          writeJson(storage, appKey(SCRIPT_EDITOR_STORAGE_KEY), backup.sections.scripts.draft);
        } else {
          storage.removeItem(appKey(SCRIPT_EDITOR_STORAGE_KEY));
        }
        writeJson(storage, appKey(SCRIPT_LIBRARY_STORAGE_KEY), backup.sections.scripts.library);
        applied.push(section);
      } else if (section === "settings") {
        writeJson(storage, appKey("settings"), backup.sections.settings.chart);
        writeJson(
          storage,
          appKey(extendedSettingsStorageKey("settings")),
          backup.sections.settings.interaction,
        );
        const ui = backup.sections.settings.ui;
        const writeOptional = (key: string, value: unknown) => {
          if (value === undefined) storage.removeItem(appKey(key));
          else writeJson(storage, appKey(key), value);
        };
        if (ui.theme !== undefined) {
          storage.setItem("theme", ui.theme);
          writeJson(storage, appKey("theme"), ui.theme);
        } else {
          storage.removeItem("theme");
          storage.removeItem(appKey("theme"));
        }
        writeOptional("ui.density", ui.density);
        writeOptional("panel.drawing", ui.showDrawingPanel);
        writeOptional("dock.width", ui.dockWidth);
        writeOptional("trade.mode", ui.tradeMode);
        writeOptional("rr.mode", ui.rrMode);
        writeOptional("symbol", ui.symbol);
        writeOptional("period", ui.period);
        writeOptional("candleType", ui.candleType);
        writeOptional("chartTypeConfigs", ui.chartTypeConfigs);
        writeOptional("indicators", ui.indicators);
        applied.push(section);
      }
    } catch {
      errors.push(`${section}:write-failed`);
    }
  }

  return {
    ok: errors.length === 0,
    applied: [...new Set(applied)],
    errors,
    warnings,
  };
}

export function backupExportFilename(date = new Date()): string {
  const iso = date.toISOString();
  return `tickharbor-backup-${iso.slice(0, 10)}-${iso.slice(11, 19).replaceAll(":", "")}.json`;
}

export function createMemoryBackupStorage(initial: Record<string, string> = {}): BackupStorage & {
  dump(): Record<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    dump: () => Object.fromEntries(data),
  };
}
