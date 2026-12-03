import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";

const STORAGE_KEY = "indicators";

export interface PersistedChartIndicators {
  main: string[];
  sub: string[];
  /** Indicator name → calcParams values */
  params: Record<string, number[]>;
  /**
   * Sparse visibility overrides keyed by indicator id (`main_<name>` /
   * `sub_<name>`). Only `false` entries are meaningful — an absent key is the
   * visible default. Optional for backward compatibility: state persisted
   * before visibility tracking has no key at all.
   */
  visibility?: Record<string, boolean>;
}

const INDICATOR_ID_PATTERN = /^(main|sub)_.{1,80}$/;
const MAX_VISIBILITY_ENTRIES = 200;

/** Validate/normalize a sparse visibility map. `true` entries are the default and dropped. */
export function sanitizeIndicatorVisibility(value: unknown): Record<string, boolean> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).filter(
    ([id, visible]) => INDICATOR_ID_PATTERN.test(id) && visible === false,
  );
  if (entries.length === 0) return undefined;
  const result: Record<string, boolean> = {};
  for (const [id, visible] of entries.slice(0, MAX_VISIBILITY_ENTRIES)) {
    // defineProperty rather than assignment: a crafted `__proto__`-flavoured
    // id must never mutate the prototype chain, even though the id pattern
    // already requires a main_/sub_ prefix.
    Object.defineProperty(result, id, {
      value: visible,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

const DEFAULT_INDICATORS: PersistedChartIndicators = {
  main: ["MA"],
  sub: ["VOL"],
  params: {},
};

function sanitizeIndicatorList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  // Empty arrays are meaningful: they are how a user persists having removed
  // every main/sub indicator. Only malformed entries are repaired here.
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0 || item.length > 128 || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

function sanitizeParams(value: unknown): Record<string, number[]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const result: Record<string, number[]> = {};
  for (const [name, params] of Object.entries(value)) {
    if (
      name === "__proto__" ||
      name === "constructor" ||
      name === "prototype" ||
      !Array.isArray(params) ||
      params.length > 64 ||
      params.some((param) => typeof param !== "number" || !Number.isFinite(param))
    ) {
      continue;
    }
    result[name] = [...params];
  }
  return result;
}

export function loadPersistedIndicators(): PersistedChartIndicators {
  const raw = loadPersisted<Partial<PersistedChartIndicators> | null>(STORAGE_KEY, null);
  if (!raw || typeof raw !== "object") return { ...DEFAULT_INDICATORS, params: {} };

  const visibility = sanitizeIndicatorVisibility(raw.visibility);
  return {
    main: sanitizeIndicatorList(raw.main, DEFAULT_INDICATORS.main),
    sub: sanitizeIndicatorList(raw.sub, DEFAULT_INDICATORS.sub),
    params: sanitizeParams(raw.params),
    ...(visibility ? { visibility } : {}),
  };
}

export function savePersistedIndicators(state: PersistedChartIndicators): void {
  savePersisted(STORAGE_KEY, state);
}

export function savePersistedIndicatorLists(main: string[], sub: string[]): void {
  const current = loadPersistedIndicators();
  savePersistedIndicators({ ...current, main, sub });
}

export function savePersistedIndicatorParams(name: string, params: number[]): void {
  const current = loadPersistedIndicators();
  savePersistedIndicators({
    ...current,
    params: { ...current.params, [name]: params },
  });
}

export function getPersistedIndicatorParams(name: string): number[] | undefined {
  return loadPersistedIndicators().params[name];
}

/**
 * Replace the persisted visibility overrides with the provider's sparse
 * mirror (`main_<name>`/`sub_<name>` → false). An empty/invalid map clears
 * the persisted overrides; every other indicator field is preserved.
 */
export function savePersistedIndicatorVisibility(visibility: Record<string, boolean>): void {
  const current = loadPersistedIndicators();
  const sanitized = sanitizeIndicatorVisibility(visibility);
  const next: PersistedChartIndicators = { ...current };
  if (sanitized) next.visibility = sanitized;
  else delete next.visibility;
  savePersistedIndicators(next);
}

export function getPersistedIndicatorVisibility(): Record<string, boolean> | undefined {
  return loadPersistedIndicators().visibility;
}
  