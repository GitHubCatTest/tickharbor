import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  SendToBack,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import {
  OBJECT_TREE_LABEL_MAX_LENGTH,
  normalizeObjectTreeLabel,
  rangeObjectTreeSelection,
  toggleObjectTreeSelectionId,
  type ObjectTreeGroup,
  type ObjectTreeItem,
} from "@/features/object-tree/model";

export interface ObjectTreePanelLabels {
  title: string;
  clearVisible: string;
  emptyTitle: string;
  emptyDescription: string;
  renameObject: string;
  renameInput: string;
  showObject: string;
  hideObject: string;
  lockObject: string;
  unlockObject: string;
  deleteObject: string;
  hiddenState: string;
  lockedState: string;
  expandGroup: string;
  collapseGroup: string;
  confirmDeleteTitle: string;
  confirmClearTitle: string;
  confirmDeleteSelectionTitle: string;
  cancel: string;
  deleteAction: string;
  clearAction: string;
  /** Bulk action bar: hide every selected object (at least one is visible). */
  bulkHide: string;
  /** Bulk action bar: show every selected object (all are hidden). */
  bulkShow: string;
  bulkLock: string;
  bulkUnlock: string;
  bulkDuplicate: string;
  bulkDelete: string;
  bringToFront: string;
  sendToBack: string;
  /** One-step stacking controls (cross exactly one position). */
  bringForward: string;
  sendBackward: string;
  clearSelection: string;
  /** Hint in the meta row when every object on the chart is hidden. */
  allHiddenHint: string;
  objectSummary: (total: number, visible: number) => string;
  selectionSummary: (count: number) => string;
  deleteDescription: (label: string) => string;
  deleteSelectionDescription: (count: number) => string;
  clearDescription: (count: number) => string;
  /** Formatter seam for the single-point price badge (precision-aware hosts). */
  formatPointValue: (value: number) => string;
}

const DEFAULT_LABELS: ObjectTreePanelLabels = {
  title: "Object Tree",
  clearVisible: "Clear visible objects",
  emptyTitle: "No drawing objects",
  emptyDescription: "Drawings created on this chart will appear here.",
  renameObject: "Rename object",
  renameInput: "Object name",
  showObject: "Show object",
  hideObject: "Hide object",
  lockObject: "Lock object",
  unlockObject: "Unlock object",
  deleteObject: "Delete object",
  hiddenState: "hidden",
  lockedState: "locked",
  expandGroup: "Expand group",
  collapseGroup: "Collapse group",
  confirmDeleteTitle: "Delete drawing object?",
  confirmClearTitle: "Clear visible drawing objects?",
  confirmDeleteSelectionTitle: "Delete selected drawing objects?",
  cancel: "Cancel",
  deleteAction: "Delete",
  clearAction: "Clear visible",
  bulkHide: "Hide",
  bulkShow: "Show",
  bulkLock: "Lock",
  bulkUnlock: "Unlock",
  bulkDuplicate: "Duplicate",
  bulkDelete: "Delete",
  bringToFront: "Bring to front",
  sendToBack: "Send to back",
  bringForward: "Bring forward",
  sendBackward: "Send backward",
  clearSelection: "Clear selection",
  allHiddenHint: "All objects are hidden",
  objectSummary: (total, visible) => `${visible}/${total} visible`,
  selectionSummary: (count) => `${count} selected`,
  deleteDescription: (label) =>
    `"${label}" will be removed from the chart. You can restore it with undo.`,
  deleteSelectionDescription: (count) =>
    `${count} selected drawing ${count === 1 ? "object" : "objects"} will be removed from the chart. You can restore them with undo.`,
  clearDescription: (count) =>
    `${count} visible drawing ${count === 1 ? "object" : "objects"} will be removed. Hidden objects will stay on the chart. You can restore them with undo.`,
  formatPointValue: (value) => String(value),
};

type PendingDestructiveAction =
  | { kind: "delete"; item: ObjectTreeItem }
  | { kind: "delete-selection"; ids: string[] }
  | { kind: "clear-visible"; count: number };

export interface ObjectTreePanelProps {
  /** Grouped view models, normally produced by buildObjectTreeGroups/useObjectTree. */
  groups: ObjectTreeGroup[];
  /** Optional current symbol/contract shown in the panel meta row. */
  symbolLabel?: string;
  /** Chart-focused object id (integration seam; visual only). */
  focusedObjectId?: string;
  /** Optional type icon renderer (integration seam for host iconography). */
  renderObjectIcon?: (item: ObjectTreeItem) => ReactNode;
  /**
   * Controlled selected row id (legacy single-select seam). When supplied,
   * the host owns selection and modifier-key multi-select is disabled; the
   * bulk action bar still operates on the single controlled row. Omit for
   * the panel's internal multi-selection state.
   */
  selectedObjectId?: string | null;
  className?: string;
  /** Localize or reword all user-facing strings without editing locale files. */
  labels?: Partial<ObjectTreePanelLabels>;
  /** Disable confirmation only when the host provides its own destructive-action flow. */
  confirmDestructiveActions?: boolean;
  onSelectObject?: (item: ObjectTreeItem) => void;
  onToggleObjectVisibility?: (id: string, visible: boolean) => void;
  onToggleObjectLock?: (id: string, locked: boolean) => void;
  /** Return false to reject a rename (for example, incompatible extendData). */
  onRenameObject?: (id: string, label: string) => boolean | void;
  onDeleteObject?: (id: string) => void;
  /** Clear every visible drawing. Hidden drawings must remain untouched. */
  onClearVisibleObjects?: () => void;
  /**
   * Batch mutations for the current selection. When a batch callback is
   * omitted, the panel falls back to the matching per-object callback so
   * hosts written against the original API keep working (losing only the
   * single-undo-step batching).
   */
  onSetObjectsVisibility?: (ids: string[], visible: boolean) => void;
  onSetObjectsLock?: (ids: string[], locked: boolean) => void;
  /** Batch delete — recorded by the chart integration as one undo step. */
  onDeleteObjects?: (ids: string[]) => void;
  /**
   * Duplicate objects in place. Newly created copy ids may be returned; the
   * panel then moves its selection onto the copies.
   */
  onDuplicateObjects?: (ids: string[]) => string[] | void;
  /** Stacking controls. When both are omitted the buttons are not rendered. */
  onBringObjectsToFront?: (ids: string[]) => void;
  onSendObjectsToBack?: (ids: string[]) => void;
  /** One-step stacking controls — same omission semantics. */
  onBringObjectsForward?: (ids: string[]) => void;
  onSendObjectsBackward?: (ids: string[]) => void;
}

/**
 * Reusable dense object-tree dock panel. It is intentionally presentational:
 * chart wiring lives in ChartObjectTreePanel/useObjectTree, while hosts can
 * supply their own grouped objects and action adapters here.
 *
 * Selection model (uncontrolled mode): plain click selects one row and
 * reports it through onSelectObject; Ctrl/Cmd+click toggles rows in and out
 * of a multi-selection; Shift+click selects the rendered range from the last
 * plain-clicked anchor; Ctrl/Cmd+A selects every object while focus is
 * inside the panel; Escape clears the selection.
 *
 * Keyboard support: Tab reaches every control; ArrowUp/ArrowDown/Home/End move
 * between object rows while focus is on a row; Enter/Space activates the row;
 * Delete/Backspace opens the destructive-action confirmation for the row —
 * or for the whole selection when the row is part of a multi-selection.
 */
export function ObjectTreePanel({
  groups,
  symbolLabel,
  focusedObjectId,
  renderObjectIcon,
  selectedObjectId,
  className,
  labels: labelOverrides,
  confirmDestructiveActions = true,
  onSelectObject,
  onToggleObjectVisibility,
  onToggleObjectLock,
  onRenameObject,
  onDeleteObject,
  onClearVisibleObjects,
  onSetObjectsVisibility,
  onSetObjectsLock,
  onDeleteObjects,
  onDuplicateObjects,
  onBringObjectsToFront,
  onSendObjectsToBack,
  onBringObjectsForward,
  onSendObjectsBackward,
}: ObjectTreePanelProps) {
  const labels = useMemo(
    () => ({ ...DEFAULT_LABELS, ...labelOverrides }),
    [labelOverrides],
  );
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(new Set());
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const selectionAnchorRef = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingDestructiveAction | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const renameIntentRef = useRef<"commit" | "cancel" | null>(null);

  const selectionControlled = selectedObjectId !== undefined;
  const allItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const totalCount = allItems.length;
  const visibleCount = allItems.filter((item) => item.visible).length;
  const effectiveSelectedId = selectionControlled
    ? selectedObjectId
    : internalSelectedId;

  // The selection the bulk action bar operates on. In controlled mode the
  // host owns a single row; internally it is the multi-selection list.
  const effectiveSelectionIds = useMemo<string[]>(
    () =>
      selectionControlled
        ? selectedObjectId
          ? [selectedObjectId]
          : []
        : multiSelectedIds,
    [selectionControlled, selectedObjectId, multiSelectedIds],
  );
  const selectedIdSet = useMemo(
    () => new Set(effectiveSelectionIds),
    [effectiveSelectionIds],
  );

  // Rendered row order (collapsed groups contribute nothing), used for
  // shift-click range selection so the range matches what the user sees.
  const renderedOrderedIds = useMemo(
    () =>
      groups
        .filter((group) => !collapsedGroups.has(group.key))
        .flatMap((group) => group.items.map((item) => item.id)),
    [groups, collapsedGroups],
  );

  useEffect(() => {
    if (effectiveSelectedId && !allItems.some((item) => item.id === effectiveSelectedId)) {
      setInternalSelectedId(null);
    }
    if (multiSelectedIds.some((id) => !allItems.some((item) => item.id === id))) {
      setMultiSelectedIds((current) =>
        current.filter((id) => allItems.some((item) => item.id === id)),
      );
    }
    if (editingId && !allItems.some((item) => item.id === editingId)) {
      setEditingId(null);
    }
  }, [allItems, effectiveSelectedId, editingId, multiSelectedIds]);

  useEffect(() => {
    if (!pendingAction) return;
    // The terminal's chart-level Delete shortcut listens on window and does not
    // know about this local confirmation dialog. While the dialog is open,
    // swallow only destructive object keys so a second Delete cannot bypass the
    // confirmation and remove the still-focused chart object underneath it.
    const swallowObjectDeleteKeys = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", swallowObjectDeleteKeys, true);
    return () => window.removeEventListener("keydown", swallowObjectDeleteKeys, true);
  }, [pendingAction]);

  const applySelection = (ids: string[], primaryId: string | null) => {
    setMultiSelectedIds(ids);
    setInternalSelectedId(primaryId);
  };

  const selectItem = (item: ObjectTreeItem, event?: MouseEvent) => {
    if (selectionControlled) {
      onSelectObject?.(item);
      return;
    }
    if (event?.shiftKey) {
      // Range replace: the anchor is the last plain-clicked row (or the
      // target itself on the first shift-click), matching native lists.
      const range = rangeObjectTreeSelection(
        renderedOrderedIds,
        selectionAnchorRef.current,
        item.id,
      );
      applySelection(range, item.id);
    } else if (event?.ctrlKey || event?.metaKey) {
      const next = toggleObjectTreeSelectionId(multiSelectedIds, item.id);
      const primary = next.includes(item.id)
        ? item.id
        : (next[next.length - 1] ?? null);
      applySelection(next, primary);
      // Keep the plain-click anchor stable across ctrl-clicks — the same
      // rule native file managers follow.
    } else {
      selectionAnchorRef.current = item.id;
      applySelection([item.id], item.id);
    }
    // Chart focus follows only plain single selection: ctrl/shift clicks are
    // panel-local batch operations and must not steal the chart focus target.
    if (!event?.shiftKey && !event?.ctrlKey && !event?.metaKey) {
      onSelectObject?.(item);
    }
  };

  const clearSelection = () => {
    selectionAnchorRef.current = null;
    applySelection([], null);
  };

  const deleteObjects = (ids: string[]) => {
    if (ids.length === 0) return;
    if (onDeleteObjects) onDeleteObjects(ids);
    else ids.forEach((id) => onDeleteObject?.(id));
  };

  const requestDelete = (item: ObjectTreeItem) => {
    const selectionCoversRow = !selectionControlled && selectedIdSet.has(item.id);
    if (selectionCoversRow && effectiveSelectionIds.length > 1) {
      requestDeleteSelection();
      return;
    }
    if (!confirmDestructiveActions) {
      onDeleteObject?.(item.id);
      return;
    }
    setPendingAction({ kind: "delete", item });
  };

  const requestDeleteSelection = () => {
    if (effectiveSelectionIds.length === 0) return;
    if (!confirmDestructiveActions) {
      deleteObjects(effectiveSelectionIds);
      return;
    }
    setPendingAction({ kind: "delete-selection", ids: effectiveSelectionIds });
  };

  const requestClearVisible = () => {
    if (visibleCount === 0) return;
    if (!confirmDestructiveActions) {
      onClearVisibleObjects?.();
      return;
    }
    setPendingAction({ kind: "clear-visible", count: visibleCount });
  };

  const confirmPendingAction = () => {
    if (!pendingAction) return;
    if (pendingAction.kind === "delete") {
      onDeleteObject?.(pendingAction.item.id);
    } else if (pendingAction.kind === "delete-selection") {
      deleteObjects(pendingAction.ids);
    } else {
      onClearVisibleObjects?.();
    }
    setPendingAction(null);
  };

  const setSelectionVisibility = (visible: boolean) => {
    if (effectiveSelectionIds.length === 0) return;
    if (onSetObjectsVisibility) onSetObjectsVisibility(effectiveSelectionIds, visible);
    else effectiveSelectionIds.forEach((id) => onToggleObjectVisibility?.(id, visible));
  };

  const setSelectionLock = (locked: boolean) => {
    if (effectiveSelectionIds.length === 0) return;
    if (onSetObjectsLock) onSetObjectsLock(effectiveSelectionIds, locked);
    else effectiveSelectionIds.forEach((id) => onToggleObjectLock?.(id, locked));
  };

  const duplicateSelection = () => {
    if (effectiveSelectionIds.length === 0) return;
    const created = onDuplicateObjects?.(effectiveSelectionIds);
    if (!selectionControlled && Array.isArray(created) && created.length > 0) {
      // Move the selection onto the copies so a repeated Duplicate keystroke
      // or click chains visibly instead of re-copying the originals.
      applySelection(created, created[created.length - 1]);
    }
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const startRename = (item: ObjectTreeItem) => {
    renameIntentRef.current = null;
    setEditingId(item.id);
    setEditingValue(item.customLabel ?? "");
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingValue("");
  };

  const commitRename = (item: ObjectTreeItem) => {
    const nextLabel = normalizeObjectTreeLabel(editingValue);
    const currentLabel = item.customLabel ?? "";
    if (nextLabel === currentLabel) {
      cancelRename();
      return;
    }
    const result = onRenameObject?.(item.id, nextLabel);
    if (result !== false) cancelRename();
  };

  const moveRowFocus = (currentId: string, direction: "up" | "down" | "first" | "last") => {
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[data-object-tree-row]") ?? [],
    );
    if (rows.length === 0) return;
    const currentIndex = rows.findIndex(
      (row) => row.dataset.objectTreeRowId === currentId,
    );
    let nextIndex = currentIndex;
    if (direction === "first") nextIndex = 0;
    else if (direction === "last") nextIndex = rows.length - 1;
    else if (direction === "down") nextIndex = Math.min(rows.length - 1, currentIndex + 1);
    else nextIndex = Math.max(0, currentIndex - 1);
    rows[nextIndex]?.focus();
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, item: ObjectTreeItem) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveRowFocus(item.id, "down");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveRowFocus(item.id, "up");
    } else if (event.key === "Home") {
      event.preventDefault();
      moveRowFocus(item.id, "first");
    } else if (event.key === "End") {
      event.preventDefault();
      moveRowFocus(item.id, "last");
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      // The terminal owns a window-level Delete shortcut for the focused chart
      // object. Row deletion must go through this panel's confirmation path,
      // not both paths at once.
      event.stopPropagation();
      requestDelete(item);
    }
  };

  // Panel-level keyboard shortcuts. Attached to the aside so they apply
  // whenever focus is anywhere inside the panel, but never while the inline
  // rename input is the target — Ctrl+A/Escape there belong to the editor.
  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      if (selectionControlled || allItems.length === 0) return;
      event.preventDefault();
      const allIds = groups.flatMap((group) => group.items.map((item) => item.id));
      applySelection(allIds, allIds[allIds.length - 1] ?? null);
    } else if (event.key === "Escape") {
      if (selectionControlled || effectiveSelectionIds.length === 0) return;
      // Consume Escape only when it actually clears a selection; otherwise
      // the terminal's window-level Esc cascade still owns the key.
      event.preventDefault();
      event.stopPropagation();
      clearSelection();
    }
  };

  const selectedItems = useMemo(
    () => allItems.filter((item) => selectedIdSet.has(item.id)),
    [allItems, selectedIdSet],
  );
  const selectionAnyVisible = selectedItems.some((item) => item.visible);
  const selectionAnyUnlocked = selectedItems.some((item) => !item.locked);
  const hasSelection = effectiveSelectionIds.length > 0;
  const hasZOrderActions = !!(
    onBringObjectsToFront ||
    onSendObjectsToBack ||
    onBringObjectsForward ||
    onSendObjectsBackward
  );

  const pendingTitle = pendingAction?.kind === "delete"
    ? labels.confirmDeleteTitle
    : pendingAction?.kind === "delete-selection"
      ? labels.confirmDeleteSelectionTitle
      : labels.confirmClearTitle;
  const pendingDescription = pendingAction?.kind === "delete"
    ? labels.deleteDescription(pendingAction.item.displayLabel)
    : pendingAction?.kind === "delete-selection"
      ? labels.deleteSelectionDescription(pendingAction.ids.length)
      : pendingAction?.kind === "clear-visible"
        ? labels.clearDescription(pendingAction.count)
        : "";

  return (
    <aside
      className={cn("flex h-full w-full min-h-0 flex-col bg-card", className)}
      aria-label={labels.title}
      onKeyDown={handlePanelKeyDown}
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {labels.title}
          </span>
          <span className="rounded-sm border border-border px-1 py-px font-mono text-[10px] tabular-nums text-muted-foreground">
            {totalCount}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={labels.clearVisible}
          title={labels.clearVisible}
          disabled={visibleCount === 0}
          onClick={requestClearVisible}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 text-[10px] text-muted-foreground">
        <span className="truncate font-mono">{symbolLabel ?? "—"}</span>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums" role="status">
          {totalCount > 0 && visibleCount === 0 && (
            <span className="flex items-center gap-1 text-muted-foreground/90">
              <EyeOff className="size-3" aria-hidden="true" />
              {labels.allHiddenHint}
            </span>
          )}
          {labels.objectSummary(totalCount, visibleCount)}
        </span>
      </div>

      {hasSelection && (
        <div
          className="flex h-7 shrink-0 items-center justify-between gap-1 border-b border-border/70 px-2"
          role="toolbar"
          aria-label={labels.selectionSummary(effectiveSelectionIds.length)}
        >
          <span className="truncate px-1 text-[10px] tabular-nums text-muted-foreground" role="status">
            {labels.selectionSummary(effectiveSelectionIds.length)}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={selectionAnyVisible ? labels.bulkHide : labels.bulkShow}
              title={selectionAnyVisible ? labels.bulkHide : labels.bulkShow}
              onClick={() => setSelectionVisibility(!selectionAnyVisible)}
            >
              {selectionAnyVisible ? (
                <EyeOff className="size-3.5" aria-hidden="true" />
              ) : (
                <Eye className="size-3.5" aria-hidden="true" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={selectionAnyUnlocked ? labels.bulkLock : labels.bulkUnlock}
              title={selectionAnyUnlocked ? labels.bulkLock : labels.bulkUnlock}
              onClick={() => setSelectionLock(selectionAnyUnlocked)}
            >
              {selectionAnyUnlocked ? (
                <Lock className="size-3.5" aria-hidden="true" />
              ) : (
                <LockOpen className="size-3.5" aria-hidden="true" />
              )}
            </Button>
            {onDuplicateObjects && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={labels.bulkDuplicate}
                title={labels.bulkDuplicate}
                onClick={duplicateSelection}
              >
                <Copy className="size-3.5" aria-hidden="true" />
              </Button>
            )}
            {hasZOrderActions && (
              <>
                {onBringObjectsForward && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={labels.bringForward}
                    title={labels.bringForward}
                    onClick={() => onBringObjectsForward(effectiveSelectionIds)}
                  >
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
                {onSendObjectsBackward && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={labels.sendBackward}
                    title={labels.sendBackward}
                    onClick={() => onSendObjectsBackward(effectiveSelectionIds)}
                  >
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
                {onBringObjectsToFront && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={labels.bringToFront}
                    title={labels.bringToFront}
                    onClick={() => onBringObjectsToFront(effectiveSelectionIds)}
                  >
                    <BringToFront className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
                {onSendObjectsToBack && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={labels.sendToBack}
                    title={labels.sendToBack}
                    onClick={() => onSendObjectsToBack(effectiveSelectionIds)}
                  >
                    <SendToBack className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
              </>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={labels.bulkDelete}
              title={labels.bulkDelete}
              className="hover:text-destructive"
              onClick={requestDeleteSelection}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
            {!selectionControlled && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={labels.clearSelection}
                title={labels.clearSelection}
                onClick={clearSelection}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      )}

      {totalCount === 0 ? (
        <div className="flex flex-1 items-center justify-center p-4 text-center" role="status">
          <div>
            <p className="text-xs font-medium text-foreground">{labels.emptyTitle}</p>
            <p className="mt-1 max-w-52 text-[11px] leading-relaxed text-muted-foreground">
              {labels.emptyDescription}
            </p>
          </div>
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div ref={listRef} className="py-1">
            <ul className="space-y-px">
              {groups.map((group) => {
                const collapsed = collapsedGroups.has(group.key);
                return (
                  <li key={group.key}>
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      aria-label={`${collapsed ? labels.expandGroup : labels.collapseGroup}: ${group.label}`}
                      className={cn(
                        "flex h-7 w-full items-center gap-1.5 px-2 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground",
                        "transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      onClick={() => toggleGroup(group.key)}
                    >
                      {collapsed ? (
                        <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{group.label}</span>
                      {group.hiddenCount > 0 && (
                        <EyeOff className="size-3 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                      )}
                      {group.lockedCount > 0 && (
                        <Lock className="size-3 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                      )}
                      <span className="font-mono tabular-nums text-muted-foreground/80">
                        {group.totalCount}
                      </span>
                    </button>

                    {!collapsed && (
                      <ul className="mt-px space-y-px">
                        {group.items.map((item) => {
                          const selected = effectiveSelectedId === item.id;
                          const multiSelected = !selectionControlled && selectedIdSet.has(item.id);
                          const chartFocused = focusedObjectId === item.id;
                          const editing = editingId === item.id;
                          return (
                            <li key={item.id}>
                              <div
                                className={cn(
                                  "group flex min-h-7 items-center gap-1 px-1.5 transition-colors",
                                  selected || multiSelected ? "bg-primary/10" : "hover:bg-accent/60",
                                  chartFocused && "ring-1 ring-inset ring-primary/45",
                                  !item.visible && "opacity-55",
                                )}
                              >
                                {editing ? (
                                  <div className="flex min-w-0 flex-1 items-center gap-1 py-0.5">
                                    <Input
                                      autoFocus
                                      value={editingValue}
                                      maxLength={OBJECT_TREE_LABEL_MAX_LENGTH}
                                      aria-label={`${labels.renameInput}: ${item.displayLabel}`}
                                      className="h-6 rounded-sm px-1.5 text-xs"
                                      onChange={(event) => setEditingValue(event.target.value)}
                                      onBlur={() => {
                                        // Enter/Escape remove the input in the same keyboard
                                        // flow that can also produce blur. The intent token
                                        // prevents that trailing blur from committing after a
                                        // cancel (or committing the same value twice).
                                        if (renameIntentRef.current !== null) {
                                          renameIntentRef.current = null;
                                          return;
                                        }
                                        commitRename(item);
                                      }}
                                      onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                          event.preventDefault();
                                          renameIntentRef.current = "commit";
                                          commitRename(item);
                                        } else if (event.key === "Escape") {
                                          event.preventDefault();
                                          // Cancelling the inline edit consumes Escape before the
                                          // terminal's window-level Esc cascade can also run.
                                          event.stopPropagation();
                                          renameIntentRef.current = "cancel";
                                          cancelRename();
                                        }
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    data-object-tree-row
                                    data-object-tree-row-id={item.id}
                                    aria-current={selected ? "true" : undefined}
                                    aria-pressed={multiSelected || undefined}
                                    aria-label={`${item.displayLabel}, ${item.typeLabel}${item.visible ? "" : `, ${labels.hiddenState}`}${item.locked ? `, ${labels.lockedState}` : ""}`}
                                    title={item.customLabel ? `${item.displayLabel} (${item.typeLabel})` : item.typeLabel}
                                    className={cn(
                                      "flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 py-1 text-left",
                                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    )}
                                    onClick={(event) => {
                                      // Shift-click ranges must not highlight
                                      // the panel's text while extending.
                                      if (event.shiftKey) event.preventDefault();
                                      selectItem(item, event);
                                    }}
                                    onKeyDown={(event) => handleRowKeyDown(event, item)}
                                  >
                                    {renderObjectIcon && (
                                      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
                                        {renderObjectIcon(item)}
                                      </span>
                                    )}
                                    <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                                      {item.displayLabel}
                                    </span>
                                    {item.singlePointValue !== undefined && (
                                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                                        {labels.formatPointValue(item.singlePointValue)}
                                      </span>
                                    )}
                                    {item.customLabel && (
                                      <span className="max-w-24 truncate text-[10px] text-muted-foreground">
                                        {item.typeLabel}
                                      </span>
                                    )}
                                  </button>
                                )}

                                <div className="flex shrink-0 items-center gap-0.5">
                                  {item.canRename && !editing && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`${labels.renameObject}: ${item.displayLabel}`}
                                      title={labels.renameObject}
                                      className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                                      onClick={() => startRename(item)}
                                    >
                                      <Pencil className="size-3" aria-hidden="true" />
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`${item.visible ? labels.hideObject : labels.showObject}: ${item.displayLabel}`}
                                    title={item.visible ? labels.hideObject : labels.showObject}
                                    className={cn(
                                      "transition-opacity",
                                      item.visible
                                        ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                        : "text-muted-foreground",
                                    )}
                                    onClick={() => onToggleObjectVisibility?.(item.id, !item.visible)}
                                  >
                                    {item.visible ? (
                                      <Eye className="size-3" aria-hidden="true" />
                                    ) : (
                                      <EyeOff className="size-3" aria-hidden="true" />
                                    )}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`${item.locked ? labels.unlockObject : labels.lockObject}: ${item.displayLabel}`}
                                    title={item.locked ? labels.unlockObject : labels.lockObject}
                                    className={cn(
                                      "transition-opacity",
                                      item.locked
                                        ? "text-muted-foreground"
                                        : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                                    )}
                                    onClick={() => onToggleObjectLock?.(item.id, !item.locked)}
                                  >
                                    {item.locked ? (
                                      <Lock className="size-3" aria-hidden="true" />
                                    ) : (
                                      <LockOpen className="size-3" aria-hidden="true" />
                                    )}
                                  </Button>
                                  {!editing && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`${labels.deleteObject}: ${item.displayLabel}`}
                                      title={labels.deleteObject}
                                      className="opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 group-focus-within:opacity-100"
                                      onClick={() => requestDelete(item)}
                                    >
                                      <Trash2 className="size-3" aria-hidden="true" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </ScrollArea>
      )}

      <Dialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
      >
        <DialogContent className="gap-4 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{pendingTitle}</DialogTitle>
            <DialogDescription>{pendingDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingAction(null)}>
              {labels.cancel}
            </Button>
            <Button type="button" variant="destructive" onClick={confirmPendingAction}>
              {pendingAction?.kind === "clear-visible" ? labels.clearAction : labels.deleteAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
