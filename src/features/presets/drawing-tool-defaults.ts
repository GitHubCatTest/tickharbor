import { useSyncExternalStore } from "react";
import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";
import { DRAWING_CATEGORIES } from "@/core/headless/data/drawings";
import { isPlainObject, validateDrawingPresetStyle } from "./validation";
import type { DrawingPresetStyle } from "./types";

/**
 * Per-tool drawing defaults ("remembered" style settings per drawing tool).
 *
 * TradingView-like terminals remember the last-used style of every drawing
 * tool independently: editing one trend line recolors the NEXT trend line,
 * but not the next rectangle. The preset library alone cannot express that —
 * it is a single explicit template applied to every tool. This store is the
 * persisted per-tool memory; `useDrawingToolDefaultsSync` pushes it into the
 * headless drawing hook, which resolves the most specific template at
 * creation time.
 *
 * Persistence shape (localStorage, backward compatible — the whole key is
 * absent in pre-existing installs and simply yields no defaults):
 *
 *   { "version": 1, "tools": { "<toolName>": DrawingPresetStyle } }
 *
 * Malformed data is validated strictly: entries whose key is not a
 * registered drawing tool, whose style fails `validateDrawingPresetStyle`,
 * or that live in a structurally invalid container are dropped rather than
 * applied. Valid sibling entries survive partial corruption, mirroring the
 * preset-library normalization policy.
 */

export const DRAWING_TOOL_DEFAULTS_STORAGE_KEY = "drawingToolDefaults";
const STORAGE_VERSION = 1;
/** Matches MAX_PRESETS_PER_SCOPE so a corrupted file cannot grow unbounded. */
const MAX_TOOL_DEFAULT_ENTRIES = 100;

const KNOWN_TOOL_NAMES: ReadonlySet<string> = new Set(
  DRAWING_CATEGORIES.flatMap((category) => category.tools.map((tool) => tool.name)),
);

export function isDrawingToolName(name: unknown): name is string {
  return typeof name === "string" && KNOWN_TOOL_NAMES.has(name);
}

export type DrawingToolDefaults = Readonly<Record<string, DrawingPresetStyle>>;

export interface DrawingToolDefaultMutationSuccess {
  ok: true;
  value: DrawingPresetStyle;
  warnings: string[];
}

export interface DrawingToolDefaultMutationFailure {
  ok: false;
  errors: string[];
  warnings: string[];
}

export type DrawingToolDefaultMutationResult =
  | DrawingToolDefaultMutationSuccess
  | DrawingToolDefaultMutationFailure;

/**
 * Validate one persisted style entry. Unlike the interactive preset editor —
 * where a hard failure must surface to the user — persisted normalization is
 * tolerant per entry: a style that merely fails validation is dropped, not
 * fatal to the whole file.
 */
function sanitizeStoredStyle(input: unknown): DrawingPresetStyle | null {
  const validated = validateDrawingPresetStyle(input);
  return validated.ok ? validated.value : null;
}

function normalizeStoredDefaults(raw: unknown): Record<string, DrawingPresetStyle> {
  if (!isPlainObject(raw)) return {};
  const tools = raw.tools;
  if (!isPlainObject(tools)) return {};
  const output: Record<string, DrawingPresetStyle> = {};
  for (const [tool, styleInput] of Object.entries(tools)) {
    if (Object.keys(output).length >= MAX_TOOL_DEFAULT_ENTRIES) break;
    // Strict key validation: an unregistered tool name can never be applied,
    // so the entry is malformed by definition and dropped.
    if (!isDrawingToolName(tool)) continue;
    const style = sanitizeStoredStyle(styleInput);
    if (style) output[tool] = style;
  }
  return output;
}

function loadInitialDefaults(): Record<string, DrawingPresetStyle> {
  return normalizeStoredDefaults(loadPersisted<unknown>(DRAWING_TOOL_DEFAULTS_STORAGE_KEY, null));
}

let snapshot: Record<string, DrawingPresetStyle> = loadInitialDefaults();
const listeners = new Set<() => void>();

function persist(state: Record<string, DrawingPresetStyle>): void {
  savePersisted(DRAWING_TOOL_DEFAULTS_STORAGE_KEY, {
    version: STORAGE_VERSION,
    tools: state,
  });
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function mutate(next: Record<string, DrawingPresetStyle>): void {
  snapshot = next;
  persist(snapshot);
  emit();
}

export function subscribeDrawingToolDefaults(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDrawingToolDefaults(): DrawingToolDefaults {
  return snapshot;
}

export function useDrawingToolDefaults(): DrawingToolDefaults {
  return useSyncExternalStore(
    subscribeDrawingToolDefaults,
    getDrawingToolDefaults,
    getDrawingToolDefaults,
  );
}

/** Read the validated default style for one tool, or null when none is stored. */
export function getDrawingToolDefault(tool: string): DrawingPresetStyle | null {
  return snapshot[tool] ?? null;
}

/**
 * Store (or replace) the default style for one drawing tool. The style is
 * validated through the same strict pipeline as preset-library entries;
 * invalid input is rejected without touching the existing entry.
 */
export function setDrawingToolDefault(
  toolInput: unknown,
  styleInput: unknown,
): DrawingToolDefaultMutationResult {
  if (!isDrawingToolName(toolInput)) {
    return { ok: false, errors: ["unknown-drawing-tool"], warnings: [] };
  }
  const validated = validateDrawingPresetStyle(styleInput);
  if (!validated.ok) {
    return { ok: false, errors: validated.errors, warnings: validated.warnings };
  }
  mutate({ ...snapshot, [toolInput]: validated.value });
  return { ok: true, value: validated.value, warnings: validated.warnings };
}

/** Remove the stored default for one tool. No-op when none exists. */
export function clearDrawingToolDefault(toolInput: unknown): boolean {
  if (!isDrawingToolName(toolInput) || !(toolInput in snapshot)) return false;
  const next = { ...snapshot };
  delete next[toolInput];
  mutate(next);
  return true;
}

/** Test-only reset hook; production UI never calls it. */
export function resetDrawingToolDefaultsForTests(): void {
  mutate({});
}
