import {
  buildObjectTreeDuplicateCreate,
  cloneObjectTreeDataValue,
  type ObjectTreeDuplicateSource,
} from "@/features/object-tree/model";

/**
 * Session-scoped clipboard for drawing objects (copy/paste/duplicate).
 *
 * The clipboard is intentionally in-memory only: clipboard content is a
 * transient interaction concept, not chart state, so it is neither persisted
 * to localStorage nor serialized into layout/share payloads. Entries are
 * deep-cloned create-payloads in the exact shape `chart.createOverlay`
 * consumes (same construction as object-tree duplication), so a paste cannot
 * share mutable point/style data with the source drawing — and the payload
 * is snapshot-frozen at copy time rather than lazily referencing the live
 * overlay.
 *
 * Geometry is copied verbatim (time/price anchors), matching how the
 * object-tree duplicate behaves: no offset is invented. When pasting into a
 * different chart cell of a workspace the anchors therefore land on the same
 * absolute time/price coordinates. The stored paneId is pasted verbatim;
 * pasting a sub-pane drawing into a chart that lacks that pane is accepted
 * as-is (klinecharts keeps the overlay on its declared pane).
 */

export type DrawingClipboardEntry = Record<string, unknown>;

/** Module-level clipboard cell; null means "never copied" (vs. an empty copy). */
let clipboard: readonly DrawingClipboardEntry[] | null = null;

/**
 * Capture one live overlay as a clipboard entry, or null when the overlay
 * cannot be copied honestly (missing template name/pane). The capture is a
 * deep clone of plain data, so later drags of the source never mutate the
 * clipboard contents.
 */
export function captureDrawingForClipboard(
  overlay: ObjectTreeDuplicateSource,
): DrawingClipboardEntry | null {
  // buildObjectTreeDuplicateCreate already deep-clones plain data, so the
  // returned payload is fresh and exclusively owned by the clipboard.
  return buildObjectTreeDuplicateCreate(overlay);
}

/** Replace the clipboard with a frozen snapshot of the given entries. */
export function writeDrawingClipboard(entries: readonly DrawingClipboardEntry[]): void {
  clipboard = entries.map((entry) => cloneObjectTreeDataValue(entry));
}

/** Read clipboard entries as fresh clones, so a paste can never mutate the stored snapshot. */
export function readDrawingClipboard(): DrawingClipboardEntry[] {
  if (!clipboard) return [];
  return clipboard.map((entry) => cloneObjectTreeDataValue(entry));
}

export function hasDrawingClipboard(): boolean {
  return clipboard !== null && clipboard.length > 0;
}

/** Test-only reset hook; production UI never calls it. */
export function resetDrawingClipboardForTests(): void {
  clipboard = null;
}
