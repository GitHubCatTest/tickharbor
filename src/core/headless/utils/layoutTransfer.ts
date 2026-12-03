import {
  STATE_VERSION,
  type ChartLayoutState,
  type LayoutEntry,
} from "../provider/layouts";
import { normalizeCompareSeriesSnapshot } from "./compareState";
import type { CompareSeriesSnapshot } from "./compareState";

export const LAYOUT_EXPORT_KIND = "tickharbor/chart-layout";
export const LAYOUT_EXPORT_SCHEMA_VERSION = 1;
export const MAX_LAYOUT_FILE_BYTES = 512 * 1024;
export const MAX_LAYOUT_NAME_CHARS = 120;
export const MAX_LAYOUT_SYMBOL_CHARS = 64;
export const MAX_LAYOUT_PERIOD_CHARS = 32;
export const MAX_LAYOUT_INDICATORS = 100;
export const MAX_LAYOUT_DRAWINGS = 200;
export const MAX_LAYOUT_CALC_PARAMS = 50;
export const MAX_LAYOUT_POINTS_PER_DRAWING = 5_000;
export const MAX_LAYOUT_JSON_DEPTH = 12;
export const MAX_LAYOUT_JSON_NODES = 50_000;
export const MAX_LAYOUT_OBJECT_KEYS = 100;
export const MAX_LAYOUT_ARRAY_ITEMS = 5_000;
export const MAX_LAYOUT_STRING_CHARS = 10_000;

const MAX_VALIDATION_ERRORS = 10;
const CONTROLLED_ROOT_KEYS = ["kind", "schemaVersion", "layout"];
const CONTROLLED_LAYOUT_KEYS = ["name", "state"];
const CONTROLLED_STATE_KEYS = ["version", "meta", "indicators", "drawings", "compareSeries"];
const CONTROLLED_META_KEYS = ["symbol", "period", "timestamp", "lastModified"];
const CONTROLLED_INDICATOR_KEYS = [
  "paneId",
  "name",
  "calcParams",
  "visible",
  "styles",
  "yAxisId",
];
const CONTROLLED_DRAWING_KEYS = [
  "name",
  "points",
  "styles",
  "extendData",
  "lock",
  "visible",
  "mode",
  "paneId",
  "zLevel",
];

const VALID_OVERLAY_MODES = new Set(["normal", "weak_magnet", "strong_magnet"]);
const FORBIDDEN_JSON_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const SENSITIVE_KEY_PARTS = [
  "apikey",
  "secret",
  "token",
  "password",
  "passwd",
  "pwd",
  "privatekey",
  "secretkey",
  "accesskey",
  "encryptionkey",
  "clientsecret",
  "authorization",
  "authentication",
  "credential",
  "credentials",
  "cookie",
  "sessionid",
  "bearer",
  "jwt",
];
const SENSITIVE_EXACT_KEYS = new Set(["auth", "session", "accesstoken", "refreshtoken"]);

export interface PortableChartLayout {
  name: string;
  state: ChartLayoutState;
}

export interface LayoutExportPayload {
  kind: typeof LAYOUT_EXPORT_KIND;
  schemaVersion: typeof LAYOUT_EXPORT_SCHEMA_VERSION;
  layout: PortableChartLayout;
}

export type LayoutImportParseResult =
  | { ok: true; layout: PortableChartLayout }
  | { ok: false; errors: string[] };

export type LayoutExportSerializationResult =
  | { ok: true; json: string; warnings: string[] }
  | { ok: false; errors: string[] };

interface ValidationBudget {
  nodes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function formatByteLimit(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

function addError(errors: string[], message: string): void {
  if (errors.length < MAX_VALIDATION_ERRORS) errors.push(message);
}

function validateAllowedKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
  path: string,
  errors: string[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowedKeys.includes(key)) {
      addError(errors, `${path} contains unsupported field "${key}".`);
    }
  }
}

function normalizedKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizedKey(key);
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

function isUnsafeKey(key: string): boolean {
  return FORBIDDEN_JSON_KEYS.has(key) || isSensitiveKey(key);
}

function validateBoundedString(
  value: unknown,
  path: string,
  maxChars: number,
  required: boolean,
  errors: string[],
): string | null {
  if (typeof value !== "string") {
    addError(errors, `${path} must be a string.`);
    return null;
  }
  const normalized = value.trim();
  if (required && normalized.length === 0) {
    addError(errors, `${path} must not be empty.`);
    return null;
  }
  if (normalized.length > maxChars) {
    addError(errors, `${path} is too long (maximum ${maxChars} characters).`);
    return null;
  }
  return normalized;
}

function validateTimestamp(
  value: unknown,
  path: string,
  errors: string[],
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    addError(errors, `${path} must be a non-negative finite timestamp.`);
    return null;
  }
  return value;
}

function validateJsonValue(
  value: unknown,
  path: string,
  depth: number,
  errors: string[],
  budget: ValidationBudget,
): void {
  if (errors.length >= MAX_VALIDATION_ERRORS) return;

  budget.nodes += 1;
  if (budget.nodes > MAX_LAYOUT_JSON_NODES) {
    addError(
      errors,
      `Layout is too complex (maximum ${MAX_LAYOUT_JSON_NODES} JSON values).`,
    );
    return;
  }
  if (depth > MAX_LAYOUT_JSON_DEPTH) {
    addError(
      errors,
      `${path} is nested too deeply (maximum depth ${MAX_LAYOUT_JSON_DEPTH}).`,
    );
    return;
  }

  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      addError(errors, `${path} must be a finite number.`);
    }
    return;
  }
  if (typeof value === "string") {
    if (value.length > MAX_LAYOUT_STRING_CHARS) {
      addError(
        errors,
        `${path} is too long (maximum ${MAX_LAYOUT_STRING_CHARS} characters).`,
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_LAYOUT_ARRAY_ITEMS) {
      addError(
        errors,
        `${path} has too many items (maximum ${MAX_LAYOUT_ARRAY_ITEMS}).`,
      );
      return;
    }
    for (let index = 0; index < value.length; index++) {
      validateJsonValue(value[index], `${path}[${index}]`, depth + 1, errors, budget);
    }
    return;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > MAX_LAYOUT_OBJECT_KEYS) {
      addError(
        errors,
        `${path} has too many fields (maximum ${MAX_LAYOUT_OBJECT_KEYS}).`,
      );
      return;
    }
    for (const key of keys) {
      if (FORBIDDEN_JSON_KEYS.has(key)) {
        addError(errors, `${path} contains unsafe field "${key}".`);
        continue;
      }
      if (isSensitiveKey(key)) {
        addError(
          errors,
          `${path} contains credential-like field "${key}"; remove secrets before importing.`,
        );
        continue;
      }
      validateJsonValue(value[key], `${path}.${key}`, depth + 1, errors, budget);
    }
    return;
  }

  addError(errors, `${path} contains a value that is not valid JSON data.`);
}

function validateIndicators(
  value: unknown,
  errors: string[],
  budget: ValidationBudget,
): void {
  if (!Array.isArray(value)) {
    addError(errors, "state.indicators must be an array.");
    return;
  }
  if (value.length > MAX_LAYOUT_INDICATORS) {
    addError(
      errors,
      `state.indicators has too many entries (maximum ${MAX_LAYOUT_INDICATORS}).`,
    );
    return;
  }

  value.forEach((indicator, index) => {
    const path = `state.indicators[${index}]`;
    if (!isRecord(indicator)) {
      addError(errors, `${path} must be an object.`);
      return;
    }
    validateAllowedKeys(indicator, CONTROLLED_INDICATOR_KEYS, path, errors);
    validateBoundedString(indicator.paneId, `${path}.paneId`, 128, true, errors);
    validateBoundedString(indicator.name, `${path}.name`, 128, true, errors);

    if (!Array.isArray(indicator.calcParams)) {
      addError(errors, `${path}.calcParams must be an array.`);
    } else {
      if (indicator.calcParams.length > MAX_LAYOUT_CALC_PARAMS) {
        addError(
          errors,
          `${path}.calcParams has too many entries (maximum ${MAX_LAYOUT_CALC_PARAMS}).`,
        );
      } else {
        validateJsonValue(
          indicator.calcParams,
          `${path}.calcParams`,
          0,
          errors,
          budget,
        );
      }
    }

    if (typeof indicator.visible !== "boolean") {
      addError(errors, `${path}.visible must be a boolean.`);
    }
    if ("styles" in indicator && indicator.styles !== undefined) {
      if (!isRecord(indicator.styles)) {
        addError(errors, `${path}.styles must be an object when present.`);
      } else {
        validateJsonValue(indicator.styles, `${path}.styles`, 0, errors, budget);
      }
    }
    if ("yAxisId" in indicator && indicator.yAxisId !== undefined) {
      validateBoundedString(indicator.yAxisId, `${path}.yAxisId`, 128, true, errors);
    }
  });
}

function validateDrawings(
  value: unknown,
  errors: string[],
  budget: ValidationBudget,
): void {
  if (!Array.isArray(value)) {
    addError(errors, "state.drawings must be an array.");
    return;
  }
  if (value.length > MAX_LAYOUT_DRAWINGS) {
    addError(
      errors,
      `state.drawings has too many entries (maximum ${MAX_LAYOUT_DRAWINGS}).`,
    );
    return;
  }

  value.forEach((drawing, index) => {
    const path = `state.drawings[${index}]`;
    if (!isRecord(drawing)) {
      addError(errors, `${path} must be an object.`);
      return;
    }
    validateAllowedKeys(drawing, CONTROLLED_DRAWING_KEYS, path, errors);
    validateBoundedString(drawing.name, `${path}.name`, 128, true, errors);

    if (!Array.isArray(drawing.points)) {
      addError(errors, `${path}.points must be an array.`);
    } else {
      if (drawing.points.length > MAX_LAYOUT_POINTS_PER_DRAWING) {
        addError(
          errors,
          `${path}.points has too many points (maximum ${MAX_LAYOUT_POINTS_PER_DRAWING}).`,
        );
      } else {
        validateJsonValue(drawing.points, `${path}.points`, 0, errors, budget);
        drawing.points.forEach((point, pointIndex) => {
          if (!isRecord(point)) {
            addError(errors, `${path}.points[${pointIndex}] must be an object.`);
          }
        });
      }
    }

    if ("styles" in drawing && drawing.styles !== undefined) {
      if (!isRecord(drawing.styles)) {
        addError(errors, `${path}.styles must be an object when present.`);
      } else {
        validateJsonValue(drawing.styles, `${path}.styles`, 0, errors, budget);
      }
    }
    if ("extendData" in drawing && drawing.extendData !== undefined) {
      validateJsonValue(
        drawing.extendData,
        `${path}.extendData`,
        0,
        errors,
        budget,
      );
    }
    if ("lock" in drawing && drawing.lock !== undefined && typeof drawing.lock !== "boolean") {
      addError(errors, `${path}.lock must be a boolean when present.`);
    }
    if (
      "visible" in drawing &&
      drawing.visible !== undefined &&
      typeof drawing.visible !== "boolean"
    ) {
      addError(errors, `${path}.visible must be a boolean when present.`);
    }
    if ("mode" in drawing && drawing.mode !== undefined) {
      const mode = validateBoundedString(drawing.mode, `${path}.mode`, 64, true, errors);
      if (mode !== null && !VALID_OVERLAY_MODES.has(mode)) {
        addError(errors, `${path}.mode must be a supported overlay mode.`);
      }
    }
    // paneId/zLevel are optional backward-compatible additions: layouts saved
    // before they were serialized omit them and restore with the klinecharts
    // defaults (candle pane, zLevel 0).
    if ("paneId" in drawing && drawing.paneId !== undefined) {
      validateBoundedString(drawing.paneId, `${path}.paneId`, 128, true, errors);
    }
    if ("zLevel" in drawing && drawing.zLevel !== undefined) {
      if (
        typeof drawing.zLevel !== "number" ||
        !Number.isFinite(drawing.zLevel) ||
        Math.abs(drawing.zLevel) > 1_000_000
      ) {
        addError(errors, `${path}.zLevel must be a finite number within ±1000000.`);
      }
    }
  });
}

export function parseLayoutImport(text: string): LayoutImportParseResult {
  const errors: string[] = [];
  if (typeof text !== "string" || text.trim().length === 0) {
    return { ok: false, errors: ["Layout JSON is empty."] };
  }
  if (
    text.length > MAX_LAYOUT_FILE_BYTES ||
    utf8ByteLength(text) > MAX_LAYOUT_FILE_BYTES
  ) {
    return {
      ok: false,
      errors: [
        `Layout JSON is too large (maximum ${formatByteLimit(MAX_LAYOUT_FILE_BYTES)}).`,
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [`Layout file is not valid JSON: ${detail}`] };
  }

  if (!isRecord(parsed)) {
    return { ok: false, errors: ["Layout JSON must be an object."] };
  }
  validateAllowedKeys(parsed, CONTROLLED_ROOT_KEYS, "Layout file", errors);

  if (parsed.kind !== LAYOUT_EXPORT_KIND) {
    addError(
      errors,
      `Layout file kind must be "${LAYOUT_EXPORT_KIND}".`,
    );
  }
  if (parsed.schemaVersion !== LAYOUT_EXPORT_SCHEMA_VERSION) {
    addError(
      errors,
      `Unsupported layout schema version; expected ${LAYOUT_EXPORT_SCHEMA_VERSION}.`,
    );
  }

  let layoutName: string | null = null;
  let metaSymbol: string | null = null;
  let metaPeriod: string | null = null;
  let metaTimestamp: number | null = null;
  let metaLastModified: number | null = null;
  let indicatorsValue: unknown;
  let drawingsValue: unknown;
  let compareSeriesValue: CompareSeriesSnapshot | undefined;
  const budget: ValidationBudget = { nodes: 0 };

  if (!isRecord(parsed.layout)) {
    addError(errors, "layout must be an object.");
  } else {
    validateAllowedKeys(parsed.layout, CONTROLLED_LAYOUT_KEYS, "layout", errors);
    layoutName = validateBoundedString(
      parsed.layout.name,
      "layout.name",
      MAX_LAYOUT_NAME_CHARS,
      true,
      errors,
    );

    const stateValue = parsed.layout.state;
    if (!isRecord(stateValue)) {
      addError(errors, "layout.state must be an object.");
    } else {
      validateAllowedKeys(stateValue, CONTROLLED_STATE_KEYS, "layout.state", errors);
      if (stateValue.version !== STATE_VERSION) {
        addError(
          errors,
          `layout.state.version must be "${STATE_VERSION}" for this version of TickHarbor.`,
        );
      }

      if (!isRecord(stateValue.meta)) {
        addError(errors, "layout.state.meta must be an object.");
      } else {
        validateAllowedKeys(stateValue.meta, CONTROLLED_META_KEYS, "layout.state.meta", errors);
        metaSymbol = validateBoundedString(
          stateValue.meta.symbol,
          "layout.state.meta.symbol",
          MAX_LAYOUT_SYMBOL_CHARS,
          false,
          errors,
        );
        metaPeriod = validateBoundedString(
          stateValue.meta.period,
          "layout.state.meta.period",
          MAX_LAYOUT_PERIOD_CHARS,
          false,
          errors,
        );
        metaTimestamp = validateTimestamp(
          stateValue.meta.timestamp,
          "layout.state.meta.timestamp",
          errors,
        );
        metaLastModified = validateTimestamp(
          stateValue.meta.lastModified,
          "layout.state.meta.lastModified",
          errors,
        );
      }

      indicatorsValue = stateValue.indicators;
      drawingsValue = stateValue.drawings;
      validateIndicators(indicatorsValue, errors, budget);
      validateDrawings(drawingsValue, errors, budget);
      if (stateValue.compareSeries !== undefined) {
        const normalizedCompare = normalizeCompareSeriesSnapshot(stateValue.compareSeries);
        if (!normalizedCompare) {
          addError(errors, "layout.state.compareSeries must be a valid compare-series snapshot.");
        } else {
          compareSeriesValue = normalizedCompare;
        }
      }
    }
  }

  if (
    errors.length > 0 ||
    layoutName === null ||
    metaSymbol === null ||
    metaPeriod === null ||
    metaTimestamp === null ||
    metaLastModified === null ||
    !Array.isArray(indicatorsValue) ||
    !Array.isArray(drawingsValue)
  ) {
    return {
      ok: false,
      errors: errors.length > 0 ? errors : ["Layout JSON failed validation."],
    };
  }

  return {
    ok: true,
    layout: {
      name: layoutName,
      state: {
        version: STATE_VERSION,
        meta: {
          symbol: metaSymbol,
          period: metaPeriod,
          timestamp: metaTimestamp,
          lastModified: metaLastModified,
        },
        indicators: indicatorsValue as ChartLayoutState["indicators"],
        drawings: drawingsValue as ChartLayoutState["drawings"],
        ...(compareSeriesValue ? { compareSeries: compareSeriesValue } : {}),
      },
    },
  };
}

export function serializeLayoutEntry(
  entry: Pick<LayoutEntry, "name" | "state">,
): LayoutExportSerializationResult {
  const payload: LayoutExportPayload = {
    kind: LAYOUT_EXPORT_KIND,
    schemaVersion: LAYOUT_EXPORT_SCHEMA_VERSION,
    layout: {
      name: entry.name,
      state: entry.state,
    },
  };

  let omittedUnsafeKeys = false;
  let json: string;
  try {
    json = JSON.stringify(
      payload,
      (key, value) => {
        if (key && isUnsafeKey(key)) {
          omittedUnsafeKeys = true;
          return undefined;
        }
        return value;
      },
      2,
    );
  } catch {
    return {
      ok: false,
      errors: ["Layout could not be serialized as JSON."],
    };
  }

  if (
    json.length > MAX_LAYOUT_FILE_BYTES ||
    utf8ByteLength(json) > MAX_LAYOUT_FILE_BYTES
  ) {
    return {
      ok: false,
      errors: [
        `Layout export is too large (maximum ${formatByteLimit(MAX_LAYOUT_FILE_BYTES)}).`,
      ],
    };
  }

  const validation = parseLayoutImport(json);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }

  return {
    ok: true,
    json,
    warnings: omittedUnsafeKeys
      ? ["Credential-like or unsafe fields were omitted from the exported layout."]
      : [],
  };
}

export function validateLayoutImportFile(
  file: Pick<File, "name" | "size">,
): string | null {
  if (!/\.json$/i.test(file.name)) {
    return "Import a .json layout file.";
  }
  if (file.size <= 0) {
    return "The selected layout file is empty.";
  }
  if (file.size > MAX_LAYOUT_FILE_BYTES) {
    return `The selected layout file is too large (maximum ${formatByteLimit(MAX_LAYOUT_FILE_BYTES)}).`;
  }
  return null;
}

export function sanitizeLayoutFileBaseName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/\.json$/i, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 64)
    .replace(/[._-]+$/, "");
  return cleaned || "chart-layout";
}
