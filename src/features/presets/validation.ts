import type {
  DrawingFillStyle,
  DrawingLineStyle,
  DrawingPresetStyle,
} from "./types";

export const MAX_PRESET_NAME_LENGTH = 80;
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_JSON_DEPTH = 8;
export const MAX_OBJECT_KEYS = 80;
export const MAX_ARRAY_LENGTH = 100;
export const MAX_STRING_LENGTH = 4096;
export const MAX_JSON_NODES = 4000;
export const MAX_PRESETS_PER_IMPORT = 100;
export const MAX_PRESETS_PER_SCOPE = 100;

export interface ValidationSuccess<T> {
  ok: true;
  value: T;
  warnings: string[];
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
  warnings: string[];
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

function pass<T>(value: T, warnings: string[] = []): ValidationSuccess<T> {
  return { ok: true, value, warnings };
}

function fail<T>(errors: string[], warnings: string[] = []): ValidationResult<T> {
  return { ok: false, errors, warnings };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export const PROTOTYPE_POLLUTION_KEYS = new Set(["__proto__", "prototype", "constructor"]);

const CREDENTIAL_WORDS = new Set([
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "apikey",
  "accesskey",
  "privatekey",
  "clientsecret",
  "authorization",
  "auth",
  "cookie",
  "session",
  "credential",
  "jwt",
  "bearer",
]);

const CREDENTIAL_WORD_PAIRS = new Set([
  "api_key",
  "access_key",
  "private_key",
  "client_secret",
  "refresh_token",
]);

/**
 * Detect credential-shaped keys across snake_case, kebab-case, dot.case, and
 * camelCase without treating ordinary keys like `author` or `color` as secrets.
 */
export function isCredentialKey(key: string): boolean {
  const normalized = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\-.\s]+/g, "_")
    .toLowerCase();
  const parts = normalized.split("_").filter(Boolean);
  if (parts.some((part) => CREDENTIAL_WORDS.has(part))) return true;
  for (let index = 0; index < parts.length - 1; index += 1) {
    if (CREDENTIAL_WORD_PAIRS.has(`${parts[index]}_${parts[index + 1]}`)) return true;
  }
  return false;
}

export interface JsonInspectOptions {
  maxDepth?: number;
  maxObjectKeys?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
  maxNodes?: number;
}

/** Validate shape, depth, size, and JSON-compatible leaf types of an untrusted tree. */
export function inspectJsonTree(value: unknown, options: JsonInspectOptions = {}): string[] {
  const maxDepth = options.maxDepth ?? MAX_JSON_DEPTH;
  const maxObjectKeys = options.maxObjectKeys ?? MAX_OBJECT_KEYS;
  const maxArrayLength = options.maxArrayLength ?? MAX_ARRAY_LENGTH;
  const maxStringLength = options.maxStringLength ?? MAX_STRING_LENGTH;
  const maxNodes = options.maxNodes ?? MAX_JSON_NODES;
  const errors: string[] = [];
  let nodes = 0;

  const visit = (node: unknown, depth: number, path: string) => {
    nodes += 1;
    if (nodes > maxNodes) {
      errors.push("too-many-nodes");
      return;
    }
    if (depth > maxDepth) {
      errors.push(`too-deep:${path}`);
      return;
    }
    if (typeof node === "string") {
      if (node.length > maxStringLength) errors.push(`string-too-long:${path}`);
      return;
    }
    if (typeof node === "number") {
      if (!Number.isFinite(node)) errors.push(`non-finite-number:${path}`);
      return;
    }
    if (typeof node === "boolean" || node === null) return;
    if (Array.isArray(node)) {
      if (node.length > maxArrayLength) errors.push(`array-too-long:${path}`);
      node.forEach((item, index) => visit(item, depth + 1, `${path}[${index}]`));
      return;
    }
    if (isPlainObject(node)) {
      const keys = Object.keys(node);
      if (keys.length > maxObjectKeys) errors.push(`object-too-many-keys:${path}`);
      for (const key of keys) {
        if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
          errors.push(`prototype-pollution-key:${path ? `${path}.` : ""}${key}`);
        }
        visit(node[key], depth + 1, path ? `${path}.${key}` : key);
      }
      return;
    }
    errors.push(`unsupported-value:${path}`);
  };

  visit(value, 0, "");
  return [...new Set(errors)];
}

export interface SanitizedJsonResult {
  value: unknown;
  errors: string[];
  warnings: string[];
}

/** Clone a JSON tree while removing credential-like keys. Pollution keys are errors, never copied. */
export function sanitizeJsonTree(
  value: unknown,
  options: JsonInspectOptions = {},
): SanitizedJsonResult {
  const errors = inspectJsonTree(value, options);
  const warnings: string[] = [];

  const clone = (node: unknown, path: string): unknown => {
    if (Array.isArray(node)) {
      return node.map((item, index) => clone(item, `${path}[${index}]`));
    }
    if (isPlainObject(node)) {
      const output: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node)) {
        if (PROTOTYPE_POLLUTION_KEYS.has(key)) continue;
        const childPath = path ? `${path}.${key}` : key;
        if (isCredentialKey(key)) {
          warnings.push(`redacted-credential-key:${childPath}`);
          continue;
        }
        output[key] = clone(child, childPath);
      }
      return output;
    }
    return node;
  };

  return {
    value: errors.length > 0 ? undefined : clone(value, ""),
    errors,
    warnings: [...new Set(warnings)],
  };
}

const encoder = new TextEncoder();

/** Parse untrusted JSON only after enforcing a byte-size cap; then inspect depth/count limits. */
export function parseJsonWithLimits(text: unknown): ValidationResult<unknown> {
  if (typeof text !== "string") return fail(["invalid-json-text"]);
  if (encoder.encode(text).byteLength > MAX_IMPORT_BYTES) return fail(["file-too-large"]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(["invalid-json"]);
  }
  const errors = inspectJsonTree(parsed);
  if (errors.length > 0) return fail(errors);
  return pass(parsed);
}

const CSS_COLOR_KEYWORDS = new Set([
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black",
  "blanchedalmond", "blue", "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse",
  "chocolate", "coral", "cornflowerblue", "cornsilk", "crimson", "cyan", "darkblue", "darkcyan",
  "darkgoldenrod", "darkgray", "darkgreen", "darkgrey", "darkkhaki", "darkmagenta", "darkolivegreen",
  "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen", "darkslateblue",
  "darkslategray", "darkslategrey", "darkturquoise", "darkviolet", "deeppink", "deepskyblue",
  "dimgray", "dimgrey", "dodgerblue", "firebrick", "floralwhite", "forestgreen", "fuchsia",
  "gainsboro", "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow", "grey",
  "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender", "lavenderblush",
  "lawngreen", "lemonchiffon", "lightblue", "lightcoral", "lightcyan", "lightgoldenrodyellow",
  "lightgray", "lightgreen", "lightgrey", "lightpink", "lightsalmon", "lightseagreen",
  "lightskyblue", "lightslategray", "lightslategrey", "lightsteelblue", "lightyellow", "lime",
  "limegreen", "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue", "mediumorchid",
  "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise",
  "mediumvioletred", "midnightblue", "mintcream", "mistyrose", "moccasin", "navajowhite", "navy",
  "oldlace", "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod", "palegreen",
  "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", "pink", "plum",
  "powderblue", "purple", "rebeccapurple", "red", "rosybrown", "royalblue", "saddlebrown",
  "salmon", "sandybrown", "seagreen", "seashell", "sienna", "silver", "skyblue", "slateblue",
  "slategray", "slategrey", "snow", "springgreen", "steelblue", "tan", "teal", "thistle",
  "tomato", "transparent", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow",
  "yellowgreen", "currentcolor",
]);

function parseAlpha(token: string): boolean {
  if (token.endsWith("%")) {
    const value = Number(token.slice(0, -1));
    return Number.isFinite(value) && value >= 0 && value <= 100;
  }
  const value = Number(token);
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function parseRgbChannel(token: string): boolean {
  if (token.endsWith("%")) {
    const value = Number(token.slice(0, -1));
    return Number.isFinite(value) && value >= 0 && value <= 100;
  }
  const value = Number(token);
  return Number.isFinite(value) && value >= 0 && value <= 255;
}

function parsePercent(token: string): boolean {
  if (!token.endsWith("%")) return false;
  const value = Number(token.slice(0, -1));
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function parseHue(token: string): boolean {
  const match = /^(-?(?:\d+|\d*\.\d+))(deg|rad|grad|turn)?$/i.exec(token);
  return match !== null;
}

function splitColorFunctionBody(body: string): string[] | null {
  if (body.includes(",")) {
    const parts = body.split(",").map((part) => part.trim());
    return parts.every(Boolean) ? parts : null;
  }
  const slashParts = body.split("/").map((part) => part.trim());
  if (slashParts.length > 2 || slashParts.some((part) => !part)) return null;
  const base = slashParts[0].split(/\s+/).filter(Boolean);
  return slashParts.length === 2 ? [...base, slashParts[1]] : base;
}

function isFunctionalColor(value: string, name: "rgb" | "hsl"): boolean {
  const match = new RegExp(`^${name}a?\\((.*)\\)$`, "i").exec(value);
  if (!match) return false;
  const parts = splitColorFunctionBody(match[1].trim());
  if (!parts || (parts.length !== 3 && parts.length !== 4)) return false;
  const alphaValid = parts.length === 3 || parseAlpha(parts[3]);
  if (!alphaValid) return false;
  if (name === "rgb") return parts.slice(0, 3).every(parseRgbChannel);
  return parseHue(parts[0]) && parsePercent(parts[1]) && parsePercent(parts[2]);
}

/** Strict, deterministic subset of CSS colors suitable for canvas styles and JSON presets. */
export function isValidCssColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const color = value.trim();
  if (!color || color.length > 128) return false;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return true;
  if (CSS_COLOR_KEYWORDS.has(color.toLowerCase())) return true;
  return isFunctionalColor(color, "rgb") || isFunctionalColor(color, "hsl");
}

function hasControlCharacters(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

export function validatePresetName(input: unknown): ValidationResult<string> {
  if (typeof input !== "string") return fail(["invalid-preset-name"]);
  const name = input.trim().replace(/\s+/g, " ");
  if (!name || name.length > MAX_PRESET_NAME_LENGTH || hasControlCharacters(name)) {
    return fail(["invalid-preset-name"]);
  }
  return pass(name);
}

const DRAWING_STYLE_KEYS = new Set([
  "lineColor",
  "lineWidth",
  "lineStyle",
  "fillColor",
  "fillStyle",
  "backgroundColor",
  "textColor",
  "textSize",
  "textFontFamily",
  "textWeight",
  "overlayMode",
]);

const LINE_STYLES = new Set<DrawingLineStyle>(["solid", "dashed"]);
const FILL_STYLES = new Set<DrawingFillStyle>(["stroke", "fill", "stroke_fill"]);
const OVERLAY_MODES = new Set(["normal", "weak_magnet", "strong_magnet"]);

function readOptionalColor(
  input: Record<string, unknown>,
  key: keyof DrawingPresetStyle,
  output: DrawingPresetStyle,
  errors: string[],
) {
  const value = input[key];
  if (value === undefined) return;
  if (!isValidCssColor(value)) {
    errors.push(`invalid-color:${String(key)}`);
    return;
  }
  (output as Record<string, unknown>)[key] = value.trim();
}

/** Validate and normalize the public drawing-style preset shape. */
export function validateDrawingPresetStyle(input: unknown): ValidationResult<DrawingPresetStyle> {
  if (!isPlainObject(input)) return fail(["invalid-drawing-style"]);
  const structuralErrors = inspectJsonTree(input, { maxDepth: 3, maxObjectKeys: 24 });
  if (structuralErrors.length > 0) return fail(structuralErrors);

  const errors: string[] = [];
  const output: DrawingPresetStyle = {};
  for (const key of Object.keys(input)) {
    if (!DRAWING_STYLE_KEYS.has(key)) errors.push(`unknown-drawing-style-key:${key}`);
  }

  readOptionalColor(input, "lineColor", output, errors);
  readOptionalColor(input, "fillColor", output, errors);
  readOptionalColor(input, "backgroundColor", output, errors);
  readOptionalColor(input, "textColor", output, errors);

  if (input.lineWidth !== undefined) {
    if (typeof input.lineWidth !== "number" || !Number.isFinite(input.lineWidth) || input.lineWidth < 0 || input.lineWidth > 20) {
      errors.push("invalid-number:lineWidth");
    } else {
      output.lineWidth = input.lineWidth;
    }
  }
  if (input.lineStyle !== undefined) {
    if (typeof input.lineStyle !== "string" || !LINE_STYLES.has(input.lineStyle as DrawingLineStyle)) {
      errors.push("invalid-line-style");
    } else {
      output.lineStyle = input.lineStyle as DrawingLineStyle;
    }
  }
  if (input.fillStyle !== undefined) {
    if (typeof input.fillStyle !== "string" || !FILL_STYLES.has(input.fillStyle as DrawingFillStyle)) {
      errors.push("invalid-fill-style");
    } else {
      output.fillStyle = input.fillStyle as DrawingFillStyle;
    }
  }
  if (input.textSize !== undefined) {
    if (typeof input.textSize !== "number" || !Number.isFinite(input.textSize) || input.textSize < 6 || input.textSize > 100) {
      errors.push("invalid-number:textSize");
    } else {
      output.textSize = input.textSize;
    }
  }
  if (input.textFontFamily !== undefined) {
    if (
      typeof input.textFontFamily !== "string" ||
      !input.textFontFamily.trim() ||
      input.textFontFamily.length > 120 ||
      hasControlCharacters(input.textFontFamily)
    ) {
      errors.push("invalid-font-family");
    } else {
      output.textFontFamily = input.textFontFamily.trim();
    }
  }
  if (input.textWeight !== undefined) {
    const weight = input.textWeight;
    const validNumber = typeof weight === "number" && Number.isFinite(weight) && weight >= 1 && weight <= 1000;
    const validString =
      typeof weight === "string" && /^(normal|bold|bolder|lighter|[1-9]00)$/i.test(weight.trim());
    if (!validNumber && !validString) errors.push("invalid-text-weight");
    else output.textWeight = typeof weight === "string" ? weight.trim() : weight;
  }
  if (input.overlayMode !== undefined) {
    if (typeof input.overlayMode !== "string" || !OVERLAY_MODES.has(input.overlayMode)) {
      errors.push("invalid-overlay-mode");
    } else {
      output.overlayMode = input.overlayMode as DrawingPresetStyle["overlayMode"];
    }
  }

  if (errors.length > 0) return fail(errors);
  if (Object.keys(output).length === 0) return fail(["empty-drawing-style"]);
  return pass(output);
}

const STYLE_VALUE_OPTIONS = new Set(["solid", "dashed", "stroke", "fill", "stroke_fill"]);

function validateStyleLeaf(key: string, value: unknown, path: string): string[] {
  const errors: string[] = [];
  const lowerKey = key.toLowerCase();
  if (lowerKey === "color" || lowerKey.endsWith("color")) {
    if (typeof value !== "string" || !isValidCssColor(value)) {
      errors.push(`invalid-color:${path}`);
    }
  }
  if (key === "style" && (typeof value !== "string" || !STYLE_VALUE_OPTIONS.has(value))) {
    errors.push(`invalid-style-value:${path}`);
  }
  if (
    (key === "size" || key === "width" || key === "lineWidth" || key === "borderSize" || key === "radius" || key === "opacity") &&
    (typeof value !== "number" || !Number.isFinite(value))
  ) {
    errors.push(`invalid-number:${path}`);
  }
  if (key === "dashedValue" || key === "borderDashedValue") {
    if (!Array.isArray(value) || value.length > 12 || value.some((item) => typeof item !== "number" || !Number.isFinite(item) || item < 0 || item > 100)) {
      errors.push(`invalid-dash-value:${path}`);
    }
  }
  return errors;
}

/**
 * Validate an indicator style override as bounded JSON. Unknown style keys are
 * allowed because klinecharts styles are extensible, but every leaf must be a
 * finite JSON primitive and credential-like keys are redacted.
 */
export function validateIndicatorStyleObject(input: unknown): ValidationResult<Record<string, unknown> | undefined> {
  if (input === undefined) return pass(undefined);
  if (!isPlainObject(input)) return fail(["invalid-indicator-styles"]);
  const sanitized = sanitizeJsonTree(input, {
    maxDepth: 6,
    maxObjectKeys: 60,
    maxArrayLength: 32,
    maxStringLength: 512,
    maxNodes: 1200,
  });
  if (sanitized.errors.length > 0) return fail(sanitized.errors, sanitized.warnings);
  if (!isPlainObject(sanitized.value)) return fail(["invalid-indicator-styles"], sanitized.warnings);

  const errors: string[] = [];
  for (const arrayKey of ["lines", "bars", "circles", "texts"] as const) {
    const value = sanitized.value[arrayKey];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      errors.push(`invalid-style-array:${arrayKey}`);
      continue;
    }
    value.forEach((entry, index) => {
      if (!isPlainObject(entry)) errors.push(`invalid-style-entry:${arrayKey}[${index}]`);
    });
  }
  for (const objectKey of ["ohlc", "lastValueMark", "tooltip"] as const) {
    const value = sanitized.value[objectKey];
    if (value !== undefined && !isPlainObject(value)) {
      errors.push(`invalid-style-object:${objectKey}`);
    }
  }

  const walk = (node: unknown, path: string) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (isPlainObject(node)) {
      for (const [key, child] of Object.entries(node)) {
        const childPath = path ? `${path}.${key}` : key;
        errors.push(...validateStyleLeaf(key, child, childPath));
        walk(child, childPath);
      }
      return;
    }
    if (node === null || (!["string", "number", "boolean"].includes(typeof node))) {
      errors.push(`unsupported-style-leaf:${path}`);
    }
  };
  walk(sanitized.value, "");

  if (errors.length > 0) return fail([...new Set(errors)], sanitized.warnings);
  if (Object.keys(sanitized.value).length === 0) return pass(undefined, sanitized.warnings);
  return pass(sanitized.value, sanitized.warnings);
}

export interface IndicatorParamSchemaFieldLike {
  label: string;
  defaultValue: number;
  kind?: "number" | "enum";
  options?: { value: number; labelKey: string }[];
}

/** Indicator params are positional and must exactly match the registered schema length/types. */
export function validateIndicatorCalcParams(
  input: unknown,
  schema: IndicatorParamSchemaFieldLike[],
): ValidationResult<number[]> {
  if (!Array.isArray(input)) return fail(["invalid-params-type"]);
  if (input.length !== schema.length) {
    return fail([`invalid-params-length:expected-${schema.length}`]);
  }
  const output: number[] = [];
  const errors: string[] = [];
  input.forEach((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push(`invalid-param-type:${index}`);
      return;
    }
    const field = schema[index];
    if (field?.kind === "enum" && field.options?.length && !field.options.some((option) => option.value === value)) {
      errors.push(`invalid-param-enum:${index}`);
      return;
    }
    output.push(value);
  });
  if (errors.length > 0) return fail(errors);
  return pass(output);
}

export function defaultParamsFromSchema(schema: IndicatorParamSchemaFieldLike[]): number[] {
  return schema.map((field) => field.defaultValue);
}
