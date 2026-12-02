import { useSyncExternalStore } from "react";
import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";
import {
  createPresetExportJson,
  createPresetId,
  instantiateImportedPresets,
  makeUniquePresetName,
  parsePresetExportJson,
  presetScopeKey,
  validatePresetImportEntry,
} from "./import-export";
import { getIndicatorParamSchema, hasIndicatorParamSchema } from "./indicator-schema";
import {
  MAX_PRESETS_PER_SCOPE,
  isPlainObject,
  validateDrawingPresetStyle,
  validateIndicatorCalcParams,
  validateIndicatorStyleObject,
  validatePresetName,
} from "./validation";
import type {
  ChartPreset,
  DrawingPreset,
  DrawingPresetStyle,
  IndicatorPreset,
  PresetKind,
  PresetLibraryState,
} from "./types";

const STORAGE_KEY = "presets";
const STORAGE_VERSION = 1;

export interface PresetMutationSuccess<T> {
  ok: true;
  value: T;
  warnings: string[];
}

export interface PresetMutationFailure {
  ok: false;
  errors: string[];
  warnings: string[];
}

export type PresetMutationResult<T> = PresetMutationSuccess<T> | PresetMutationFailure;

function pass<T>(value: T, warnings: string[] = []): PresetMutationSuccess<T> {
  return { ok: true, value, warnings };
}

function fail<T>(errors: string[], warnings: string[] = []): PresetMutationResult<T> {
  return { ok: false, errors, warnings };
}

function emptyLibrary(): PresetLibraryState {
  return { drawing: [], indicator: [], activeDrawingPresetId: null };
}

function timestamp(): string {
  return new Date().toISOString();
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

function scopeForIndicator(indicator: string): string {
  return `indicator:${indicator}`;
}

function countInScope(state: PresetLibraryState, scope: string): number {
  if (scope === "drawing") return state.drawing.length;
  const indicator = scope.slice("indicator:".length);
  return state.indicator.filter((preset) => preset.indicator === indicator).length;
}

function namesInScope(state: PresetLibraryState, scope: string, excludeId?: string): string[] {
  if (scope === "drawing") {
    return state.drawing.filter((preset) => preset.id !== excludeId).map((preset) => preset.name);
  }
  const indicator = scope.slice("indicator:".length);
  return state.indicator
    .filter((preset) => preset.indicator === indicator && preset.id !== excludeId)
    .map((preset) => preset.name);
}

function hasDuplicateName(state: PresetLibraryState, scope: string, name: string, excludeId?: string): boolean {
  return namesInScope(state, scope, excludeId).some((existing) => sameName(existing, name));
}

function sanitizeStoredEntry(input: unknown): ChartPreset | null {
  if (!isPlainObject(input)) return null;
  const validated = validatePresetImportEntry(input);
  if (!validated.ok) return null;
  const id = typeof input.id === "string" && input.id.length > 0 && input.id.length <= 128
    ? input.id
    : createPresetId();
  const base = {
    id,
    name: validated.value.name,
    createdAt: String(input.createdAt),
    updatedAt: String(input.updatedAt),
  };
  if (validated.value.kind === "drawing") {
    return { ...base, kind: "drawing", style: validated.value.style };
  }
  return {
    ...base,
    kind: "indicator",
    indicator: validated.value.indicator,
    calcParams: [...validated.value.calcParams],
    ...(validated.value.styles ? { styles: validated.value.styles } : {}),
  };
}

/** Tolerate partial localStorage corruption by dropping invalid entries rather than disabling presets. */
function normalizeStoredLibrary(raw: unknown): PresetLibraryState {
  if (!isPlainObject(raw)) return emptyLibrary();
  const state = emptyLibrary();
  const ids = new Set<string>();

  const append = (entry: unknown) => {
    const preset = sanitizeStoredEntry(entry);
    if (!preset || ids.has(preset.id)) return;
    const scope = presetScopeKey(preset);
    if (countInScope(state, scope) >= MAX_PRESETS_PER_SCOPE) return;
    const names = namesInScope(state, scope);
    const uniqueName = makeUniquePresetName(preset.name, names);
    ids.add(preset.id);
    if (preset.kind === "drawing") state.drawing.push({ ...preset, name: uniqueName });
    else state.indicator.push({ ...preset, name: uniqueName });
  };

  if (Array.isArray(raw.drawing)) raw.drawing.forEach(append);
  if (Array.isArray(raw.indicator)) raw.indicator.forEach(append);

  const activeId = raw.activeDrawingPresetId;
  state.activeDrawingPresetId =
    typeof activeId === "string" && state.drawing.some((preset) => preset.id === activeId)
      ? activeId
      : null;
  return state;
}

function loadInitialLibrary(): PresetLibraryState {
  return normalizeStoredLibrary(loadPersisted<unknown>(STORAGE_KEY, null));
}

let snapshot: PresetLibraryState = loadInitialLibrary();
const listeners = new Set<() => void>();

function persist(state: PresetLibraryState): void {
  savePersisted(STORAGE_KEY, {
    version: STORAGE_VERSION,
    drawing: state.drawing,
    indicator: state.indicator,
    activeDrawingPresetId: state.activeDrawingPresetId,
  });
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function mutate(recipe: (previous: PresetLibraryState) => PresetLibraryState): void {
  snapshot = recipe(snapshot);
  persist(snapshot);
  emit();
}

export function subscribePresetStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPresetSnapshot(): PresetLibraryState {
  return snapshot;
}

export function usePresetSnapshot(): PresetLibraryState {
  return useSyncExternalStore(subscribePresetStore, getPresetSnapshot, getPresetSnapshot);
}

export function createDrawingPreset(
  nameInput: unknown,
  styleInput: unknown,
): PresetMutationResult<DrawingPreset> {
  const name = validatePresetName(nameInput);
  if (!name.ok) return fail(name.errors, name.warnings);
  const style = validateDrawingPresetStyle(styleInput);
  if (!style.ok) return fail(style.errors, style.warnings);
  if (countInScope(snapshot, "drawing") >= MAX_PRESETS_PER_SCOPE) return fail(["preset-scope-limit:drawing"]);
  if (hasDuplicateName(snapshot, "drawing", name.value)) return fail(["duplicate-preset-name"]);

  const now = timestamp();
  const preset: DrawingPreset = {
    id: createPresetId(),
    kind: "drawing",
    name: name.value,
    style: style.value,
    createdAt: now,
    updatedAt: now,
  };
  mutate((previous) => ({ ...previous, drawing: [preset, ...previous.drawing] }));
  return pass(preset, style.warnings);
}

export function updateDrawingPreset(
  id: string,
  styleInput: unknown,
): PresetMutationResult<DrawingPreset> {
  const existing = snapshot.drawing.find((preset) => preset.id === id);
  if (!existing) return fail(["preset-not-found"]);
  const style = validateDrawingPresetStyle(styleInput);
  if (!style.ok) return fail(style.errors, style.warnings);
  const updated: DrawingPreset = { ...existing, style: style.value, updatedAt: timestamp() };
  mutate((previous) => ({
    ...previous,
    drawing: previous.drawing.map((preset) => (preset.id === id ? updated : preset)),
  }));
  return pass(updated, style.warnings);
}

type ValidatedIndicatorPayload = {
  calcParams: number[];
  styles?: Record<string, unknown>;
};

function validateIndicatorPayload(
  indicator: string,
  calcParamsInput: unknown,
  stylesInput: unknown,
): PresetMutationResult<ValidatedIndicatorPayload> {
  if (!hasIndicatorParamSchema(indicator)) return fail<ValidatedIndicatorPayload>([`unknown-indicator-schema:${indicator}`]);
  const schema = getIndicatorParamSchema(indicator);
  const calcParams = validateIndicatorCalcParams(calcParamsInput, schema);
  if (!calcParams.ok) return fail(calcParams.errors, calcParams.warnings);
  const styles = validateIndicatorStyleObject(stylesInput);
  if (!styles.ok) return fail(styles.errors, styles.warnings);
  return pass(
    {
      calcParams: calcParams.value,
      ...(styles.value ? { styles: styles.value } : {}),
    },
    [...calcParams.warnings, ...styles.warnings],
  );
}

export function createIndicatorPreset(
  nameInput: unknown,
  indicatorInput: unknown,
  calcParamsInput: unknown,
  stylesInput?: unknown,
): PresetMutationResult<IndicatorPreset> {
  const name = validatePresetName(nameInput);
  if (!name.ok) return fail(name.errors, name.warnings);
  if (typeof indicatorInput !== "string" || !indicatorInput.trim()) return fail(["invalid-indicator-name"]);
  const indicator = indicatorInput.trim();
  const scope = scopeForIndicator(indicator);
  if (countInScope(snapshot, scope) >= MAX_PRESETS_PER_SCOPE) return fail([`preset-scope-limit:${scope}`]);
  if (hasDuplicateName(snapshot, scope, name.value)) return fail(["duplicate-preset-name"]);
  const payload = validateIndicatorPayload(indicator, calcParamsInput, stylesInput);
  if (!payload.ok) return fail(payload.errors, payload.warnings);

  const now = timestamp();
  const preset: IndicatorPreset = {
    id: createPresetId(),
    kind: "indicator",
    name: name.value,
    indicator,
    calcParams: payload.value.calcParams,
    ...(payload.value.styles ? { styles: payload.value.styles } : {}),
    createdAt: now,
    updatedAt: now,
  };
  mutate((previous) => ({ ...previous, indicator: [preset, ...previous.indicator] }));
  return pass(preset, payload.warnings);
}

export function updateIndicatorPreset(
  id: string,
  calcParamsInput: unknown,
  stylesInput?: unknown,
): PresetMutationResult<IndicatorPreset> {
  const existing = snapshot.indicator.find((preset) => preset.id === id);
  if (!existing) return fail(["preset-not-found"]);
  const payload = validateIndicatorPayload(existing.indicator, calcParamsInput, stylesInput);
  if (!payload.ok) return fail(payload.errors, payload.warnings);
  const updated: IndicatorPreset = {
    ...existing,
    calcParams: payload.value.calcParams,
    ...(payload.value.styles ? { styles: payload.value.styles } : {}),
    updatedAt: timestamp(),
  };
  if (!payload.value.styles) delete updated.styles;
  mutate((previous) => ({
    ...previous,
    indicator: previous.indicator.map((preset) => (preset.id === id ? updated : preset)),
  }));
  return pass(updated, payload.warnings);
}

export function renamePreset(
  kind: PresetKind,
  id: string,
  nameInput: unknown,
): PresetMutationResult<ChartPreset> {
  const name = validatePresetName(nameInput);
  if (!name.ok) return fail(name.errors, name.warnings);
  const collection = kind === "drawing" ? snapshot.drawing : snapshot.indicator;
  const existing = collection.find((preset) => preset.id === id);
  if (!existing) return fail(["preset-not-found"]);
  const scope = presetScopeKey(existing);
  if (hasDuplicateName(snapshot, scope, name.value, id)) return fail(["duplicate-preset-name"]);
  const updated = { ...existing, name: name.value, updatedAt: timestamp() } as ChartPreset;
  mutate((previous) => ({
    ...previous,
    [kind]: (previous[kind] as ChartPreset[]).map((preset) => (preset.id === id ? updated : preset)),
  }) as PresetLibraryState);
  return pass(updated);
}

export function deletePreset(kind: PresetKind, id: string): PresetMutationResult<ChartPreset> {
  const collection = kind === "drawing" ? snapshot.drawing : snapshot.indicator;
  const existing = collection.find((preset) => preset.id === id);
  if (!existing) return fail(["preset-not-found"]);
  mutate((previous) => ({
    ...previous,
    drawing: kind === "drawing" ? previous.drawing.filter((preset) => preset.id !== id) : previous.drawing,
    indicator: kind === "indicator" ? previous.indicator.filter((preset) => preset.id !== id) : previous.indicator,
    activeDrawingPresetId:
      kind === "drawing" && previous.activeDrawingPresetId === id ? null : previous.activeDrawingPresetId,
  }));
  return pass(existing);
}

export function setActiveDrawingPreset(id: string | null): void {
  if (id !== null && !snapshot.drawing.some((preset) => preset.id === id)) return;
  if (snapshot.activeDrawingPresetId === id) return;
  mutate((previous) => ({ ...previous, activeDrawingPresetId: id }));
}

export interface ImportPresetsResult {
  imported: number;
  presets: ChartPreset[];
}

export function importPresetLibraryJson(text: unknown): PresetMutationResult<ImportPresetsResult> {
  const parsed = parsePresetExportJson(text);
  if (!parsed.ok) return fail(parsed.errors, parsed.warnings);
  const materialized = instantiateImportedPresets(parsed.value.presets, { existing: [...snapshot.drawing, ...snapshot.indicator] });
  if (!materialized.ok) return fail(materialized.errors, [...parsed.warnings, ...materialized.warnings]);
  const presets = materialized.value;
  if (presets.length > 0) {
    mutate((previous) => ({
      ...previous,
      drawing: [
        ...presets.filter((preset): preset is DrawingPreset => preset.kind === "drawing"),
        ...previous.drawing,
      ],
      indicator: [
        ...presets.filter((preset): preset is IndicatorPreset => preset.kind === "indicator"),
        ...previous.indicator,
      ],
    }));
  }
  return pass({ imported: presets.length, presets }, [...new Set(parsed.warnings)]);
}

export function exportPresetLibraryJson(filter: {
  kind?: PresetKind;
  indicator?: string;
  ids?: readonly string[];
} = {}): string {
  let presets: ChartPreset[] = filter.kind === "indicator" ? snapshot.indicator : snapshot.drawing;
  if (!filter.kind) presets = [...snapshot.drawing, ...snapshot.indicator];
  if (filter.indicator) {
    presets = presets.filter((preset) => preset.kind === "indicator" && preset.indicator === filter.indicator);
  }
  if (filter.ids) {
    const ids = new Set(filter.ids);
    presets = presets.filter((preset) => ids.has(preset.id));
  }
  return createPresetExportJson(presets);
}

/** Test-only reset hook; production UI never calls it. */
export function resetPresetStoreForTests(): void {
  snapshot = emptyLibrary();
  persist(snapshot);
  emit();
}
