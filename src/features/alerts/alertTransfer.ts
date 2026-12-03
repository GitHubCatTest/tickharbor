import type {
  Alert,
  AlertChannel,
  AlertCondition,
  AlertFrequency,
  AlertEvaluationGranularity,
  AlertTarget,
  AlertComparison,
} from "@/core/headless/provider/featureTypes";
import { validateAlertSpec } from "@/core/headless/provider/featureTypes";
import type { AlertLineExtendData } from "@/core/headless/extensions/overlays/alertLine";

export const ALERTS_EXPORT_KIND = "tickharbor/alerts";
export const ALERTS_EXPORT_SCHEMA_VERSION = 3;
export const ALERTS_IMPORT_SCHEMA_VERSIONS = new Set([1, 2, ALERTS_EXPORT_SCHEMA_VERSION]);
export const MAX_ALERTS_FILE_BYTES = 128 * 1024;
export const MAX_ALERTS_IMPORT_COUNT = 200;
export const MAX_ALERT_MESSAGE_CHARS = 500;
export const MAX_ALERTS_JSON_DEPTH = 8;
export const MAX_ALERTS_JSON_NODES = 5_000;
export const MAX_ALERTS_OBJECT_KEYS = 100;
export const MAX_ALERTS_ARRAY_ITEMS = 500;
export const MAX_ALERTS_STRING_CHARS = 2_000;

const MAX_VALIDATION_ERRORS = 10;
const CONTROLLED_ROOT_KEYS = ["kind", "schemaVersion", "alerts"];
const CONTROLLED_ALERT_KEYS = [
  "price",
  "condition",
  "message",
  "frequency",
  "evaluation",
  "expiresAt",
  "enabled",
  "target",
  "comparison",
  "channel",
  "extendData",
];
const CONTROLLED_TARGET_KEYS = [
  "type",
  "indicatorId",
  "figureKey",
  "overlayId",
  "metric",
  "source",
  "lookbackBars",
];
const CONTROLLED_COMPARISON_KEYS = ["type", "indicatorId", "figureKey"];
const CONTROLLED_CHANNEL_KEYS = ["lower", "upper"];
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

export interface PortableAlertDefinition {
  price: number;
  condition: AlertCondition;
  message?: string;
  frequency?: AlertFrequency;
  evaluation?: AlertEvaluationGranularity;
  expiresAt?: number | null;
  enabled?: boolean;
  target?: AlertTarget;
  comparison?: AlertComparison;
  channel?: AlertChannel;
  extendData?: AlertLineExtendData;
}

export interface AlertsExportPayload {
  kind: typeof ALERTS_EXPORT_KIND;
  schemaVersion: typeof ALERTS_EXPORT_SCHEMA_VERSION;
  alerts: PortableAlertDefinition[];
}

export type AlertsImportParseResult =
  | { ok: true; alerts: PortableAlertDefinition[] }
  | { ok: false; errors: string[] };

export type AlertsExportSerializationResult =
  | { ok: true; json: string; warnings: string[] }
  | { ok: false; errors: string[] };

interface ValidationBudget {
  nodes: number;
}

const OMIT_VALUE = Symbol("omit-alert-json-value");

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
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

function validateJsonValue(
  value: unknown,
  path: string,
  depth: number,
  errors: string[],
  budget: ValidationBudget,
): void {
  if (errors.length >= MAX_VALIDATION_ERRORS) return;
  budget.nodes += 1;
  if (budget.nodes > MAX_ALERTS_JSON_NODES) {
    addError(errors, `Alert file is too complex (maximum ${MAX_ALERTS_JSON_NODES} JSON values).`);
    return;
  }
  if (depth > MAX_ALERTS_JSON_DEPTH) {
    addError(errors, `${path} is nested too deeply (maximum depth ${MAX_ALERTS_JSON_DEPTH}).`);
    return;
  }
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) addError(errors, `${path} must be a finite number.`);
    return;
  }
  if (typeof value === "string") {
    if (value.length > MAX_ALERTS_STRING_CHARS) {
      addError(errors, `${path} is too long (maximum ${MAX_ALERTS_STRING_CHARS} characters).`);
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ALERTS_ARRAY_ITEMS) {
      addError(errors, `${path} has too many items (maximum ${MAX_ALERTS_ARRAY_ITEMS}).`);
      return;
    }
    value.forEach((item, index) => {
      validateJsonValue(item, `${path}[${index}]`, depth + 1, errors, budget);
    });
    return;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > MAX_ALERTS_OBJECT_KEYS) {
      addError(errors, `${path} has too many fields (maximum ${MAX_ALERTS_OBJECT_KEYS}).`);
      return;
    }
    for (const key of keys) {
      if (FORBIDDEN_JSON_KEYS.has(key)) {
        addError(errors, `${path} contains unsafe field "${key}".`);
        continue;
      }
      if (isSensitiveKey(key)) {
        addError(errors, `${path} contains credential-like field "${key}".`);
        continue;
      }
      validateJsonValue(value[key], `${path}.${key}`, depth + 1, errors, budget);
    }
    return;
  }
  addError(errors, `${path} must contain only JSON values.`);
}

function cloneJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => cloneJsonValue(item));
  if (isRecord(value)) {
    const clone: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      // Even though imports are validated before cloning, define the property
      // explicitly so a specially-named key can never alter the clone's prototype.
      Object.defineProperty(clone, key, {
        value: cloneJsonValue(value[key]),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return clone;
  }
  return value;
}

function sanitizeJsonValue(
  value: unknown,
  path: string,
  warnings: string[],
  seen: WeakSet<object>,
  depth = 0,
): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : OMIT_VALUE;
  if (typeof value === "string") {
    return value.length <= MAX_ALERTS_STRING_CHARS ? value : OMIT_VALUE;
  }
  if (typeof value !== "object") return OMIT_VALUE;
  if (depth > MAX_ALERTS_JSON_DEPTH || seen.has(value)) {
    warnings.push(`Omitted unsupported nested data at ${path}.`);
    return OMIT_VALUE;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    const array: unknown[] = [];
    value.slice(0, MAX_ALERTS_ARRAY_ITEMS).forEach((item, index) => {
      const cleaned = sanitizeJsonValue(item, `${path}[${index}]`, warnings, seen, depth + 1);
      if (cleaned !== OMIT_VALUE) array.push(cleaned);
    });
    seen.delete(value);
    return array;
  }
  const object: Record<string, unknown> = {};
  for (const key of Object.keys(value).slice(0, MAX_ALERTS_OBJECT_KEYS)) {
    if (isUnsafeKey(key)) {
      warnings.push(`Omitted unsafe or credential-like field "${key}" at ${path}.`);
      continue;
    }
    const cleaned = sanitizeJsonValue(
      (value as Record<string, unknown>)[key],
      `${path}.${key}`,
      warnings,
      seen,
      depth + 1,
    );
    if (cleaned !== OMIT_VALUE) object[key] = cleaned;
  }
  seen.delete(value);
  return object;
}

function portableTarget(target: AlertTarget): AlertTarget {
  if (target.type === "indicator") {
    return {
      type: "indicator",
      indicatorId: target.indicatorId,
      figureKey: target.figureKey,
    };
  }
  if (target.type === "drawing") {
    return {
      type: "drawing",
      overlayId: target.overlayId,
    };
  }
  if (target.type === "candle") {
    return {
      type: "candle",
      metric: target.metric,
      source: target.source,
      ...(target.lookbackBars !== undefined ? { lookbackBars: target.lookbackBars } : {}),
    };
  }
  return { type: "price" };
}

function portableComparison(comparison: AlertComparison): AlertComparison {
  return {
    type: "indicator",
    indicatorId: comparison.indicatorId,
    figureKey: comparison.figureKey,
  };
}

function toPortableDefinition(
  alert: Alert | PortableAlertDefinition,
  warnings: string[],
): PortableAlertDefinition | null {
  const candidate: PortableAlertDefinition = {
    price: alert.price,
    condition: alert.condition,
    ...(alert.message !== undefined ? { message: alert.message } : {}),
    ...(alert.frequency !== undefined ? { frequency: alert.frequency } : {}),
    ...(alert.evaluation !== undefined ? { evaluation: alert.evaluation } : {}),
    ...(alert.expiresAt !== undefined ? { expiresAt: alert.expiresAt } : {}),
    ...(alert.enabled !== undefined ? { enabled: alert.enabled } : {}),
    ...(alert.target !== undefined ? { target: portableTarget(alert.target) } : {}),
    ...(alert.comparison !== undefined ? { comparison: portableComparison(alert.comparison) } : {}),
    ...(alert.channel !== undefined
      ? { channel: { lower: alert.channel.lower, upper: alert.channel.upper } }
      : {}),
  };
  if (validatePortableDefinitionShape(candidate).length > 0) return null;
  if (alert.extendData !== undefined) {
    const cleaned = sanitizeJsonValue(alert.extendData, "extendData", warnings, new WeakSet());
    if (isRecord(cleaned)) {
      // Overlay text is derived from the definition/message at insertion time.
      // Persisting it in the portable format would let stale labels override an
      // edited imported threshold.
      delete cleaned.text;
      candidate.extendData = cleaned as AlertLineExtendData;
    }
  }
  return candidate;
}

function validatePortableDefinitionShape(value: unknown): string[] {
  if (!isRecord(value)) return ["definition must be an object"];
  const errors: string[] = [];
  validateAllowedKeys(value, CONTROLLED_ALERT_KEYS, "alert", errors);
  errors.push(
    ...validateAlertSpec({
      price: value.price,
      condition: value.condition,
      frequency: value.frequency,
      target: value.target,
      comparison: value.comparison,
      channel: value.channel,
      evaluation: value.evaluation,
      expiresAt: value.expiresAt,
    }),
  );
  if (value.message !== undefined) {
    if (typeof value.message !== "string") {
      addError(errors, "alert.message must be a string.");
    } else if (value.message.length > MAX_ALERT_MESSAGE_CHARS) {
      addError(errors, `alert.message is too long (maximum ${MAX_ALERT_MESSAGE_CHARS} characters).`);
    }
  }
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
    addError(errors, "alert.enabled must be a boolean.");
  }
  if (value.target !== undefined) {
    if (!isRecord(value.target)) {
      addError(errors, "alert.target must be an object.");
    } else {
      validateAllowedKeys(value.target, CONTROLLED_TARGET_KEYS, "alert.target", errors);
      const targetKeys = new Set(Object.keys(value.target));
      if (value.target.type === "price" && targetKeys.size !== 1) {
        addError(errors, "alert.target price must contain only type.");
      }
      if (
        value.target.type === "indicator" &&
        (targetKeys.size !== 3 || !targetKeys.has("indicatorId") || !targetKeys.has("figureKey"))
      ) {
        addError(errors, "alert.target indicator must contain exactly type, indicatorId, and figureKey.");
      }
      if (
        value.target.type === "candle" &&
        value.target.metric === "volume" &&
        targetKeys.size !== 3
      ) {
        addError(errors, "alert.target volume must not contain lookbackBars.");
      }
    }
  }
  if (value.comparison !== undefined) {
    if (!isRecord(value.comparison)) {
      addError(errors, "alert.comparison must be an object.");
    } else {
      validateAllowedKeys(value.comparison, CONTROLLED_COMPARISON_KEYS, "alert.comparison", errors);
      const comparisonKeys = new Set(Object.keys(value.comparison));
      if (
        value.comparison.type === "indicator" &&
        (comparisonKeys.size !== 3 || !comparisonKeys.has("indicatorId") || !comparisonKeys.has("figureKey"))
      ) {
        addError(errors, "alert.comparison indicator must contain exactly type, indicatorId, and figureKey.");
      }
    }
  }
  if (value.channel !== undefined) {
    if (!isRecord(value.channel)) {
      addError(errors, "alert.channel must be an object.");
    } else {
      validateAllowedKeys(value.channel, CONTROLLED_CHANNEL_KEYS, "alert.channel", errors);
    }
  }
  return errors;
}

/** Serialize alert definitions without ids, trigger state, history, or local arming data. */
export function serializeAlertDefinitions(
  alerts: readonly (Alert | PortableAlertDefinition)[],
): AlertsExportSerializationResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  if (alerts.length > MAX_ALERTS_IMPORT_COUNT) {
    return {
      ok: false,
      errors: [`Cannot export more than ${MAX_ALERTS_IMPORT_COUNT} alerts in one file.`],
    };
  }
  const portable: PortableAlertDefinition[] = [];
  alerts.forEach((alert, index) => {
    const definition = toPortableDefinition(alert, warnings);
    if (!definition) {
      addError(errors, `alerts[${index}] is not a valid alert definition.`);
      return;
    }
    portable.push(definition);
  });
  if (errors.length > 0) return { ok: false, errors };
  const payload: AlertsExportPayload = {
    kind: ALERTS_EXPORT_KIND,
    schemaVersion: ALERTS_EXPORT_SCHEMA_VERSION,
    alerts: portable,
  };
  let json = "";
  try {
    json = JSON.stringify(payload, null, 2);
  } catch {
    return { ok: false, errors: ["Alert definitions could not be serialized as JSON."] };
  }
  if (utf8ByteLength(json) > MAX_ALERTS_FILE_BYTES) {
    return {
      ok: false,
      errors: [`Alert file is too large (maximum ${Math.round(MAX_ALERTS_FILE_BYTES / 1024)} KB).`],
    };
  }
  return { ok: true, json, warnings };
}

/** Parse and strictly validate a portable alert-definition file. */
export function parseAlertsImport(text: string): AlertsImportParseResult {
  const errors: string[] = [];
  if (!text.trim()) return { ok: false, errors: ["Alert file is empty."] };
  if (utf8ByteLength(text) > MAX_ALERTS_FILE_BYTES) {
    return {
      ok: false,
      errors: [`Alert file is too large (maximum ${Math.round(MAX_ALERTS_FILE_BYTES / 1024)} KB).`],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["Alert file is not valid JSON."] };
  }
  if (!isRecord(parsed)) return { ok: false, errors: ["Alert file root must be an object."] };
  validateAllowedKeys(parsed, CONTROLLED_ROOT_KEYS, "root", errors);
  if (parsed.kind !== ALERTS_EXPORT_KIND) {
    addError(errors, `Alert file kind must be "${ALERTS_EXPORT_KIND}".`);
  }
  if (
    typeof parsed.schemaVersion !== "number" ||
    !ALERTS_IMPORT_SCHEMA_VERSIONS.has(parsed.schemaVersion)
  ) {
    addError(errors, `Alert file schema version must be 1, 2, or ${ALERTS_EXPORT_SCHEMA_VERSION}.`);
  }
  if (!Array.isArray(parsed.alerts)) {
    addError(errors, "alerts must be an array.");
  } else if (parsed.alerts.length > MAX_ALERTS_IMPORT_COUNT) {
    addError(errors, `alerts has too many entries (maximum ${MAX_ALERTS_IMPORT_COUNT}).`);
  }
  if (errors.length > 0) return { ok: false, errors };

  const budget: ValidationBudget = { nodes: 0 };
  const definitions: PortableAlertDefinition[] = [];
  (parsed.alerts as unknown[]).forEach((candidate, index) => {
    const path = `alerts[${index}]`;
    if (!isRecord(candidate)) {
      addError(errors, `${path} must be an object.`);
      return;
    }
    for (const shapeError of validatePortableDefinitionShape(candidate)) {
      addError(errors, shapeError.replace(/^alert/, path));
    }
    if (candidate.extendData !== undefined) {
      if (!isRecord(candidate.extendData)) {
        addError(errors, `${path}.extendData must be an object when present.`);
      } else {
        validateJsonValue(candidate.extendData, `${path}.extendData`, 0, errors, budget);
      }
    }
    if (errors.length >= MAX_VALIDATION_ERRORS) return;

    const definition: PortableAlertDefinition = {
      price: candidate.price as number,
      condition: candidate.condition as AlertCondition,
    };
    if (typeof candidate.message === "string" && candidate.message.trim()) {
      definition.message = candidate.message.trim();
    }
    if (candidate.frequency !== undefined) definition.frequency = candidate.frequency as AlertFrequency;
    if (candidate.evaluation !== undefined) {
      definition.evaluation = candidate.evaluation as AlertEvaluationGranularity;
    }
    if (candidate.expiresAt !== undefined) {
      definition.expiresAt = candidate.expiresAt as number | null;
    }
    if (candidate.enabled !== undefined) definition.enabled = candidate.enabled as boolean;
    if (candidate.target !== undefined) {
      definition.target = cloneJsonValue(candidate.target) as AlertTarget;
    }
    if (candidate.comparison !== undefined) {
      definition.comparison = cloneJsonValue(candidate.comparison) as AlertComparison;
    }
    if (candidate.channel !== undefined) {
      definition.channel = cloneJsonValue(candidate.channel) as AlertChannel;
    }
    if (candidate.extendData !== undefined) {
      definition.extendData = cloneJsonValue(candidate.extendData) as AlertLineExtendData;
    }
    definitions.push(definition);
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, alerts: definitions };
}

/** Validate a browser File-like object before reading it as an alert import. */
export function validateAlertsImportFile(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith(".json")) return "Choose a .json alert file.";
  if (file.size === 0) return "Alert file is empty.";
  if (file.size > MAX_ALERTS_FILE_BYTES) {
    return `Alert file is too large (maximum ${Math.round(MAX_ALERTS_FILE_BYTES / 1024)} KB).`;
  }
  return null;
}

/** Make a safe, compact file base name for an exported alerts JSON file. */
export function sanitizeAlertsFileBaseName(name: string): string {
  const cleaned = name
    .replace(/\.json$/i, "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 80);
  return cleaned || "tickharbor-alerts";
}
