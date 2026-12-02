import {
  MAX_PRESET_NAME_LENGTH,
  MAX_PRESETS_PER_IMPORT,
  MAX_PRESETS_PER_SCOPE,
  isPlainObject,
  parseJsonWithLimits,
  validateDrawingPresetStyle,
  validateIndicatorCalcParams,
  validateIndicatorStyleObject,
  validatePresetName,
  type ValidationResult,
} from "./validation";
import { getIndicatorParamSchema, hasIndicatorParamSchema } from "./indicator-schema";
import {
  PRESET_FORMAT,
  PRESET_FORMAT_VERSION,
  type ChartPreset,
  type DrawingPreset,
  type IndicatorPreset,
  type NewPresetPayload,
  type PresetKind,
} from "./types";

function pass<T>(value: T, warnings: string[] = []): ValidationResult<T> {
  return { ok: true, value, warnings };
}

function fail<T>(errors: string[], warnings: string[] = []): ValidationResult<T> {
  return { ok: false, errors, warnings };
}

function validDateString(value: unknown): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validateOptionalImportId(value: unknown): boolean {
  return value === undefined || (typeof value === "string" && value.length > 0 && value.length <= 128);
}

function validateUnknownKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): string[] {
  const allowedKeys = new Set(allowed);
  return Object.keys(input)
    .filter((key) => !allowedKeys.has(key))
    .map((key) => `unknown-preset-key:${key}`);
}

/** Validate one untrusted preset entry. Imported ids are validated if present but never trusted. */
export function validatePresetImportEntry(input: unknown): ValidationResult<NewPresetPayload> {
  if (!isPlainObject(input)) return fail(["invalid-preset-entry"]);
  const kind = input.kind;
  if (kind !== "drawing" && kind !== "indicator") return fail(["invalid-preset-kind"]);
  if (!validDateString(input.createdAt) || !validDateString(input.updatedAt)) {
    return fail(["invalid-preset-timestamp"]);
  }
  if (!validateOptionalImportId(input.id)) return fail(["invalid-preset-id"]);
  const nameResult = validatePresetName(input.name);
  if (!nameResult.ok) return fail(nameResult.errors, nameResult.warnings);

  if (kind === "drawing") {
    const unknown = validateUnknownKeys(input, ["id", "kind", "name", "createdAt", "updatedAt", "style"]);
    if (unknown.length > 0) return fail(unknown);
    const style = validateDrawingPresetStyle(input.style);
    if (!style.ok) return fail(style.errors, style.warnings);
    return pass({ kind, name: nameResult.value, style: style.value }, style.warnings);
  }

  const unknown = validateUnknownKeys(input, [
    "id",
    "kind",
    "name",
    "createdAt",
    "updatedAt",
    "indicator",
    "calcParams",
    "styles",
  ]);
  if (unknown.length > 0) return fail(unknown);
  if (typeof input.indicator !== "string" || !input.indicator.trim() || input.indicator.length > 80) {
    return fail(["invalid-indicator-name"]);
  }
  const indicator = input.indicator.trim();
  if (!hasIndicatorParamSchema(indicator)) return fail([`unknown-indicator-schema:${indicator}`]);
  const schema = getIndicatorParamSchema(indicator);
  const params = validateIndicatorCalcParams(input.calcParams, schema);
  if (!params.ok) return fail(params.errors, params.warnings);
  const styles = validateIndicatorStyleObject(input.styles);
  if (!styles.ok) return fail(styles.errors, styles.warnings);
  return pass(
    {
      kind,
      name: nameResult.value,
      indicator,
      calcParams: params.value,
      ...(styles.value ? { styles: styles.value } : {}),
    },
    [...params.warnings, ...styles.warnings],
  );
}

export interface ParsedPresetExport {
  presets: NewPresetPayload[];
}

/** Parse the strict TickHarbor preset export envelope. */
export function parsePresetExportJson(text: unknown): ValidationResult<ParsedPresetExport> {
  const parsed = parseJsonWithLimits(text);
  if (!parsed.ok) return fail(parsed.errors, parsed.warnings);
  if (!isPlainObject(parsed.value)) return fail(["invalid-preset-file"]);

  const unknown = validateUnknownKeys(parsed.value, ["format", "version", "exportedAt", "presets"]);
  if (unknown.length > 0) return fail(unknown);
  if (parsed.value.format !== PRESET_FORMAT) return fail(["invalid-preset-format"]);
  if (parsed.value.version !== PRESET_FORMAT_VERSION) return fail(["unsupported-preset-version"]);
  if (parsed.value.exportedAt !== undefined && !validDateString(parsed.value.exportedAt)) {
    return fail(["invalid-export-date"]);
  }
  if (!Array.isArray(parsed.value.presets)) return fail(["invalid-preset-list"]);
  if (parsed.value.presets.length > MAX_PRESETS_PER_IMPORT) return fail(["too-many-presets"]);

  const presets: NewPresetPayload[] = [];
  const warnings: string[] = [];
  for (let index = 0; index < parsed.value.presets.length; index += 1) {
    const result = validatePresetImportEntry(parsed.value.presets[index]);
    if (!result.ok) {
      return fail(result.errors.map((error) => `preset-${index}:${error}`), result.warnings);
    }
    presets.push(result.value);
    warnings.push(...result.warnings.map((warning) => `preset-${index}:${warning}`));
  }
  return pass({ presets }, [...new Set(warnings)]);
}

function scopeKeyForPayload(payload: NewPresetPayload): string {
  return payload.kind === "drawing" ? "drawing" : `indicator:${payload.indicator}`;
}

export function presetScopeKey(preset: ChartPreset): string {
  return preset.kind === "drawing" ? "drawing" : `indicator:${preset.indicator}`;
}

function takenNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** Make a case-insensitively unique display name while respecting the name length cap. */
export function makeUniquePresetName(baseName: string, takenNames: Iterable<string>): string {
  const taken = new Set([...takenNames].map(takenNameKey));
  if (!taken.has(takenNameKey(baseName))) return baseName;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` (${index})`;
    const stem = baseName.slice(0, MAX_PRESET_NAME_LENGTH - suffix.length).trimEnd();
    const candidate = `${stem}${suffix}`;
    if (!taken.has(takenNameKey(candidate))) return candidate;
  }
  return `${baseName.slice(0, MAX_PRESET_NAME_LENGTH - 4).trimEnd()} …`;
}

export interface InstantiateImportOptions {
  existing: ChartPreset[];
  now?: () => Date;
  createId?: () => string;
}

/**
 * Materialize validated import payloads with fresh ids/timestamps, scoped name
 * deduplication, and per-scope count enforcement.
 */
export function instantiateImportedPresets(
  payloads: NewPresetPayload[],
  options: InstantiateImportOptions,
): ValidationResult<ChartPreset[]> {
  const nowIso = (options.now?.() ?? new Date()).toISOString();
  const createId = options.createId ?? createPresetId;
  const existingIds = new Set(options.existing.map((preset) => preset.id));
  const scopedCounts = new Map<string, number>();
  const scopedNames = new Map<string, Set<string>>();
  for (const preset of options.existing) {
    const scope = presetScopeKey(preset);
    scopedCounts.set(scope, (scopedCounts.get(scope) ?? 0) + 1);
    if (!scopedNames.has(scope)) scopedNames.set(scope, new Set());
    scopedNames.get(scope)!.add(takenNameKey(preset.name));
  }

  const output: ChartPreset[] = [];
  for (const payload of payloads) {
    const scope = scopeKeyForPayload(payload);
    const nextCount = (scopedCounts.get(scope) ?? 0) + 1;
    if (nextCount > MAX_PRESETS_PER_SCOPE) return fail([`preset-scope-limit:${scope}`]);
    scopedCounts.set(scope, nextCount);

    if (!scopedNames.has(scope)) scopedNames.set(scope, new Set());
    const names = scopedNames.get(scope)!;
    const name = makeUniquePresetName(payload.name, names);
    names.add(takenNameKey(name));

    let id = createId();
    while (existingIds.has(id)) id = createId();
    existingIds.add(id);

    if (payload.kind === "drawing") {
      output.push({
        id,
        kind: "drawing",
        name,
        style: payload.style,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      output.push({
        id,
        kind: "indicator",
        name,
        indicator: payload.indicator,
        calcParams: [...payload.calcParams],
        ...(payload.styles ? { styles: payload.styles } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }
  return pass(output);
}

export function createPresetId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Serialize presets using the versioned interchange envelope accepted by parsePresetExportJson. */
export function createPresetExportJson(presets: ChartPreset[], now: Date = new Date()): string {
  const ordered = [...presets].sort((a, b) => {
    const kind = a.kind.localeCompare(b.kind);
    if (kind !== 0) return kind;
    const scope = presetScopeKey(a).localeCompare(presetScopeKey(b));
    if (scope !== 0) return scope;
    return a.name.localeCompare(b.name);
  });
  return JSON.stringify(
    {
      format: PRESET_FORMAT,
      version: PRESET_FORMAT_VERSION,
      exportedAt: now.toISOString(),
      presets: ordered.map((preset) => {
        if (preset.kind === "drawing") {
          return {
            id: preset.id,
            kind: preset.kind,
            name: preset.name,
            createdAt: preset.createdAt,
            updatedAt: preset.updatedAt,
            style: preset.style,
          } satisfies DrawingPreset;
        }
        return {
          id: preset.id,
          kind: preset.kind,
          name: preset.name,
          createdAt: preset.createdAt,
          updatedAt: preset.updatedAt,
          indicator: preset.indicator,
          calcParams: preset.calcParams,
          ...(preset.styles ? { styles: preset.styles } : {}),
        } satisfies IndicatorPreset;
      }),
    },
    null,
    2,
  );
}

export function sanitizeFilenamePart(input: string, fallback = "presets"): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

/** Build a safe per-indicator export filename; the indicator name is never used as a path segment verbatim. */
export function buildIndicatorPresetExportFilename(indicator: string, date: Date = new Date()): string {
  const day = Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
  return `tickharbor-indicator-${sanitizeFilenamePart(indicator, "indicator")}-presets-${day}.json`;
}

/** Build a filesystem-safe export filename with no user-controlled path segments. */
export function buildPresetExportFilename(kind: PresetKind | "all" = "all", date: Date = new Date()): string {
  const day = Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
  const scope = sanitizeFilenamePart(kind, "all");
  return `tickharbor-${scope}-presets-${day}.json`;
}
