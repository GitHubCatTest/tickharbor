import {
  DRAWING_CATEGORIES,
  type DrawingToolCategory,
} from "@/core/headless/data/drawings";

/**
 * Namespace used inside klinecharts' supported `extendData` bag for object-tree
 * metadata. Keeping the label in the overlay payload means it participates in
 * the existing undo/redo and layout serialization paths instead of needing a
 * parallel id-keyed store.
 */
export const OBJECT_TREE_METADATA_KEY = "objectTree";
export const OBJECT_TREE_LABEL_MAX_LENGTH = 80;

/** Minimal overlay shape consumed by the object-tree model. */
export interface ObjectTreeOverlayLike {
  id: string;
  /** klinecharts overlay type/template name (not a user-facing title). */
  name: string;
  paneId: string;
  locked: boolean;
  visible: boolean;
  extendData?: unknown;
}

export interface ObjectTreeItem {
  id: string;
  name: string;
  paneId: string;
  locked: boolean;
  visible: boolean;
  categoryKey: string;
  typeLabel: string;
  customLabel?: string;
  displayLabel: string;
  /** False when existing extendData is not a plain object we can safely merge into. */
  canRename: boolean;
  /** Original chart order within the drawing group. */
  sourceIndex: number;
}

export interface ObjectTreeGroup {
  key: string;
  label: string;
  items: ObjectTreeItem[];
  totalCount: number;
  visibleCount: number;
  hiddenCount: number;
  lockedCount: number;
}

export type ObjectTreeLabelWriteResult =
  | { supported: true; changed: boolean; extendData: unknown }
  | { supported: false; changed: false; extendData: unknown };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Normalize a user-supplied object label. Whitespace is collapsed so a label
 * cannot become visually empty or multi-line inside the dense tree row.
 */
export function normalizeObjectTreeLabel(
  value: string,
  maxLength = OBJECT_TREE_LABEL_MAX_LENGTH,
): string {
  const collapsed = value.trim().replace(/\s+/g, " ");
  return Array.from(collapsed).slice(0, maxLength).join("");
}

/** Read the custom label from overlay extendData, returning undefined when absent/invalid. */
export function readObjectTreeLabel(extendData: unknown): string | undefined {
  if (!isPlainRecord(extendData)) return undefined;
  const metadata = extendData[OBJECT_TREE_METADATA_KEY];
  if (!isPlainRecord(metadata)) return undefined;
  const label = metadata.label;
  if (typeof label !== "string") return undefined;
  const normalized = normalizeObjectTreeLabel(label);
  return normalized.length > 0 ? normalized : undefined;
}

/**
 * Whether a label can be merged without destroying existing extendData.
 * Primitive/array payloads may be meaningful to a custom overlay, so those are
 * deliberately treated as non-renameable instead of being overwritten.
 */
export function canWriteObjectTreeLabel(extendData: unknown): boolean {
  if (extendData == null) return true;
  if (!isPlainRecord(extendData)) return false;
  const metadata = extendData[OBJECT_TREE_METADATA_KEY];
  return metadata == null || isPlainRecord(metadata);
}

/**
 * Return a new extendData value with the object-tree label applied.
 *
 * Clearing writes `label: null` rather than deleting the key: klinecharts v10
 * deep-merges object values in `overrideOverlay`, so an absent nested key would
 * not remove the old key from the live overlay. The reader treats null as no
 * label, while all unrelated extendData keys are preserved. The input object is
 * never mutated.
 */
export function writeObjectTreeLabel(
  extendData: unknown,
  value: string,
  maxLength = OBJECT_TREE_LABEL_MAX_LENGTH,
): ObjectTreeLabelWriteResult {
  if (!canWriteObjectTreeLabel(extendData)) {
    return { supported: false, changed: false, extendData };
  }

  const label = normalizeObjectTreeLabel(value, maxLength);
  const base: Record<string, unknown> = isPlainRecord(extendData)
    ? { ...extendData }
    : {};
  const currentMetadata = isPlainRecord(base[OBJECT_TREE_METADATA_KEY])
    ? { ...(base[OBJECT_TREE_METADATA_KEY] as Record<string, unknown>) }
    : {};
  const currentLabel =
    typeof currentMetadata.label === "string"
      ? normalizeObjectTreeLabel(currentMetadata.label, maxLength)
      : undefined;

  if (label.length > 0) {
    if (currentLabel === label) {
      return { supported: true, changed: false, extendData };
    }
    return {
      supported: true,
      changed: true,
      extendData: {
        ...base,
        [OBJECT_TREE_METADATA_KEY]: { ...currentMetadata, label },
      },
    };
  }

  if (currentLabel === undefined) {
    return { supported: true, changed: false, extendData };
  }
  return {
    supported: true,
    changed: true,
    extendData: {
      ...base,
      [OBJECT_TREE_METADATA_KEY]: { ...currentMetadata, label: null },
    },
  };
}

/** Resolve the drawing taxonomy category for an overlay type name. */
export function objectTreeCategoryKey(
  overlayName: string,
  categories: readonly DrawingToolCategory[] = DRAWING_CATEGORIES,
): string {
  for (const category of categories) {
    if (category.tools.some((tool) => tool.name === overlayName)) {
      return category.key;
    }
  }
  return "other";
}

/** Human-readable fallback for an unknown/camelCase overlay type. */
export function humanizeObjectTreeTypeName(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!words) return name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface BuildObjectTreeGroupsOptions {
  categories?: readonly DrawingToolCategory[];
  formatTypeLabel?: (overlayName: string) => string;
  formatCategoryLabel?: (categoryKey: string) => string;
}

/**
 * Build grouped view models in canonical drawing-category order. Items keep
 * their original chart order inside each group; unknown/custom drawing types
 * are placed in a final "other" group rather than being dropped.
 */
export function buildObjectTreeGroups(
  overlays: readonly ObjectTreeOverlayLike[],
  options: BuildObjectTreeGroupsOptions = {},
): ObjectTreeGroup[] {
  const categories = options.categories ?? DRAWING_CATEGORIES;
  const formatTypeLabel = options.formatTypeLabel ?? humanizeObjectTreeTypeName;
  const formatCategoryLabel =
    options.formatCategoryLabel ?? humanizeObjectTreeTypeName;

  const items = overlays.map((overlay, sourceIndex): ObjectTreeItem => {
    const customLabel = readObjectTreeLabel(overlay.extendData);
    const typeLabel = formatTypeLabel(overlay.name);
    return {
      id: overlay.id,
      name: overlay.name,
      paneId: overlay.paneId,
      locked: overlay.locked,
      visible: overlay.visible,
      categoryKey: objectTreeCategoryKey(overlay.name, categories),
      typeLabel,
      customLabel,
      displayLabel: customLabel ?? typeLabel,
      canRename: canWriteObjectTreeLabel(overlay.extendData),
      sourceIndex,
    };
  });

  const byKey = new Map<string, ObjectTreeItem[]>();
  for (const item of items) {
    const existing = byKey.get(item.categoryKey);
    if (existing) existing.push(item);
    else byKey.set(item.categoryKey, [item]);
  }

  const categoryRank = new Map(categories.map((category, index) => [category.key, index]));
  return [...byKey.entries()]
    .sort(([a], [b]) => {
      const rankA = categoryRank.get(a) ?? categories.length;
      const rankB = categoryRank.get(b) ?? categories.length;
      if (rankA !== rankB) return rankA - rankB;
      return a.localeCompare(b);
    })
    .map(([key, groupItems]) => {
      const visibleCount = groupItems.filter((item) => item.visible).length;
      const lockedCount = groupItems.filter((item) => item.locked).length;
      return {
        key,
        label: formatCategoryLabel(key),
        items: groupItems,
        totalCount: groupItems.length,
        visibleCount,
        hiddenCount: groupItems.length - visibleCount,
        lockedCount,
      };
    });
}

/** Ids of currently visible objects, in tree order. Used by clear-visible. */
export function visibleObjectTreeIds(groups: readonly ObjectTreeGroup[]): string[] {
  return groups.flatMap((group) =>
    group.items.filter((item) => item.visible).map((item) => item.id),
  );
}
