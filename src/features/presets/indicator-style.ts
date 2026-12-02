export type IndicatorStyleObject = Record<string, unknown>;

export interface IndicatorFigureLike {
  key: string;
  title?: string;
  type?: string;
}

export type IndicatorStyleArrayKey = "lines" | "bars" | "circles" | "texts";

export interface IndicatorStyleSlot {
  key: string;
  label: string;
  type: "line" | "bar" | "circle" | "text";
  arrayKey: IndicatorStyleArrayKey;
  index: number;
}

const TYPE_TO_ARRAY_KEY: Record<IndicatorStyleSlot["type"], IndicatorStyleArrayKey> = {
  line: "lines",
  bar: "bars",
  circle: "circles",
  text: "texts",
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as T;
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, cloneValue(child)]),
    ) as T;
  }
  return value;
}

function mergePlain(base: unknown, override: unknown): unknown {
  if (!isObject(base) || !isObject(override)) {
    return override === undefined ? cloneValue(base) : cloneValue(override);
  }
  const output: Record<string, unknown> = { ...cloneValue(base) };
  for (const [key, value] of Object.entries(override)) {
    output[key] = key in output ? mergePlain(output[key], value) : cloneValue(value);
  }
  return output;
}

function arrayAt(object: unknown, key: IndicatorStyleArrayKey): unknown[] {
  if (!isObject(object)) return [];
  const value = object[key];
  return Array.isArray(value) ? value : [];
}

function styleAt(array: unknown[], index: number): Record<string, unknown> {
  if (array.length === 0) return {};
  const value = array[index % array.length];
  return isObject(value) ? value : {};
}

/** Resolve figure positions to the style-array index klinecharts uses when rendering. */
export function buildIndicatorStyleSlots(figures: IndicatorFigureLike[]): IndicatorStyleSlot[] {
  const counts: Record<IndicatorStyleArrayKey, number> = {
    lines: 0,
    bars: 0,
    circles: 0,
    texts: 0,
  };
  const slots: IndicatorStyleSlot[] = [];
  for (const figure of figures) {
    const type = (figure.type ?? "line") as IndicatorStyleSlot["type"];
    if (!(type in TYPE_TO_ARRAY_KEY)) continue;
    const arrayKey = TYPE_TO_ARRAY_KEY[type];
    const index = counts[arrayKey]++;
    const label = (figure.title ?? figure.key).trim().replace(/:\s*$/, "") || figure.key;
    slots.push({ key: figure.key, label, type, arrayKey, index });
  }
  return slots;
}

/**
 * Read the style exactly with klinecharts' modulo semantics: when a custom
 * array exists it replaces the default array and entries repeat by index.
 */
export function readIndicatorArrayEntry(
  defaultStyles: unknown,
  overrideStyles: unknown,
  arrayKey: IndicatorStyleArrayKey,
  index: number,
): Record<string, unknown> {
  const overrideArray = arrayAt(overrideStyles, arrayKey);
  if (overrideArray.length > 0) return cloneValue(styleAt(overrideArray, index));
  const defaultArray = arrayAt(defaultStyles, arrayKey);
  return cloneValue(styleAt(defaultArray, index));
}

export function resolveIndicatorSlotStyles(
  defaultStyles: unknown,
  overrideStyles: unknown,
  slots: IndicatorStyleSlot[],
): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    slots.map((slot) => [
      slot.key,
      readIndicatorArrayEntry(defaultStyles, overrideStyles, slot.arrayKey, slot.index),
    ]),
  );
}

/**
 * Merge one figure edit into an indicator style override. The target array is
 * materialized to the number of figures of that type first. This preserves the
 * effective style of every other figure: expanding an array would otherwise
 * change klinecharts' modulo indexing and accidentally recolor unrelated series.
 */
export function writeIndicatorSeriesStyle(
  overrideStyles: unknown,
  defaultStyles: unknown,
  slots: IndicatorStyleSlot[],
  slotKey: string,
  edit: Record<string, unknown>,
): IndicatorStyleObject {
  const slot = slots.find((item) => item.key === slotKey);
  const base = isObject(overrideStyles) ? cloneValue(overrideStyles) : {};
  if (!slot) return base;

  const typeSlots = slots
    .filter((item) => item.arrayKey === slot.arrayKey)
    .sort((a, b) => a.index - b.index);
  const count = typeSlots[typeSlots.length - 1].index + 1;
  const nextArray: Record<string, unknown>[] = [];
  for (let index = 0; index < count; index += 1) {
    nextArray[index] = readIndicatorArrayEntry(defaultStyles, overrideStyles, slot.arrayKey, index);
  }
  nextArray[slot.index] = mergePlain(nextArray[slot.index], edit) as Record<string, unknown>;
  return { ...base, [slot.arrayKey]: nextArray };
}
