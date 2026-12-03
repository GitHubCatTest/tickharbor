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
  /**
   * Optional drawing anchor points (`Array<Partial<Point>>` in klinecharts).
   * When present, per-object metadata (point count, single-point price) is
   * extracted for display. Omitted points simply yield no metadata.
   */
  points?: unknown;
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
  /**
   * Number of anchor points the drawing currently has, when the input carried
   * points. `undefined` when the host did not supply point data.
   */
  pointCount?: number;
  /**
   * Price/value of the anchor point for single-point drawings (horizontal
   * lines and similar). Only populated when the drawing has exactly one point
   * with a finite numeric value — multi-point shapes intentionally expose no
   * single price rather than a misleading one.
   */
  singlePointValue?: number;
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
    const pointMeta = extractObjectTreePointMeta(overlay.points);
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
      ...(pointMeta
        ? {
            pointCount: pointMeta.pointCount,
            ...(pointMeta.singlePointValue !== undefined
              ? { singlePointValue: pointMeta.singlePointValue }
              : {}),
          }
        : {}),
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

// ─── Point metadata ────────────────────────────────────────────────────────

export interface ObjectTreePointMeta {
  pointCount: number;
  singlePointValue?: number;
}

/**
 * Extract display metadata from a klinecharts overlay `points` array. The
 * input is deliberately `unknown` because hosts pass live overlay objects
 * whose points may be missing, partial, or mid-drawing; anything that is not
 * an array yields no metadata instead of throwing.
 *
 * `singlePointValue` is only populated for exactly-one-point drawings with a
 * finite numeric value — the price level of a horizontal line is meaningful,
 * while one arbitrary endpoint of a multi-point shape is not.
 */
export function extractObjectTreePointMeta(
  points: unknown,
): ObjectTreePointMeta | undefined {
  if (!Array.isArray(points)) return undefined;
  const meta: ObjectTreePointMeta = { pointCount: points.length };
  if (points.length === 1) {
    const value = (points[0] as { value?: unknown } | null)?.value;
    if (typeof value === "number" && Number.isFinite(value)) {
      meta.singlePointValue = value;
    }
  }
  return meta;
}

// ─── Multi-selection helpers ───────────────────────────────────────────────

/**
 * Toggle one id in a multi-selection, preserving the existing order of the
 * remaining ids. Pure: the input array is never mutated.
 */
export function toggleObjectTreeSelectionId(
  selected: readonly string[],
  id: string,
): string[] {
  return selected.includes(id)
    ? selected.filter((entry) => entry !== id)
    : [...selected, id];
}

/**
 * Compute a shift-click range selection over `orderedIds` (the visual row
 * order) from `anchorId` to `targetId`, inclusive. When the anchor is not
 * part of the order — for example the first shift-click before any plain
 * click — only the target is selected, matching native list behavior.
 */
export function rangeObjectTreeSelection(
  orderedIds: readonly string[],
  anchorId: string | null | undefined,
  targetId: string,
): string[] {
  const targetIndex = orderedIds.indexOf(targetId);
  if (targetIndex === -1) return [];
  const anchorIndex = anchorId != null ? orderedIds.indexOf(anchorId) : -1;
  if (anchorIndex === -1) return [targetId];
  const from = Math.min(anchorIndex, targetIndex);
  const to = Math.max(anchorIndex, targetIndex);
  return orderedIds.slice(from, to + 1);
}

// ─── Z-order helpers ───────────────────────────────────────────────────────

export interface ObjectTreeZOrderOverlay {
  id: string;
  paneId: string;
  zLevel: number;
}

export interface ObjectTreeZOrderPatch {
  id: string;
  zLevel: number;
}

/**
 * Compute zLevel overrides that move `targetIds` in front of (or behind)
 * every non-target overlay in their pane, preserving the targets' existing
 * relative order. klinecharts sorts overlays per pane by the numeric
 * `zLevel` (default: append order) and re-sorts when an override changes it,
 * so ordering is expressed purely through zLevel values — no overlay instance
 * is recreated and no geometry is touched.
 *
 * Deliberately a no-op (empty patch list) for a pane when:
 * - the pane has no non-target overlays to order against, or
 * - every target already satisfies the direction (all above/below all
 *   non-targets), so repeated invocations do not pile up no-op undo entries.
 *
 * Only targets whose zLevel actually changes appear in the result.
 */
export function computeObjectTreeZOrderPatches(
  overlays: readonly ObjectTreeZOrderOverlay[],
  targetIds: readonly string[],
  direction: "front" | "back",
): ObjectTreeZOrderPatch[] {
  const targetIdSet = new Set(targetIds);
  const byPane = new Map<string, ObjectTreeZOrderOverlay[]>();
  for (const overlay of overlays) {
    const list = byPane.get(overlay.paneId);
    if (list) list.push(overlay);
    else byPane.set(overlay.paneId, [overlay]);
  }

  const patches: ObjectTreeZOrderPatch[] = [];
  for (const paneOverlays of byPane.values()) {
    const targets = paneOverlays
      .filter((overlay) => targetIdSet.has(overlay.id))
      // Stable ascending sort: ties keep input (creation) order, so equal
      // zLevels cannot scramble the targets' relative stacking.
      .sort((a, b) => a.zLevel - b.zLevel);
    if (targets.length === 0) continue;
    const nonTargetZLevels = paneOverlays
      .filter((overlay) => !targetIdSet.has(overlay.id))
      .map((overlay) => overlay.zLevel);
    if (nonTargetZLevels.length === 0) continue;

    const boundary = direction === "front"
      ? Math.max(...nonTargetZLevels)
      : Math.min(...nonTargetZLevels);

    if (direction === "front") {
      const lowestTarget = targets[0].zLevel;
      if (lowestTarget > boundary) continue; // already in front
      targets.forEach((target, index) => {
        const zLevel = boundary + 1 + index;
        if (target.zLevel !== zLevel) patches.push({ id: target.id, zLevel });
      });
    } else {
      const highestTarget = targets[targets.length - 1].zLevel;
      if (highestTarget < boundary) continue; // already at back
      targets.forEach((target, index) => {
        const zLevel = boundary - targets.length + index;
        if (target.zLevel !== zLevel) patches.push({ id: target.id, zLevel });
      });
    }
  }
  return patches;
}

/**
 * Compute zLevel overrides that move `targetIds` exactly ONE step up
 * ("forward") or down ("backward") in their pane's stacking order — the
 * incremental counterpart of {@link computeObjectTreeZOrderPatches}.
 *
 * Step semantics: each target crosses the nearest non-target overlay
 * currently above it (forward) or below it (backward) in the stable
 * zLevel ordering. Other targets are skipped while scanning, so a
 * multi-selection moves as a loose unit instead of its members crossing
 * each other. A target with no non-target overlay left to cross does not
 * move and produces no patch — repeated invocations never pile up no-op
 * undo entries.
 *
 * New zLevels are distributed inside the open interval between the crossed
 * neighbour and the nearest strictly-further zLevel boundary, so one step
 * never overtakes more than one strict stacking position. When no further
 * boundary exists the targets are spaced by whole steps beyond the
 * neighbour; because overlays tied at the neighbour's exact zLevel are
 * indistinguishable in stacking terms, crossing the neighbour then also
 * crosses its tie group — this is the documented, honest tie behavior, and
 * undo restores exact before/after values either way.
 *
 * Only drawing-group overlays are ever patched; foreign overlays (order
 * lines, alert lines) participate as ordering obstacles but are never
 * rewritten.
 */
export function computeObjectTreeZOrderStepPatches(
  overlays: readonly ObjectTreeZOrderOverlay[],
  targetIds: readonly string[],
  direction: "forward" | "backward",
): ObjectTreeZOrderPatch[] {
  const targetIdSet = new Set(targetIds);
  const byPane = new Map<string, ObjectTreeZOrderOverlay[]>();
  for (const overlay of overlays) {
    const list = byPane.get(overlay.paneId);
    if (list) list.push(overlay);
    else byPane.set(overlay.paneId, [overlay]);
  }

  const patches: ObjectTreeZOrderPatch[] = [];
  for (const paneOverlays of byPane.values()) {
    // Array.prototype.sort is stable in modern JS, so equal zLevels keep
    // their input (creation) order — the same tie order klinecharts paints.
    const ordered = [...paneOverlays].sort((a, b) => a.zLevel - b.zLevel);
    const isTarget = (overlay: ObjectTreeZOrderOverlay) => targetIdSet.has(overlay.id);
    if (!ordered.some(isTarget)) continue;
    if (!ordered.some((overlay) => !isTarget(overlay))) continue;

    const forward = direction === "forward";
    // Group targets by the neighbour they cross, targets in ascending
    // positional order inside each group so their relative stacking is
    // preserved by ascending zLevel assignments.
    const groups = new Map<number, number[]>();
    for (let index = 0; index < ordered.length; index += 1) {
      if (!isTarget(ordered[index])) continue;
      let scan = index + (forward ? 1 : -1);
      while (scan >= 0 && scan < ordered.length && isTarget(ordered[scan])) {
        scan += forward ? 1 : -1;
      }
      if (scan < 0 || scan >= ordered.length) continue; // nothing left to cross
      const bucket = groups.get(scan);
      if (bucket) bucket.push(index);
      else groups.set(scan, [index]);
    }

    for (const [partnerIndex, targetIndexes] of groups) {
      const partner = ordered[partnerIndex];
      // Boundary: the nearest zLevel strictly beyond the partner in the step
      // direction, read across the whole pane. Anything at exactly the
      // partner's zLevel is part of the ambiguous tie group (see the doc).
      let boundary: number | null = null;
      for (const overlay of ordered) {
        if (isTarget(overlay)) continue;
        if (forward && overlay.zLevel > partner.zLevel) {
          boundary = boundary === null ? overlay.zLevel : Math.min(boundary, overlay.zLevel);
        } else if (!forward && overlay.zLevel < partner.zLevel) {
          boundary = boundary === null ? overlay.zLevel : Math.max(boundary, overlay.zLevel);
        }
      }
      const count = targetIndexes.length;
      targetIndexes.forEach((targetIndex, rank) => {
        const target = ordered[targetIndex];
        let zLevel: number;
        if (forward) {
          zLevel = boundary !== null
            ? partner.zLevel + ((boundary - partner.zLevel) * (rank + 1)) / (count + 1)
            : partner.zLevel + (rank + 1);
        } else {
          zLevel = boundary !== null
            ? partner.zLevel - ((partner.zLevel - boundary) * (count - rank)) / (count + 1)
            : partner.zLevel - (count - rank);
        }
        if (zLevel !== target.zLevel) patches.push({ id: target.id, zLevel });
      });
    }
  }
  return patches;
}

// ─── Duplication helpers ───────────────────────────────────────────────────

/** Live-overlay shape consumed by buildObjectTreeDuplicateCreate. */
export interface ObjectTreeDuplicateSource {
  name: string;
  /** Optional in the input because live overlay reads are loosely typed; missing pane rejects the duplicate. */
  paneId?: string;
  points?: unknown;
  styles?: unknown;
  extendData?: unknown;
  lock?: boolean;
  visible?: boolean;
  mode?: unknown;
}

/**
 * Deep-clone plain objects/arrays while preserving class instances by
 * reference. Overlay styles and points are plain data; extendData may carry
 * host-specific class instances that must not be flattened into plain
 * objects. Duplicating must never share mutable plain data with the source —
 * a later drag of either copy replaces its points/styles wholesale, but a
 * shared reference would corrupt the sibling copy before that.
 */
export function cloneObjectTreeDataValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneObjectTreeDataValue(item)) as T;
  }
  if (typeof value === "object" && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, cloneObjectTreeDataValue(child)]),
    ) as T;
  }
  return value;
}

/**
 * Build the `chart.createOverlay` payload duplicating a completed drawing.
 *
 * The copy intentionally omits `id`, `groupId` and `zLevel`: klinecharts
 * mints a fresh id, the caller scopes the group, and the default zLevel
 * (current pane overlay count) places the copy on top — the same stacking a
 * newly drawn shape would get. Geometry (points) is copied verbatim rather
 * than offset: shifting time/price anchors would invent geometry semantics
 * the drawing templates do not define, so the copy exactly overlaps the
 * original until the user drags it.
 *
 * Returns null when the source cannot be duplicated honestly (missing name
 * or pane), so callers never create a shapeless overlay.
 */
export function buildObjectTreeDuplicateCreate(
  overlay: ObjectTreeDuplicateSource,
): Record<string, unknown> | null {
  if (typeof overlay.name !== "string" || overlay.name.length === 0) return null;
  if (typeof overlay.paneId !== "string" || overlay.paneId.length === 0) return null;
  const create: Record<string, unknown> = {
    name: overlay.name,
    paneId: overlay.paneId,
  };
  if (Array.isArray(overlay.points)) {
    create.points = cloneObjectTreeDataValue(overlay.points);
  }
  if (overlay.styles != null) {
    create.styles = cloneObjectTreeDataValue(overlay.styles);
  }
  if (overlay.extendData !== undefined) {
    create.extendData = cloneObjectTreeDataValue(overlay.extendData);
  }
  if (overlay.lock !== undefined) create.lock = overlay.lock;
  if (overlay.visible !== undefined) create.visible = overlay.visible;
  if (overlay.mode !== undefined) create.mode = overlay.mode;
  return create;
}
