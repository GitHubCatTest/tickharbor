import { DEFAULT_PERIODS } from "@/core/headless/data/periods";
import { CANDLE_TYPES } from "@/core/headless/data/candle-types";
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

export const SHARE_STATE_VERSION = 1;
export const SHARE_HASH_PARAM = "s";
export const MAX_SHARE_ENCODED_CHARS = 8_000;

const MAX_INDICATORS = 100;
const MAX_INDICATOR_NAME_CHARS = 80;
const MAX_INDICATOR_PARAMS = 100;
const MAX_CALC_PARAMS = 50;
const MAX_SHARE_CELLS = 6;
const MAX_TICKER_CHARS = 64;
const MAX_SOURCE_CHARS = 32;
const SOURCE_PATTERN = /^[a-z0-9_-]{1,32}$/;
const TICKER_PATTERN = /^[\p{L}\p{N}._:/-]{1,64}$/u;
const SYNC_ORDER = ["crosshair", "range", "zoom", "symbol", "interval"] as const;
const WORKSPACE_CELL_IDS = new Set(
  WORKSPACE_LAYOUTS.flatMap((layout) => layout.cellIds),
);

export interface ShareChartState {
  symbol: { source: string; ticker: string };
  period: string;
  chartType: string;
  chartTypeConfigs: AdvancedChartTypeConfigs;
  indicators: PersistedChartIndicators;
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
  if (!isRecord(input) || !hasOnlyKeys(input, ["v", "c", "i", "cc", "w"])) {
    return fail(["share.rootInvalid"]);
  }
  if (input.v !== SHARE_STATE_VERSION) return fail(["share.unsupportedVersion"]);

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

  return pass({
    version: SHARE_STATE_VERSION,
    chart: {
      symbol: { source, ticker },
      period,
      chartType,
      chartTypeConfigs,
      indicators: { main, sub, params },
    },
    ...(workspace ? { workspace } : {}),
  });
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
  return bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(encodeCompactState(state))),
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
