import { DEFAULT_PERIODS } from "@/core/headless/data/periods";
import {
  CANDLE_TYPES,
  COMPARE_RULES,
  PRICE_AXIS_TYPES,
  TOOLTIP_SHOW_RULES,
  YAXIS_POSITIONS,
  isTimeSeriesChartTypeKey,
  type CompareRule,
  type PriceAxisType,
  type TooltipShowRule,
  type YAxisPosition,
} from "@/core/headless/data/candle-types";
import {
  ADVANCED_CHART_TYPE_KEYS,
  parseStrictAdvancedChartTypeConfigs,
  type AdvancedChartTypeConfigs,
} from "@/features/chart/lib/chart-types";
import {
  WORKSPACE_LAYOUTS,
  normalizeWorkspaceLayoutId,
  normalizeWorkspaceRatiosSnapshot,
  type WorkspaceLayoutId,
  type WorkspaceRatiosSnapshot,
  type WorkspaceSyncSettings,
} from "@/features/workspace/workspace-layout";
import type { ChartCell } from "@/core/headless/workspace/types";
import type { PersistedChartIndicators } from "@/features/chart/utils/chart-indicator-persistence";
import {
  normalizeCompareSeriesEntries,
  type CompareSeriesEntry,
} from "@/core/headless/utils/compareState";
import {
  normalizePortableDrawingEntries,
  type PortableDrawingEntry,
} from "@/core/headless/utils/drawingState";

/**
 * Current wire version. Version 1 payloads are still accepted and migrated:
 * they carry the original chart/workspace state (plus the later optional `iv`
 * visibility extension) but no chart-settings slice.
 */
export const SHARE_STATE_VERSION = 2;
export const SHARE_STATE_LEGACY_VERSION = 1;
export const SHARE_HASH_PARAM = "s";
export const MAX_SHARE_ENCODED_CHARS = 8_000;

const MAX_INDICATORS = 100;
const MAX_INDICATOR_NAME_CHARS = 80;
const MAX_INDICATOR_PARAMS = 100;
const MAX_CALC_PARAMS = 50;
const MAX_VISIBILITY_ENTRIES = 200;
const INDICATOR_ID_PATTERN = /^(main|sub)_.{1,80}$/;
const MAX_SHARE_CELLS = 6;
const MAX_SHARE_COMPARE_SERIES = 12;
const MAX_TICKER_CHARS = 64;
const MAX_SOURCE_CHARS = 32;
const SOURCE_PATTERN = /^[a-z0-9_-]{1,32}$/;
const TICKER_PATTERN = /^[\p{L}\p{N}._:/-]{1,64}$/u;
const SYNC_ORDER = ["crosshair", "range", "zoom", "symbol", "interval"] as const;
const WORKSPACE_CELL_IDS = new Set(
  WORKSPACE_LAYOUTS.flatMap((layout) => layout.cellIds),
);

/**
 * Provider-owned chart settings that are durable in browser storage. This is
 * deliberately the same semantic shape as the backup `settings.chart` slice;
 * share links encode it as one compact tuple instead of duplicating key names.
 */
export interface ShareChartSettings {
  candleType: string;
  candleUpColor: string;
  candleDownColor: string;
  compareRule: CompareRule;
  showLastPrice: boolean;
  showLastPriceLine: boolean;
  showHighPrice: boolean;
  showLowPrice: boolean;
  showIndicatorLastValue: boolean;
  priceAxisType: PriceAxisType;
  yAxisPosition: YAxisPosition;
  yAxisInside: boolean;
  reverseCoordinate: boolean;
  showTimeAxis: boolean;
  showGrid: boolean;
  showCrosshair: boolean;
  showCandleTooltip: boolean;
  showIndicatorTooltip: boolean;
  tooltipShowRule: TooltipShowRule;
}

export const DEFAULT_SHARE_CHART_SETTINGS: ShareChartSettings = {
  candleType: "candle_solid",
  candleUpColor: "#2DC08E",
  candleDownColor: "#F92855",
  compareRule: "current_open",
  showLastPrice: true,
  showLastPriceLine: true,
  showHighPrice: true,
  showLowPrice: true,
  showIndicatorLastValue: true,
  priceAxisType: "normal",
  yAxisPosition: "right",
  yAxisInside: false,
  reverseCoordinate: false,
  showTimeAxis: true,
  showGrid: true,
  showCrosshair: true,
  showCandleTooltip: true,
  showIndicatorTooltip: true,
  tooltipShowRule: "always",
};

export interface ShareChartState {
  symbol: { source: string; ticker: string };
  period: string;
  chartType: string;
  chartTypeConfigs: AdvancedChartTypeConfigs;
  indicators: PersistedChartIndicators;
  /**
   * Optional ordered declarative compare entries. Undefined means the link
   * does not represent compare state (notably migrated v1 links); an empty
   * array is an explicit "no comparisons" snapshot.
   */
  compareSeries?: CompareSeriesEntry[];
  /**
   * Optional exact declarative drawing snapshot. Undefined means the link does
   * not represent drawings; an empty array explicitly means no drawings.
   */
  drawings?: PortableDrawingEntry[];
  /**
   * Version-2 extension. Undefined means "not represented by this link" (in
   * particular every migrated v1 link), so application must leave the receiving
   * browser's current settings untouched rather than inventing defaults.
   */
  settings?: ShareChartSettings;
}

export interface ShareWorkspaceState {
  layout: WorkspaceLayoutId;
  cells: ChartCell[];
  sync: WorkspaceSyncSettings;
  ratios: WorkspaceRatiosSnapshot;
}

export interface ShareState {
  version: typeof SHARE_STATE_VERSION;
  chart: ShareChartState;
  workspace?: ShareWorkspaceState;
}

export type ShareValidationResult =
  | { ok: true; state: ShareState; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

function pass(state: ShareState, warnings: string[] = []): ShareValidationResult {
  return { ok: true, state, warnings };
}

function fail(errors: string[], warnings: string[] = []): ShareValidationResult {
  return { ok: false, errors, warnings };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every((key) => allowedKeys.has(key));
}

const CHART_SETTINGS_KEYS = Object.keys(DEFAULT_SHARE_CHART_SETTINGS) as (
  keyof ShareChartSettings
)[];
const CHART_SETTINGS_BOOLEAN_KEYS = [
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
const CHART_SETTINGS_MAX_FLAGS = (1 << CHART_SETTINGS_BOOLEAN_KEYS.length) - 1;

function inStringSet(value: unknown, values: readonly string[]): boolean {
  return typeof value === "string" && values.includes(value);
}

function validSettingsColor(value: unknown): value is string {
  // Keep parity with backup validation: colors may be hex, rgb/hsl or a theme
  // variable, so this is a bounded string check rather than a hex-only rule.
  return typeof value === "string" && value.length <= 64;
}

/** Validate a complete settings object without copying attacker-controlled keys. */
export function normalizeShareChartSettings(input: unknown): ShareChartSettings | null {
  if (!isRecord(input) || !hasOnlyKeys(input, CHART_SETTINGS_KEYS)) return null;
  if (!CANDLE_TYPES.some((type) => type.key === input.candleType)) return null;
  if (!validSettingsColor(input.candleUpColor) || !validSettingsColor(input.candleDownColor)) {
    return null;
  }
  if (!inStringSet(input.compareRule, COMPARE_RULES)) return null;
  if (!inStringSet(input.priceAxisType, PRICE_AXIS_TYPES)) return null;
  if (!inStringSet(input.yAxisPosition, YAXIS_POSITIONS)) return null;
  if (!inStringSet(input.tooltipShowRule, TOOLTIP_SHOW_RULES)) return null;
  for (const key of CHART_SETTINGS_BOOLEAN_KEYS) {
    if (typeof input[key] !== "boolean") return null;
  }

  return {
    candleType: input.candleType as string,
    candleUpColor: input.candleUpColor,
    candleDownColor: input.candleDownColor,
    compareRule: input.compareRule as CompareRule,
    showLastPrice: input.showLastPrice as boolean,
    showLastPriceLine: input.showLastPriceLine as boolean,
    showHighPrice: input.showHighPrice as boolean,
    showLowPrice: input.showLowPrice as boolean,
    showIndicatorLastValue: input.showIndicatorLastValue as boolean,
    priceAxisType: input.priceAxisType as PriceAxisType,
    yAxisPosition: input.yAxisPosition as YAxisPosition,
    yAxisInside: input.yAxisInside as boolean,
    reverseCoordinate: input.reverseCoordinate as boolean,
    showTimeAxis: input.showTimeAxis as boolean,
    showGrid: input.showGrid as boolean,
    showCrosshair: input.showCrosshair as boolean,
    showCandleTooltip: input.showCandleTooltip as boolean,
    showIndicatorTooltip: input.showIndicatorTooltip as boolean,
    tooltipShowRule: input.tooltipShowRule as TooltipShowRule,
  };
}

function chartSettingsFlags(settings: ShareChartSettings): number {
  return CHART_SETTINGS_BOOLEAN_KEYS.reduce(
    (flags, key, index) => (settings[key] ? flags | (1 << index) : flags),
    0,
  );
}

/** Compact v2 settings tuple; booleans are bit-packed in declaration order. */
function encodeChartSettings(settings: ShareChartSettings): unknown[] {
  return [
    settings.candleType,
    settings.candleUpColor,
    settings.candleDownColor,
    settings.compareRule,
    settings.priceAxisType,
    settings.yAxisPosition,
    settings.tooltipShowRule,
    chartSettingsFlags(settings),
  ];
}

function decodeChartSettings(value: unknown): ShareChartSettings | null {
  if (!Array.isArray(value) || value.length !== 8) return null;
  const [
    candleType,
    candleUpColor,
    candleDownColor,
    compareRule,
    priceAxisType,
    yAxisPosition,
    tooltipShowRule,
    flags,
  ] = value;
  if (
    typeof flags !== "number" ||
    !Number.isInteger(flags) ||
    flags < 0 ||
    flags > CHART_SETTINGS_MAX_FLAGS
  ) {
    return null;
  }
  const booleans = Object.fromEntries(
    CHART_SETTINGS_BOOLEAN_KEYS.map((key, index) => [key, (flags & (1 << index)) !== 0]),
  );
  return normalizeShareChartSettings({
    candleType,
    candleUpColor,
    candleDownColor,
    compareRule,
    priceAxisType,
    yAxisPosition,
    tooltipShowRule,
    ...booleans,
  });
}

function normalizeSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const source = value.trim().toLowerCase();
  return source.length <= MAX_SOURCE_CHARS && SOURCE_PATTERN.test(source) ? source : null;
}

function normalizeTicker(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const ticker = value.trim().toUpperCase();
  return ticker.length <= MAX_TICKER_CHARS && TICKER_PATTERN.test(ticker) ? ticker : null;
}

function normalizePeriodLabel(value: unknown): string | null {
  return typeof value === "string" && DEFAULT_PERIODS.some((period) => period.label === value)
    ? value
    : null;
}

function periodByLabel(label: string) {
  return DEFAULT_PERIODS.find((period) => period.label === label) ?? DEFAULT_PERIODS[0];
}

function validChartType(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (CANDLE_TYPES.some((type) => type.key === value) ||
      isTimeSeriesChartTypeKey(value) ||
      value === "heikin_ashi" ||
      ADVANCED_CHART_TYPE_KEYS.includes(value as never))
  );
}

function normalizeIndicatorNames(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_INDICATORS) return null;
  const output: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (
      typeof entry !== "string" ||
      entry.trim().length === 0 ||
      entry.length > MAX_INDICATOR_NAME_CHARS
    ) {
      return null;
    }
    const name = entry.trim();
    if (seen.has(name)) continue;
    seen.add(name);
    output.push(name);
  }
  return output;
}

function normalizeIndicatorParams(value: unknown): Record<string, number[]> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_INDICATOR_PARAMS) return null;
  const output: Record<string, number[]> = {};
  for (const [name, params] of entries) {
    if (
      name === "__proto__" ||
      name === "prototype" ||
      name === "constructor" ||
      name.trim().length === 0 ||
      name.length > MAX_INDICATOR_NAME_CHARS ||
      !Array.isArray(params) ||
      params.length > MAX_CALC_PARAMS ||
      params.some((param) => typeof param !== "number" || !Number.isFinite(param))
    ) {
      return null;
    }
    Object.defineProperty(output, name, {
      value: [...params],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return output;
}

/**
 * Decode the compact `iv` visibility tuple: an array of hidden indicator ids
 * (`main_<name>` / `sub_<name>`). Presence of an id means hidden; anything
 * absent is the visible default, so the sparse record never stores `true`.
 */
function normalizeVisibilityIds(value: unknown): Record<string, boolean> | null {
  if (!Array.isArray(value) || value.length > MAX_VISIBILITY_ENTRIES) return null;
  const output: Record<string, boolean> = {};
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || !INDICATOR_ID_PATTERN.test(entry) || seen.has(entry)) {
      return null;
    }
    seen.add(entry);
    // defineProperty: even though the id pattern forces a main_/sub_ prefix,
    // never assign prototype-flavoured keys through a plain object literal.
    Object.defineProperty(output, entry, {
      value: false,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return output;
}

function visibilityIdsFromRecord(visibility: Record<string, boolean> | undefined): string[] {
  if (!visibility) return [];
  return Object.keys(visibility)
    .filter((id) => visibility[id] === false && INDICATOR_ID_PATTERN.test(id))
    .sort();
}

function normalizeCells(value: unknown): ChartCell[] | null {
  if (!Array.isArray(value) || value.length > MAX_SHARE_CELLS) return null;
  const seen = new Set<string>();
  const cells: ChartCell[] = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 4) return null;
    const [id, sourceInput, tickerInput, periodInput] = entry;
    if (typeof id !== "string" || !WORKSPACE_CELL_IDS.has(id) || seen.has(id)) return null;
    const source = normalizeSource(sourceInput);
    const ticker = normalizeTicker(tickerInput);
    const period = normalizePeriodLabel(periodInput);
    if (!source || !ticker || !period) return null;
    seen.add(id);
    cells.push({
      id,
      symbol: { source, ticker },
      period: { ...periodByLabel(period) },
    });
  }
  return cells;
}

function normalizeSyncTuple(value: unknown): WorkspaceSyncSettings | null {
  if (!Array.isArray(value) || value.length !== SYNC_ORDER.length) return null;
  if (value.some((entry) => typeof entry !== "boolean")) return null;
  return Object.fromEntries(
    SYNC_ORDER.map((key, index) => [key, value[index]]),
  ) as WorkspaceSyncSettings;
}

function normalizeRatios(value: unknown): WorkspaceRatiosSnapshot | null {
  if (!isRecord(value)) return null;
  for (const [layoutId, entry] of Object.entries(value)) {
    if (!WORKSPACE_LAYOUTS.some((layout) => layout.id === layoutId)) return null;
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const layout = WORKSPACE_LAYOUTS.find((candidate) => candidate.id === layoutId)!;
    const [columns, rows] = entry;
    if (
      !Array.isArray(columns) ||
      !Array.isArray(rows) ||
      columns.length !== layout.columns ||
      rows.length !== layout.rows ||
      [...columns, ...rows].some(
        (ratio) => typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0,
      )
    ) {
      return null;
    }
  }

  const asObjects: Record<string, unknown> = {};
  for (const [layoutId, entry] of Object.entries(value)) {
    const tuple = entry as [unknown, unknown];
    asObjects[layoutId] = { columns: tuple[0], rows: tuple[1] };
  }
  return normalizeWorkspaceRatiosSnapshot(asObjects);
}

/** Compact compare tuple: ticker, source ("" for bare), color, visibility flag. */
function encodeCompareSeriesEntries(entries: CompareSeriesEntry[]): unknown[] {
  return entries.map((entry) => [
    entry.ticker,
    entry.source ?? "",
    entry.color,
    entry.visible ? 1 : 0,
  ]);
}

function decodeCompareSeriesEntries(value: unknown): CompareSeriesEntry[] | null {
  if (!Array.isArray(value) || value.length > MAX_SHARE_COMPARE_SERIES) return null;
  const entries: Array<Record<string, unknown>> = [];
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 4) return null;
    const [ticker, source, color, visible] = row;
    if (
      typeof ticker !== "string" ||
      typeof source !== "string" ||
      typeof color !== "string" ||
      typeof visible !== "number" ||
      (visible !== 0 && visible !== 1)
    ) {
      return null;
    }
    entries.push({
      ticker,
      ...(source ? { source } : {}),
      color,
      visible: visible === 1,
    });
  }
  return normalizeCompareSeriesEntries(entries);
}

function encodeCompactState(state: ShareState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    v: SHARE_STATE_VERSION,
    c: [
      state.chart.symbol.source,
      state.chart.symbol.ticker,
      state.chart.period,
      state.chart.chartType,
    ],
    i: [state.chart.indicators.main, state.chart.indicators.sub, state.chart.indicators.params],
    cc: state.chart.chartTypeConfigs,
  };
  // Hidden indicator ids stay sparse: anything absent is the visible default,
  // so the common case does not pay for a visibility map.
  const visibilityIds = visibilityIdsFromRecord(state.chart.indicators.visibility);
  if (visibilityIds.length > 0) payload.iv = visibilityIds;
  if (state.chart.settings !== undefined) payload.cs = encodeChartSettings(state.chart.settings);
  if (state.chart.compareSeries !== undefined) payload.cmp = encodeCompareSeriesEntries(state.chart.compareSeries);
  if (state.chart.drawings !== undefined) payload.dr = state.chart.drawings;
  if (state.workspace) {
    const ratios: Record<string, unknown> = {};
    for (const [layoutId, ratio] of Object.entries(state.workspace.ratios)) {
      ratios[layoutId] = [ratio?.columns ?? [], ratio?.rows ?? []];
    }
    payload.w = [
      state.workspace.layout,
      state.workspace.cells.map((cell) => [
        cell.id,
        String(cell.symbol.source ?? ""),
        String(cell.symbol.ticker ?? ""),
        cell.period.label,
      ]),
      SYNC_ORDER.map((key) => state.workspace!.sync[key]),
      ratios,
    ];
  }
  return payload;
}

function validateCompactPayload(input: unknown): ShareValidationResult {
  if (!isRecord(input)) return fail(["share.rootInvalid"]);
  const wireVersion = input.v;
  if (wireVersion !== SHARE_STATE_LEGACY_VERSION && wireVersion !== SHARE_STATE_VERSION) {
    return fail(["share.unsupportedVersion"]);
  }
  // v1 is intentionally frozen: a `cs`/`cmp`/`dr` key in a v1 payload is
  // malformed input, not an extension to strip. v2 adds settings, compare and
  // drawing slices.
  const allowedKeys = [
    "v",
    "c",
    "i",
    "cc",
    "w",
    "iv",
    ...(wireVersion === SHARE_STATE_VERSION ? ["cs", "cmp", "dr"] : []),
  ];
  if (!hasOnlyKeys(input, allowedKeys)) return fail(["share.rootInvalid"]);

  if (!Array.isArray(input.c) || input.c.length !== 4) return fail(["share.chartInvalid"]);
  const source = normalizeSource(input.c[0]);
  const ticker = normalizeTicker(input.c[1]);
  const period = normalizePeriodLabel(input.c[2]);
  const chartType = input.c[3];
  if (!source || !ticker || !period || !validChartType(chartType)) {
    return fail(["share.chartInvalid"]);
  }

  if (!Array.isArray(input.i) || input.i.length !== 3) return fail(["share.indicatorsInvalid"]);
  const main = normalizeIndicatorNames(input.i[0]);
  const sub = normalizeIndicatorNames(input.i[1]);
  const params = normalizeIndicatorParams(input.i[2]);
  if (!main || !sub || !params) return fail(["share.indicatorsInvalid"]);

  let visibility: Record<string, boolean> | undefined;
  if (input.iv !== undefined) {
    const decoded = normalizeVisibilityIds(input.iv);
    if (!decoded) return fail(["share.indicatorsInvalid"]);
    if (Object.keys(decoded).length > 0) visibility = decoded;
  }

  let settings: ShareChartSettings | undefined;
  if (wireVersion === SHARE_STATE_VERSION && input.cs !== undefined) {
    const decoded = decodeChartSettings(input.cs);
    if (!decoded) return fail(["share.chartSettingsInvalid"]);
    settings = decoded;
  }

  let compareSeries: CompareSeriesEntry[] | undefined;
  if (wireVersion === SHARE_STATE_VERSION && input.cmp !== undefined) {
    const decoded = decodeCompareSeriesEntries(input.cmp);
    if (!decoded) return fail(["share.compareSeriesInvalid"]);
    compareSeries = decoded;
  }

  let drawings: PortableDrawingEntry[] | undefined;
  if (wireVersion === SHARE_STATE_VERSION && input.dr !== undefined) {
    const decoded = normalizePortableDrawingEntries(input.dr);
    if (!decoded) return fail(["share.drawingsInvalid"]);
    drawings = decoded;
  }

  const chartTypeConfigs = parseStrictAdvancedChartTypeConfigs(input.cc);
  if (!chartTypeConfigs) return fail(["share.chartTypeConfigInvalid"]);

  let workspace: ShareWorkspaceState | undefined;
  if (input.w !== undefined) {
    if (!Array.isArray(input.w) || input.w.length !== 4) return fail(["share.workspaceInvalid"]);
    const layoutInput = normalizeWorkspaceLayoutId(input.w[0]);
    if (layoutInput !== input.w[0]) return fail(["share.workspaceInvalid"]);
    const cells = normalizeCells(input.w[1]);
    const sync = normalizeSyncTuple(input.w[2]);
    const ratios = normalizeRatios(input.w[3]);
    if (!cells || !sync || !ratios) return fail(["share.workspaceInvalid"]);
    workspace = { layout: layoutInput, cells, sync, ratios };
  }

  return pass(
    {
      version: SHARE_STATE_VERSION,
      chart: {
        symbol: { source, ticker },
        period,
        chartType,
        chartTypeConfigs,
        indicators: { main, sub, params, ...(visibility ? { visibility } : {}) },
        ...(settings ? { settings } : {}),
        ...(compareSeries !== undefined ? { compareSeries } : {}),
        ...(drawings !== undefined ? { drawings } : {}),
      },
      ...(workspace ? { workspace } : {}),
    },
    wireVersion === SHARE_STATE_LEGACY_VERSION ? ["share.migratedFromV1"] : [],
  );
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = new Map([...BASE64_ALPHABET].map((char, index) => [char, index]));

function bytesToBase64Url(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    output += BASE64_ALPHABET[a >> 2];
    output += BASE64_ALPHABET[((a & 0x03) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) output += BASE64_ALPHABET[((b & 0x0f) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) output += BASE64_ALPHABET[c & 0x3f];
  }
  return output.replaceAll("+", "-").replaceAll("/", "_");
}

function base64UrlToBytes(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(encoded) || encoded.length % 4 === 1) return null;
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const bytes: number[] = [];
  for (let index = 0; index < base64.length; index += 4) {
    const chunk = base64.slice(index, index + 4);
    const values = [...chunk].map((char) => BASE64_LOOKUP.get(char));
    if (values.some((value) => value === undefined)) return null;
    const [a = 0, b = 0, c = 0, d = 0] = values as number[];
    bytes.push((a << 2) | (b >> 4));
    if (chunk.length > 2) bytes.push(((b & 0x0f) << 4) | (c >> 2));
    if (chunk.length > 3) bytes.push(((c & 0x03) << 6) | d);
  }
  return new Uint8Array(bytes);
}

export function encodeShareState(state: ShareState): string {
  // Encoding is fail-closed too: a caller must not be able to mint a link the
  // receiving validator would reject (or one containing unsanitized optional
  // slices). Validation is intentionally repeated even for typed callers
  // because runtime localStorage data crosses this boundary as `unknown`.
  const validated = validateShareState(state);
  if (!validated.ok) {
    throw new Error(`invalid share state: ${validated.errors.join(",")}`);
  }
  return bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(encodeCompactState(validated.state))),
  );
}

export function decodeShareState(encoded: unknown): ShareValidationResult {
  if (typeof encoded !== "string" || encoded.length === 0) return fail(["share.empty"]);
  if (encoded.length > MAX_SHARE_ENCODED_CHARS) return fail(["share.tooLarge"]);
  const bytes = base64UrlToBytes(encoded);
  if (!bytes) return fail(["share.encodingInvalid"]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return fail(["share.jsonInvalid"]);
  }
  return validateCompactPayload(parsed);
}

/** Parse the `#s=` hash parameter without treating malformed input as a partial state. */
export function decodeShareStateFromUrl(url: string | URL): ShareValidationResult {
  let parsed: URL;
  try {
    parsed = typeof url === "string" ? new URL(url) : url;
  } catch {
    return fail(["share.urlInvalid"]);
  }
  const hash = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash;
  const encoded = new URLSearchParams(hash).get(SHARE_HASH_PARAM);
  if (!encoded) return fail(["share.missing"]);
  return decodeShareState(encoded);
}

export function buildShareUrl(baseUrl: string | URL, state: ShareState): string {
  const encoded = encodeShareState(state);
  if (encoded.length > MAX_SHARE_ENCODED_CHARS) {
    throw new Error("share state exceeds the maximum URL payload size");
  }
  const url = typeof baseUrl === "string" ? new URL(baseUrl) : new URL(baseUrl.toString());
  url.searchParams.set(
    "symbol",
    `${state.chart.symbol.source.toUpperCase()}:${state.chart.symbol.ticker}`,
  );
  url.hash = `${SHARE_HASH_PARAM}=${encoded}`;
  return url.toString();
}

export function validateShareState(input: unknown): ShareValidationResult {
  if (!isRecord(input)) return fail(["share.rootInvalid"]);
  if (input.version !== SHARE_STATE_VERSION) return fail(["share.unsupportedVersion"]);
  try {
    return validateCompactPayload(encodeCompactState(input as unknown as ShareState));
  } catch {
    return fail(["share.rootInvalid"]);
  }
}
