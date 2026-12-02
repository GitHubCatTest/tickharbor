import { screenerMetricValue } from "./screener-derived";
import type {
  ScreenerAdvancedFilterState,
  ScreenerFilterPreset,
  ScreenerFilterState,
  ScreenerNumericFilterField,
  ScreenerNumericFilterOperator,
  ScreenerNumericFilterRule,
  ScreenerTicker,
} from "./types";

export const SCREENER_NUMERIC_FILTER_FIELDS: readonly ScreenerNumericFilterField[] = [
  "price",
  "change",
  "changeAbs",
  "volume",
  "volumeValue",
  "high",
  "low",
  "rangePercent",
  "distanceFromHigh",
  "distanceFromLow",
  "volatilityProxy",
];

export const SCREENER_NUMERIC_FILTER_OPERATORS: readonly ScreenerNumericFilterOperator[] = [
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
  "topN",
  "bottomN",
];

const RANKABLE_FIELDS = new Set<ScreenerNumericFilterField>([
  "change",
  "changeAbs",
  "volume",
  "volumeValue",
  "rangePercent",
  "distanceFromHigh",
  "distanceFromLow",
  "volatilityProxy",
]);

const MAX_NUMERIC_RULES = 12;
const MAX_PRESETS = 24;
const MAX_RANK_COUNT = 1_000;
export const SCREENER_FILTER_SERIALIZATION_PREFIX = "thsf1.";

export function supportsScreenerRankOperators(
  field: ScreenerNumericFilterField,
): boolean {
  return RANKABLE_FIELDS.has(field);
}

export function createDefaultScreenerAdvancedFilters(): ScreenerAdvancedFilterState {
  return {
    numericRules: [],
    includeText: "",
    excludeText: "",
    sources: [],
    exchanges: [],
  };
}

export function createDefaultScreenerFilterState(): ScreenerFilterState {
  return {
    query: "",
    source: "all",
    advanced: createDefaultScreenerAdvancedFilters(),
  };
}

export function createScreenerNumericFilterRule(
  id: string,
  field: ScreenerNumericFilterField = "change",
): ScreenerNumericFilterRule {
  return {
    id,
    field,
    operator: "gte",
    enabled: true,
    value: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function finiteNumber(value: unknown): number | null {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeStringList(value: unknown, lowercase: boolean, maxLength: number): string[] {
  const rawItems = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of rawItems) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().slice(0, maxLength);
    if (!cleaned) continue;
    const normalized = lowercase ? cleaned.toLowerCase() : cleaned;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }
  return output;
}

function normalizeNumericRule(
  input: unknown,
  index: number,
): ScreenerNumericFilterRule | null {
  if (!isRecord(input)) return null;
  const field = SCREENER_NUMERIC_FILTER_FIELDS.find((candidate) => candidate === input.field);
  const operator = SCREENER_NUMERIC_FILTER_OPERATORS.find(
    (candidate) => candidate === input.operator,
  );
  if (!field || !operator) return null;
  if (
    (operator === "topN" || operator === "bottomN") &&
    !supportsScreenerRankOperators(field)
  ) {
    return null;
  }

  const base: ScreenerNumericFilterRule = {
    id: cleanText(input.id, 64) || `rule-${index + 1}`,
    field,
    operator,
    enabled: input.enabled !== false,
  };

  if (operator === "between") {
    const first = finiteNumber(input.min);
    const second = finiteNumber(input.max);
    if (first == null || second == null) return null;
    base.min = Math.min(first, second);
    base.max = Math.max(first, second);
  } else if (operator === "topN" || operator === "bottomN") {
    const count = finiteNumber(input.count);
    if (count == null) return null;
    base.count = Math.max(1, Math.min(MAX_RANK_COUNT, Math.floor(count)));
  } else {
    const value = finiteNumber(input.value);
    if (value == null) return null;
    base.value = value;
  }
  return base;
}

export function normalizeScreenerAdvancedFilters(input: unknown): ScreenerAdvancedFilterState {
  if (!isRecord(input)) return createDefaultScreenerAdvancedFilters();
  const numericRules = (Array.isArray(input.numericRules) ? input.numericRules : [])
    .slice(0, MAX_NUMERIC_RULES)
    .map((rule, index) => normalizeNumericRule(rule, index))
    .filter((rule): rule is ScreenerNumericFilterRule => rule != null);

  return {
    numericRules,
    includeText: cleanText(input.includeText, 120),
    excludeText: cleanText(input.excludeText, 120),
    sources: normalizeStringList(input.sources, true, 32),
    exchanges: normalizeStringList(input.exchanges, true, 48),
  };
}

export function normalizeScreenerFilterState(input: unknown): ScreenerFilterState {
  if (!isRecord(input)) return createDefaultScreenerFilterState();
  const source = cleanText(input.source, 32).toLowerCase() || "all";
  return {
    query: cleanText(input.query, 120),
    source,
    advanced: normalizeScreenerAdvancedFilters(input.advanced),
  };
}

const BASE64_URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64_URL_ALPHABET[first >> 2];
    output += BASE64_URL_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    if (second !== undefined) {
      output += BASE64_URL_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    }
    if (third !== undefined) {
      output += BASE64_URL_ALPHABET[third & 0x3f];
    }
  }
  return output;
}

function decodeBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) return null;
  const bytes: number[] = [];
  let bitBuffer = 0;
  let bitLength = 0;

  for (const character of encoded) {
    const value = BASE64_URL_ALPHABET.indexOf(character);
    if (value < 0) return null;
    bitBuffer = (bitBuffer << 6) | value;
    bitLength += 6;
    if (bitLength >= 8) {
      bitLength -= 8;
      bytes.push((bitBuffer >> bitLength) & 0xff);
      bitBuffer &= (1 << bitLength) - 1;
    }
  }

  // Reject non-canonical trailing bits so one serialized state cannot have
  // several visually different encodings.
  if (bitLength > 0 && bitBuffer !== 0) return null;

  try {
    return new TextDecoder().decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

export function serializeScreenerFilterState(input: unknown): string {
  const state = normalizeScreenerFilterState(input);
  return `${SCREENER_FILTER_SERIALIZATION_PREFIX}${encodeBase64Url(
    JSON.stringify({ version: 1, state }),
  )}`;
}

export function deserializeScreenerFilterState(serialized: string): ScreenerFilterState | null {
  const trimmed = serialized.trim();
  if (!trimmed.startsWith(SCREENER_FILTER_SERIALIZATION_PREFIX)) return null;
  const json = decodeBase64Url(trimmed.slice(SCREENER_FILTER_SERIALIZATION_PREFIX.length));
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.state)) return null;
    return normalizeScreenerFilterState(parsed.state);
  } catch {
    return null;
  }
}

function rowMatchesText(row: ScreenerTicker, text: string): boolean {
  const query = text.trim().toLowerCase();
  if (!query) return true;
  const compactQuery = query.replace(/[-_/\s]/g, "");
  const ticker = row.ticker.toLowerCase();
  const compactTicker = ticker.replace(/[-_/\s]/g, "");
  return (
    ticker.includes(query) ||
    compactTicker.includes(compactQuery) ||
    row.name.toLowerCase().includes(query) ||
    row.exchange.toLowerCase().includes(query) ||
    row.source.toLowerCase().includes(query)
  );
}

function validComparisonRule(rule: ScreenerNumericFilterRule): boolean {
  if (!rule.enabled) return false;
  if (rule.operator === "between") {
    return Number.isFinite(rule.min) && Number.isFinite(rule.max);
  }
  if (rule.operator === "topN" || rule.operator === "bottomN") {
    return (
      supportsScreenerRankOperators(rule.field) &&
      Number.isFinite(rule.count) &&
      (rule.count ?? 0) >= 1
    );
  }
  return Number.isFinite(rule.value);
}

function comparisonPasses(
  row: ScreenerTicker,
  rule: ScreenerNumericFilterRule,
): boolean {
  const value = screenerMetricValue(row, rule.field);
  if (value == null) return false;
  switch (rule.operator) {
    case "gt":
      return value > (rule.value as number);
    case "gte":
      return value >= (rule.value as number);
    case "lt":
      return value < (rule.value as number);
    case "lte":
      return value <= (rule.value as number);
    case "between": {
      const min = Math.min(rule.min as number, rule.max as number);
      const max = Math.max(rule.min as number, rule.max as number);
      return value >= min && value <= max;
    }
    case "topN":
    case "bottomN":
      return true;
  }
}

function rankedRowIds(
  rows: readonly ScreenerTicker[],
  rule: ScreenerNumericFilterRule,
): Set<string> {
  const descending = rule.operator === "topN";
  const count = Math.max(1, Math.floor(rule.count ?? 1));
  const ranked = rows
    .map((row) => ({ row, value: screenerMetricValue(row, rule.field) }))
    .filter((entry): entry is { row: ScreenerTicker; value: number } => entry.value != null)
    .sort((a, b) => {
      const result = descending ? b.value - a.value : a.value - b.value;
      return result || a.row.id.localeCompare(b.row.id);
    })
    .slice(0, count);
  return new Set(ranked.map((entry) => entry.row.id));
}

/**
 * Applies qualitative filters first, then row-local numeric predicates. Ranked
 * top/bottom rules are evaluated against that shared intermediate universe and
 * intersected, so their result does not depend on rule ordering.
 */
export function applyAdvancedScreenerFilters(
  rows: readonly ScreenerTicker[],
  input: unknown,
): ScreenerTicker[] {
  const filters = normalizeScreenerAdvancedFilters(input);
  const sources = new Set(filters.sources);
  const exchanges = filters.exchanges;

  const qualitative = rows.filter((row) => {
    if (sources.size > 0 && !sources.has(row.source.toLowerCase())) return false;
    if (
      exchanges.length > 0 &&
      !exchanges.some((fragment) => row.exchange.toLowerCase().includes(fragment))
    ) {
      return false;
    }
    if (filters.includeText && !rowMatchesText(row, filters.includeText)) return false;
    if (filters.excludeText && rowMatchesText(row, filters.excludeText)) return false;
    return true;
  });

  const activeRules = filters.numericRules.filter(validComparisonRule);
  const rowLocalRules = activeRules.filter(
    (rule) => rule.operator !== "topN" && rule.operator !== "bottomN",
  );
  const rankRules = activeRules.filter(
    (rule) => rule.operator === "topN" || rule.operator === "bottomN",
  );

  const filtered = rowLocalRules.length === 0
    ? qualitative
    : qualitative.filter((row) =>
        rowLocalRules.every((rule) => comparisonPasses(row, rule)),
      );

  if (rankRules.length === 0) return filtered;
  let allowedIds: Set<string> | null = null;
  for (const rule of rankRules) {
    const ids = rankedRowIds(filtered, rule);
    if (allowedIds == null) {
      allowedIds = ids;
    } else {
      const intersection = new Set<string>();
      allowedIds.forEach((id) => {
        if (ids.has(id)) intersection.add(id);
      });
      allowedIds = intersection;
    }
  }
  return filtered.filter((row) => allowedIds?.has(row.id) ?? true);
}

export function countActiveAdvancedScreenerFilters(input: unknown): number {
  const filters = normalizeScreenerAdvancedFilters(input);
  return (
    filters.numericRules.filter(validComparisonRule).length +
    (filters.includeText ? 1 : 0) +
    (filters.excludeText ? 1 : 0) +
    filters.sources.length +
    filters.exchanges.length
  );
}

export function normalizeScreenerFilterPresets(input: unknown): ScreenerFilterPreset[] {
  if (!Array.isArray(input)) return [];
  const presets: ScreenerFilterPreset[] = [];
  const usedNames = new Set<string>();
  for (const item of input.slice(0, MAX_PRESETS)) {
    if (!isRecord(item) || !isRecord(item.state)) continue;
    const name = cleanText(item.name, 48);
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (usedNames.has(nameKey)) continue;
    usedNames.add(nameKey);
    presets.push({
      id: cleanText(item.id, 64) || `preset-${presets.length + 1}`,
      name,
      state: normalizeScreenerFilterState(item.state),
      updatedAt: finiteNumber(item.updatedAt) ?? 0,
    });
  }
  return presets;
}
