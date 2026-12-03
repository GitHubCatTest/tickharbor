import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";

export const SCRIPT_EDITOR_STORAGE_KEY = "script.editor";
export const MAX_SCRIPT_DRAFT_CHARS = 50_000;
export const MAX_SCRIPT_NAME_CHARS = 120;
export const MAX_SCRIPT_PARAMS_CHARS = 240;

/**
 * Minimal storage abstraction (same shape backup.ts uses) so persistence
 * helpers can be tested against an in-memory store instead of localStorage.
 */
export interface ScriptKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Key prefix mirrored from use-persistent-state / backup storage. */
export const SCRIPT_STORAGE_PREFIX = "tickharbor:chart:";

export interface ScriptEditorDraft {
  code: string;
  scriptName: string;
  params: string;
  placement: "main" | "sub";
}

function cleanString(value: unknown, maxChars: number): string | null {
  return typeof value === "string" && value.length <= maxChars ? value : null;
}

/** Validate a persisted editor draft. Invalid drafts are discarded rather than partially trusted. */
export function normalizeScriptEditorDraft(input: unknown): ScriptEditorDraft | null {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const code = cleanString(record.code, MAX_SCRIPT_DRAFT_CHARS);
  const scriptName = cleanString(record.scriptName, MAX_SCRIPT_NAME_CHARS);
  const params = cleanString(record.params, MAX_SCRIPT_PARAMS_CHARS);
  const placement = record.placement;
  if (code === null || scriptName === null || params === null) return null;
  if (placement !== "main" && placement !== "sub") return null;
  return { code, scriptName, params, placement };
}

function readStorageJson(key: string, storage?: ScriptKeyValueStorage): unknown {
  if (!storage) return loadPersisted<unknown>(key, null);
  try {
    const raw = storage.getItem(SCRIPT_STORAGE_PREFIX + key);
    return raw == null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function writeStorageJson(key: string, value: unknown, storage?: ScriptKeyValueStorage): void {
  if (!storage) {
    savePersisted(key, value);
    return;
  }
  try {
    storage.setItem(SCRIPT_STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable / quota */
  }
}

export function loadScriptEditorDraft(storage?: ScriptKeyValueStorage): ScriptEditorDraft | null {
  return normalizeScriptEditorDraft(readStorageJson(SCRIPT_EDITOR_STORAGE_KEY, storage));
}

export function saveScriptEditorDraft(draft: ScriptEditorDraft, storage?: ScriptKeyValueStorage): void {
  const normalized = normalizeScriptEditorDraft(draft);
  if (normalized) writeStorageJson(SCRIPT_EDITOR_STORAGE_KEY, normalized, storage);
}
