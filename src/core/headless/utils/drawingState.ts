import { DRAWING_CATEGORIES } from "../data/drawings";

/** Declarative drawing entry shared by layout, backup, and share-state code. */
export interface PortableDrawingPoint {
  timestamp?: number;
  dataIndex?: number;
  value: number;
}

export interface PortableDrawingEntry {
  name: string;
  points: PortableDrawingPoint[];
  styles?: unknown;
  extendData?: unknown;
  lock?: boolean;
  visible?: boolean;
  mode?: string;
  paneId?: string;
  zLevel?: number;
}

export const MAX_PORTABLE_DRAWINGS = 100;
export const MAX_DRAWING_POINTS = 24;
const MAX_JSON_DEPTH = 8;
const MAX_JSON_NODES = 500;
const MAX_OBJECT_KEYS = 80;
const MAX_ARRAY_ITEMS = 120;
const MAX_STRING_CHARS = 4_000;

const DRAWING_TOOL_NAMES = new Set(
  DRAWING_CATEGORIES.flatMap((category) => category.tools.map((tool) => tool.name)),
);
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeJsonValue(
  input: unknown,
  depth: number,
  budget: { nodes: number },
): unknown | undefined {
  if (input === null || typeof input === "boolean") return input;
  if (typeof input === "number") return Number.isFinite(input) ? input : undefined;
  if (typeof input === "string") {
    return input.length <= MAX_STRING_CHARS && !CONTROL_CHARS.test(input) ? input : undefined;
  }
  if (depth > MAX_JSON_DEPTH || budget.nodes <= 0) return undefined;
  budget.nodes -= 1;
  if (Array.isArray(input)) {
    if (input.length > MAX_ARRAY_ITEMS) return undefined;
    const output: unknown[] = [];
    for (const item of input) {
      const normalized = normalizeJsonValue(item, depth + 1, budget);
      if (normalized === undefined) return undefined;
      output.push(normalized);
    }
    return output;
  }
  if (!isRecord(input)) return undefined;
  if (Object.keys(input).length > MAX_OBJECT_KEYS) return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (PROTOTYPE_KEYS.has(key) || key.length > 120 || CONTROL_CHARS.test(key)) return undefined;
    const normalized = normalizeJsonValue(value, depth + 1, budget);
    if (normalized === undefined) return undefined;
    output[key] = normalized;
  }
  return output;
}

function normalizePoint(input: unknown): PortableDrawingPoint | null {
  if (!isRecord(input)) return null;
  const { timestamp, dataIndex, value } = input;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const output: PortableDrawingPoint = { value };
  if (timestamp !== undefined) {
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null;
    output.timestamp = timestamp;
  }
  if (dataIndex !== undefined) {
    if (typeof dataIndex !== "number" || !Number.isFinite(dataIndex)) return null;
    output.dataIndex = dataIndex;
  }
  return output.timestamp !== undefined || output.dataIndex !== undefined ? output : null;
}

/** Validate one portable drawing without copying unknown top-level or nested keys. */
export function normalizePortableDrawingEntry(input: unknown): PortableDrawingEntry | null {
  if (!isRecord(input)) return null;
  const allowed = new Set([
    "name",
    "points",
    "styles",
    "extendData",
    "lock",
    "visible",
    "mode",
    "paneId",
    "zLevel",
  ]);
  if (Object.keys(input).some((key) => !allowed.has(key))) return null;
  if (typeof input.name !== "string" || !DRAWING_TOOL_NAMES.has(input.name)) return null;
  if (!Array.isArray(input.points) || input.points.length === 0 || input.points.length > MAX_DRAWING_POINTS) {
    return null;
  }
  const points = input.points.map(normalizePoint);
  if (points.some((point) => point === null)) return null;

  const output: PortableDrawingEntry = {
    name: input.name,
    points: points as PortableDrawingPoint[],
  };
  const budget = { nodes: MAX_JSON_NODES };
  if (input.styles !== undefined) {
    const styles = normalizeJsonValue(input.styles, 0, budget);
    if (styles === undefined) return null;
    output.styles = styles;
  }
  if (input.extendData !== undefined) {
    const extendData = normalizeJsonValue(input.extendData, 0, budget);
    if (extendData === undefined) return null;
    output.extendData = extendData;
  }
  if (input.lock !== undefined) {
    if (typeof input.lock !== "boolean") return null;
    output.lock = input.lock;
  }
  if (input.visible !== undefined) {
    if (typeof input.visible !== "boolean") return null;
    output.visible = input.visible;
  }
  if (input.mode !== undefined) {
    if (typeof input.mode !== "string" || input.mode.length > 32 || CONTROL_CHARS.test(input.mode)) return null;
    output.mode = input.mode;
  }
  if (input.paneId !== undefined) {
    if (typeof input.paneId !== "string" || input.paneId.length > 80 || CONTROL_CHARS.test(input.paneId)) return null;
    output.paneId = input.paneId;
  }
  if (input.zLevel !== undefined) {
    if (typeof input.zLevel !== "number" || !Number.isFinite(input.zLevel)) return null;
    output.zLevel = input.zLevel;
  }
  return output;
}

/** Validate an ordered portable drawing list wholesale. */
export function normalizePortableDrawingEntries(input: unknown): PortableDrawingEntry[] | null {
  if (!Array.isArray(input) || input.length > MAX_PORTABLE_DRAWINGS) return null;
  const output: PortableDrawingEntry[] = [];
  for (const candidate of input) {
    const normalized = normalizePortableDrawingEntry(candidate);
    if (!normalized) return null;
    output.push(normalized);
  }
  return output;
}
