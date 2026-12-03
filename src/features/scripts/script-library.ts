import {
  isCredentialKey,
  isPlainObject,
  PROTOTYPE_POLLUTION_KEYS,
} from "@/features/presets/validation";
import {
  loadScriptEditorDraft,
  MAX_SCRIPT_DRAFT_CHARS,
  MAX_SCRIPT_NAME_CHARS,
  MAX_SCRIPT_PARAMS_CHARS,
  SCRIPT_STORAGE_PREFIX,
  type ScriptKeyValueStorage,
  type ScriptEditorDraft,
} from "./script-persistence";

export const SCRIPT_LIBRARY_STORAGE_KEY = "script.library";
export const SCRIPT_LIBRARY_VERSION = 1;
export const SCRIPT_LIBRARY_FORMAT = "tickharbor/script-library";

/** Hard caps — localStorage is shared with the rest of the terminal. */
export const MAX_LIBRARY_SCRIPTS = 24;
export const MAX_LIBRARY_SERIALIZED_BYTES = 400_000;
export const MAX_LIBRARY_IMPORT_BYTES = 500_000;
export const MAX_SCRIPT_ID_CHARS = 64;

const SCRIPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
// Names are single-line labels: every control character is rejected.
const NAME_CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

export interface LibraryScript {
  id: string;
  name: string;
  code: string;
  params: string;
  placement: "main" | "sub";
  createdAt: number;
  updatedAt: number;
}

export interface ScriptLibraryState {
  version: typeof SCRIPT_LIBRARY_VERSION;
  activeId: string | null;
  scripts: LibraryScript[];
}

export interface LibraryScriptInput {
  name: string;
  code: string;
  params: string;
  placement: "main" | "sub";
}

export type LibraryOpResult =
  | { ok: true; state: ScriptLibraryState; script?: LibraryScript; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

function pass(
  state: ScriptLibraryState,
  script?: LibraryScript,
  warnings: string[] = [],
): LibraryOpResult {
  return { ok: true, state, script, warnings };
}

function fail(errors: string[], warnings: string[] = []): LibraryOpResult {
  return { ok: false, errors, warnings };
}

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

function hasPrototypeKeys(record: Record<string, unknown>): boolean {
  return Object.keys(record).some((key) => PROTOTYPE_POLLUTION_KEYS.has(key));
}

/** Recursively scan an untrusted tree for credential-shaped or prototype-pollution keys. */
export function scanKeyTree(
  value: unknown,
  path = "$",
  depth = 0,
): { credentialKeys: string[]; prototypeKeys: string[] } {
  const credentialKeys: string[] = [];
  const prototypeKeys: string[] = [];
  if (depth > 12 || value === null || typeof value !== "object") {
    return { credentialKeys, prototypeKeys };
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length && index < 500; index++) {
      const nested = scanKeyTree(value[index], `${path}[${index}]`, depth + 1);
      credentialKeys.push(...nested.credentialKeys);
      prototypeKeys.push(...nested.prototypeKeys);
    }
    return { credentialKeys, prototypeKeys };
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) prototypeKeys.push(`${path}.${key}`);
    else if (isCredentialKey(key)) credentialKeys.push(`${path}.${key}`);
    const nested = scanKeyTree(
      (value as Record<string, unknown>)[key],
      `${path}.${key}`,
      depth + 1,
    );
    credentialKeys.push(...nested.credentialKeys);
    prototypeKeys.push(...nested.prototypeKeys);
  }
  return { credentialKeys, prototypeKeys };
}

function validTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** Validate a script name. Returns an error token or null. */
export function validateScriptName(name: unknown): string | null {
  if (typeof name !== "string") return "name:not-string";
  const trimmed = name.trim();
  if (trimmed.length === 0) return "name:empty";
  if (trimmed.length > MAX_SCRIPT_NAME_CHARS) return "name:too-long";
  if (NAME_CONTROL_CHARS.test(trimmed)) return "name:control-chars";
  return null;
}

function validatePlacement(value: unknown): value is "main" | "sub" {
  return value === "main" || value === "sub";
}

function normalizeLibraryScript(input: unknown): LibraryScript | null {
  if (!isPlainObject(input) || hasPrototypeKeys(input)) return null;
  const unknown = Object.keys(input).filter(
    (key) => !["id", "name", "code", "params", "placement", "createdAt", "updatedAt"].includes(key),
  );
  if (unknown.length > 0) return null;
  if (typeof input.id !== "string" || !SCRIPT_ID_PATTERN.test(input.id)) return null;
  if (validateScriptName(input.name) !== null || input.name !== (input.name as string).trim()) {
    return null;
  }
  if (typeof input.code !== "string" || input.code.length > MAX_SCRIPT_DRAFT_CHARS) return null;
  if (typeof input.params !== "string" || input.params.length > MAX_SCRIPT_PARAMS_CHARS) return null;
  if (!validatePlacement(input.placement)) return null;
  if (!validTimestamp(input.createdAt) || !validTimestamp(input.updatedAt)) return null;
  return {
    id: input.id,
    name: input.name,
    code: input.code,
    params: input.params,
    placement: input.placement,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  };
}

/**
 * Strictly validate a persisted library. Anything malformed — unknown keys,
 * prototype-pollution keys, duplicate ids/names, oversized fields — discards
 * the whole library rather than partially trusting it.
 */
export function normalizeScriptLibraryState(input: unknown): ScriptLibraryState | null {
  if (!isPlainObject(input) || hasPrototypeKeys(input)) return null;
  const unknown = Object.keys(input).filter((key) => !["version", "activeId", "scripts"].includes(key));
  if (unknown.length > 0) return null;
  if (input.version !== SCRIPT_LIBRARY_VERSION) return null;
  if (!Array.isArray(input.scripts) || input.scripts.length > MAX_LIBRARY_SCRIPTS) return null;
  const scripts: LibraryScript[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const candidate of input.scripts) {
    const script = normalizeLibraryScript(candidate);
    if (!script) return null;
    if (ids.has(script.id) || names.has(script.name.toLocaleLowerCase())) return null;
    ids.add(script.id);
    names.add(script.name.toLocaleLowerCase());
    scripts.push(script);
  }
  if (input.activeId !== null && typeof input.activeId !== "string") return null;
  const activeId = typeof input.activeId === "string" ? input.activeId : null;
  if (activeId !== null && !ids.has(activeId)) return null;
  return { version: SCRIPT_LIBRARY_VERSION, activeId, scripts };
}

/* ------------------------------------------------------------------ */
/* Id / name generation                                                */
/* ------------------------------------------------------------------ */

let idCounter = 0;

export function newScriptId(): string {
  idCounter = (idCounter + 1) % 10_000;
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `sc_${Date.now().toString(36)}_${idCounter.toString(36)}${random}`;
}

/** Pick a unique case-insensitive name by appending " (n)" within the length cap. */
export function makeUniqueScriptName(base: string, taken: ReadonlySet<string>): string {
  // Normalize the taken set internally so comparison is case-insensitive no
  // matter how callers collected the names.
  const takenLower = new Set([...taken].map((name) => name.toLocaleLowerCase()));
  const cleanBase = base.trim().slice(0, MAX_SCRIPT_NAME_CHARS) || "Script";
  if (!takenLower.has(cleanBase.toLocaleLowerCase())) return cleanBase;
  for (let index = 2; index < 1000; index++) {
    const suffix = ` (${index})`;
    const candidate = `${cleanBase.slice(0, MAX_SCRIPT_NAME_CHARS - suffix.length)}${suffix}`;
    if (!takenLower.has(candidate.toLocaleLowerCase())) return candidate;
  }
  return `${cleanBase.slice(0, MAX_SCRIPT_NAME_CHARS - 15)} (${Date.now() % 100_000})`;
}

export function takenScriptNames(state: ScriptLibraryState, excludeId?: string): Set<string> {
  return new Set(
    state.scripts
      .filter((script) => script.id !== excludeId)
      .map((script) => script.name.toLocaleLowerCase()),
  );
}

/* ------------------------------------------------------------------ */
/* Pure operations                                                     */
/* ------------------------------------------------------------------ */

export function createEmptyLibraryState(): ScriptLibraryState {
  return { version: SCRIPT_LIBRARY_VERSION, activeId: null, scripts: [] };
}

function validateInputFields(input: LibraryScriptInput): string[] {
  const errors: string[] = [];
  const nameError = validateScriptName(input.name);
  if (nameError) errors.push(nameError);
  if (typeof input.code !== "string" || input.code.length > MAX_SCRIPT_DRAFT_CHARS) {
    errors.push("code:too-long");
  }
  if (typeof input.params !== "string" || input.params.length > MAX_SCRIPT_PARAMS_CHARS) {
    errors.push("params:too-long");
  }
  if (!validatePlacement(input.placement)) errors.push("placement:invalid");
  return errors;
}

function buildScript(input: LibraryScriptInput, now: number, id = newScriptId()): LibraryScript {
  return {
    id,
    name: input.name.trim(),
    code: input.code,
    params: input.params,
    placement: input.placement,
    createdAt: now,
    updatedAt: now,
  };
}

/** Append a new script. The name is made unique automatically. */
export function addScript(
  state: ScriptLibraryState,
  input: LibraryScriptInput,
  now: number,
): LibraryOpResult {
  const errors = validateInputFields(input);
  if (errors.length > 0) return fail(errors);
  if (state.scripts.length >= MAX_LIBRARY_SCRIPTS) return fail(["library:full"]);
  const warnings: string[] = [];
  const unique = makeUniqueScriptName(input.name, takenScriptNames(state));
  if (unique !== input.name.trim()) warnings.push("name:deduplicated");
  const script = buildScript({ ...input, name: unique }, now);
  return pass(
    { ...state, activeId: script.id, scripts: [...state.scripts, script] },
    script,
    warnings,
  );
}

/** Rename a script, making the name unique when it collides. */
export function renameScript(
  state: ScriptLibraryState,
  id: string,
  name: string,
  now: number,
): LibraryOpResult {
  const script = state.scripts.find((candidate) => candidate.id === id);
  if (!script) return fail(["script:not-found"]);
  const nameError = validateScriptName(name);
  if (nameError) return fail([nameError]);
  const warnings: string[] = [];
  const unique = makeUniqueScriptName(name, takenScriptNames(state, id));
  if (unique !== name.trim()) warnings.push("name:deduplicated");
  const renamed: LibraryScript = { ...script, name: unique, updatedAt: now };
  return pass(
    {
      ...state,
      scripts: state.scripts.map((candidate) => (candidate.id === id ? renamed : candidate)),
    },
    renamed,
    warnings,
  );
}

/** Overwrite a script's saved content (name included) — the "Save" operation. */
export function updateScriptContent(
  state: ScriptLibraryState,
  id: string,
  input: LibraryScriptInput,
  now: number,
): LibraryOpResult {
  const script = state.scripts.find((candidate) => candidate.id === id);
  if (!script) return fail(["script:not-found"]);
  const errors = validateInputFields(input);
  if (errors.length > 0) return fail(errors);
  const warnings: string[] = [];
  const unique = makeUniqueScriptName(input.name, takenScriptNames(state, id));
  if (unique !== input.name.trim()) warnings.push("name:deduplicated");
  const updated: LibraryScript = {
    ...script,
    name: unique,
    code: input.code,
    params: input.params,
    placement: input.placement,
    updatedAt: now,
  };
  return pass(
    {
      ...state,
      scripts: state.scripts.map((candidate) => (candidate.id === id ? updated : candidate)),
    },
    updated,
    warnings,
  );
}

export function duplicateScript(
  state: ScriptLibraryState,
  id: string,
  now: number,
): LibraryOpResult {
  const source = state.scripts.find((candidate) => candidate.id === id);
  if (!source) return fail(["script:not-found"]);
  if (state.scripts.length >= MAX_LIBRARY_SCRIPTS) return fail(["library:full"]);
  const name = makeUniqueScriptName(`${source.name} copy`, takenScriptNames(state));
  const copy = buildScript(
    { name, code: source.code, params: source.params, placement: source.placement },
    now,
  );
  return pass({ ...state, activeId: copy.id, scripts: [...state.scripts, copy] }, copy);
}

export function deleteScript(state: ScriptLibraryState, id: string): LibraryOpResult {
  const index = state.scripts.findIndex((candidate) => candidate.id === id);
  if (index === -1) return fail(["script:not-found"]);
  const scripts = state.scripts.filter((candidate) => candidate.id !== id);
  const activeId =
    state.activeId === id
      ? (scripts[Math.min(index, scripts.length - 1)]?.id ?? null)
      : state.activeId;
  return pass({ ...state, activeId, scripts });
}

export function selectScript(state: ScriptLibraryState, id: string): LibraryOpResult {
  if (!state.scripts.some((candidate) => candidate.id === id)) return fail(["script:not-found"]);
  return pass({ ...state, activeId: id });
}

/** Whether the working copy differs from the saved content of the active script. */
export function isWorkingCopyDirty(
  state: ScriptLibraryState,
  working: LibraryScriptInput,
): boolean {
  const active = state.scripts.find((candidate) => candidate.id === state.activeId);
  if (!active) return false;
  return (
    active.name !== working.name.trim() ||
    active.code !== working.code ||
    active.params !== working.params ||
    active.placement !== working.placement
  );
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

function readLibraryRaw(storage?: ScriptKeyValueStorage): unknown {
  if (!storage) {
    try {
      const raw = localStorage.getItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY);
      return raw == null ? null : (JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  }
  try {
    const raw = storage.getItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY);
    return raw == null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/**
 * Persist the library if it normalizes and fits the size cap.
 * Returns false when the write was rejected or storage failed.
 */
export function saveScriptLibrary(
  state: ScriptLibraryState,
  storage?: ScriptKeyValueStorage,
): boolean {
  const normalized = normalizeScriptLibraryState(state);
  if (!normalized) return false;
  const serialized = JSON.stringify(normalized);
  if (new TextEncoder().encode(serialized).byteLength > MAX_LIBRARY_SERIALIZED_BYTES) return false;
  try {
    if (storage) storage.setItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY, serialized);
    else localStorage.setItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

/**
 * Convert a legacy single-draft into the initial one-script library.
 * Exported for tests and for the migration path.
 */
export function libraryFromLegacyDraft(draft: ScriptEditorDraft, now: number): ScriptLibraryState {
  const name = draft.scriptName.trim() || "Migrated script";
  const script = buildScript(
    {
      name: name.slice(0, MAX_SCRIPT_NAME_CHARS),
      code: draft.code,
      params: draft.params,
      placement: draft.placement,
    },
    now,
  );
  return { version: SCRIPT_LIBRARY_VERSION, activeId: script.id, scripts: [script] };
}

/**
 * Load the library, migrating the legacy single draft on first use.
 * Migration only fires when no valid library exists yet; an explicitly empty
 * library (user deleted everything) is respected and never re-seeded.
 */
export function loadScriptLibrary(
  storage?: ScriptKeyValueStorage,
  now: number = Date.now(),
): ScriptLibraryState {
  const normalized = normalizeScriptLibraryState(readLibraryRaw(storage));
  if (normalized) return normalized;
  const legacy = loadScriptEditorDraft(storage);
  if (legacy) {
    const migrated = libraryFromLegacyDraft(legacy, now);
    saveScriptLibrary(migrated, storage);
    return migrated;
  }
  return createEmptyLibraryState();
}

/* ------------------------------------------------------------------ */
/* Library import/export                                               */
/* ------------------------------------------------------------------ */

export interface ScriptLibraryExportFile {
  format: typeof SCRIPT_LIBRARY_FORMAT;
  version: typeof SCRIPT_LIBRARY_VERSION;
  exportedAt: string;
  scripts: Array<Omit<LibraryScript, "id">>;
}

/** Serialize the library for export. Ids are stripped — they never survive import. */
export function serializeScriptLibrary(
  state: ScriptLibraryState,
  exportedAt: string = new Date().toISOString(),
): string {
  const file: ScriptLibraryExportFile = {
    format: SCRIPT_LIBRARY_FORMAT,
    version: SCRIPT_LIBRARY_VERSION,
    exportedAt,
    scripts: state.scripts.map((script) => ({
      name: script.name,
      code: script.code,
      params: script.params,
      placement: script.placement,
      createdAt: script.createdAt,
      updatedAt: script.updatedAt,
    })),
  };
  return JSON.stringify(file, null, 2);
}

export interface LibraryImportEntry {
  name: string;
  code: string;
  params: string;
  placement: "main" | "sub";
  createdAt: number;
  updatedAt: number;
}

export type LibraryImportResult =
  | { ok: true; entries: LibraryImportEntry[]; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

const IMPORT_SCRIPT_KEYS = ["name", "code", "params", "placement", "createdAt", "updatedAt"];

/**
 * Strictly parse a library export file. Unknown keys are rejected at every
 * level, credential-shaped keys are rejected anywhere in the tree (a script
 * library is plain user code and must not smuggle secrets), and
 * prototype-pollution keys abort the import outright.
 */
export function parseScriptLibraryImport(json: string): LibraryImportResult {
  if (typeof json !== "string" || json.trim().length === 0) {
    return { ok: false, errors: ["import:empty"], warnings: [] };
  }
  if (new TextEncoder().encode(json).byteLength > MAX_LIBRARY_IMPORT_BYTES) {
    return { ok: false, errors: ["import:too-large"], warnings: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, errors: ["import:invalid-json"], warnings: [] };
  }
  const scan = scanKeyTree(parsed);
  if (scan.prototypeKeys.length > 0) {
    return {
      ok: false,
      errors: [`import:prototype-keys:${scan.prototypeKeys.slice(0, 3).join(",")}`],
      warnings: [],
    };
  }
  if (scan.credentialKeys.length > 0) {
    return {
      ok: false,
      errors: [`import:credential-keys:${scan.credentialKeys.slice(0, 3).join(",")}`],
      warnings: [],
    };
  }
  if (!isPlainObject(parsed)) return { ok: false, errors: ["import:not-object"], warnings: [] };
  const unknownRoot = Object.keys(parsed).filter(
    (key) => !["format", "version", "exportedAt", "scripts"].includes(key),
  );
  if (unknownRoot.length > 0) {
    return { ok: false, errors: [`import:unknown-keys:${unknownRoot.slice(0, 3).join(",")}`], warnings: [] };
  }
  if (parsed.format !== SCRIPT_LIBRARY_FORMAT) return { ok: false, errors: ["import:bad-format"], warnings: [] };
  if (parsed.version !== SCRIPT_LIBRARY_VERSION) {
    return { ok: false, errors: ["import:unsupported-version"], warnings: [] };
  }
  if (!Array.isArray(parsed.scripts) || parsed.scripts.length === 0) {
    return { ok: false, errors: ["import:no-scripts"], warnings: [] };
  }
  if (parsed.scripts.length > MAX_LIBRARY_SCRIPTS) {
    return { ok: false, errors: ["import:too-many"], warnings: [] };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const entries: LibraryImportEntry[] = [];
  for (const [index, candidate] of parsed.scripts.entries()) {
    const path = `scripts[${index}]`;
    if (!isPlainObject(candidate)) {
      errors.push(`${path}:not-object`);
      continue;
    }
    const unknown = Object.keys(candidate).filter((key) => !IMPORT_SCRIPT_KEYS.includes(key));
    if (unknown.length > 0) {
      errors.push(`${path}:unknown-keys:${unknown.slice(0, 3).join(",")}`);
      continue;
    }
    const scriptErrors: string[] = [];
    if (validateScriptName(candidate.name) !== null) scriptErrors.push("name");
    if (typeof candidate.code !== "string" || candidate.code.length > MAX_SCRIPT_DRAFT_CHARS) {
      scriptErrors.push("code");
    }
    if (typeof candidate.params !== "string" || candidate.params.length > MAX_SCRIPT_PARAMS_CHARS) {
      scriptErrors.push("params");
    }
    if (!validatePlacement(candidate.placement)) scriptErrors.push("placement");
    if (scriptErrors.length > 0) {
      errors.push(`${path}:invalid:${scriptErrors.join(",")}`);
      continue;
    }
    const createdAt = validTimestamp(candidate.createdAt) ? candidate.createdAt : 0;
    const updatedAt = validTimestamp(candidate.updatedAt) ? candidate.updatedAt : createdAt;
    if (createdAt === 0 && candidate.createdAt !== undefined) {
      warnings.push(`${path}:timestamps-reset`);
    }
    entries.push({
      name: (candidate.name as string).trim(),
      code: candidate.code as string,
      params: candidate.params as string,
      placement: candidate.placement as "main" | "sub",
      createdAt,
      updatedAt,
    });
  }
  if (errors.length > 0) return { ok: false, errors, warnings };
  return { ok: true, entries, warnings };
}

/**
 * Merge validated import entries into the library. Names are deduplicated,
 * ids are regenerated, and entries beyond the capacity cap are skipped with
 * a warning rather than failing the whole import.
 */
export function mergeLibraryImport(
  state: ScriptLibraryState,
  entries: LibraryImportEntry[],
  now: number,
): LibraryOpResult {
  const warnings: string[] = [];
  let next: ScriptLibraryState = { ...state, scripts: [...state.scripts] };
  let lastAdded: LibraryScript | undefined;
  let skipped = 0;
  for (const entry of entries) {
    if (next.scripts.length >= MAX_LIBRARY_SCRIPTS) {
      skipped += 1;
      continue;
    }
    const unique = makeUniqueScriptName(entry.name, takenScriptNames(next));
    if (unique !== entry.name) warnings.push(`name:deduplicated:${entry.name}`);
    const script: LibraryScript = {
      id: newScriptId(),
      name: unique,
      code: entry.code,
      params: entry.params,
      placement: entry.placement,
      createdAt: entry.createdAt || now,
      updatedAt: entry.updatedAt || now,
    };
    next = { ...next, scripts: [...next.scripts, script] };
    lastAdded = script;
  }
  if (skipped > 0) warnings.push(`import:skipped-cap:${skipped}`);
  if (!lastAdded) return fail(["import:nothing-imported"], warnings);
  return pass({ ...next, activeId: lastAdded.id }, lastAdded, warnings);
}
