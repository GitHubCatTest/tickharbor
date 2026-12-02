import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";

export const SCRIPT_EDITOR_STORAGE_KEY = "script.editor";
export const MAX_SCRIPT_DRAFT_CHARS = 50_000;
export const MAX_SCRIPT_NAME_CHARS = 120;
export const MAX_SCRIPT_PARAMS_CHARS = 240;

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

export function loadScriptEditorDraft(): ScriptEditorDraft | null {
  return normalizeScriptEditorDraft(loadPersisted<unknown>(SCRIPT_EDITOR_STORAGE_KEY, null));
}

export function saveScriptEditorDraft(draft: ScriptEditorDraft): void {
  const normalized = normalizeScriptEditorDraft(draft);
  if (normalized) savePersisted(SCRIPT_EDITOR_STORAGE_KEY, normalized);
}
