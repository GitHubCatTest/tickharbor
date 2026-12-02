import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  Trash2,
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
  cancel: string;
  deleteAction: string;
  clearAction: string;
  objectSummary: (total: number, visible: number) => string;
  deleteDescription: (label: string) => string;
  clearDescription: (count: number) => string;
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
  cancel: "Cancel",
  deleteAction: "Delete",
  clearAction: "Clear visible",
  objectSummary: (total, visible) => `${visible}/${total} visible`,
  deleteDescription: (label) =>
    `"${label}" will be removed from the chart. You can restore it with undo.`,
  clearDescription: (count) =>
    `${count} visible drawing ${count === 1 ? "object" : "objects"} will be removed. Hidden objects will stay on the chart. You can restore them with undo.`,
};

type PendingDestructiveAction =
  | { kind: "delete"; item: ObjectTreeItem }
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
  /** Controlled selected row id. Omit for the panel's internal selection state. */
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
}

/**
 * Reusable dense object-tree dock panel. It is intentionally presentational:
 * chart wiring lives in ChartObjectTreePanel/useObjectTree, while hosts can
 * supply their own grouped objects and action adapters here.
 *
 * Keyboard support: Tab reaches every control; ArrowUp/ArrowDown/Home/End move
 * between object rows while focus is on a row; Enter/Space activates the row;
 * Delete/Backspace opens the destructive-action confirmation.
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
}: ObjectTreePanelProps) {
  const labels = useMemo(
    () => ({ ...DEFAULT_LABELS, ...labelOverrides }),
    [labelOverrides],
  );
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(new Set());
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingDestructiveAction | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const renameIntentRef = useRef<"commit" | "cancel" | null>(null);

  const allItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const totalCount = allItems.length;
  const visibleCount = allItems.filter((item) => item.visible).length;
  const effectiveSelectedId = selectedObjectId !== undefined
    ? selectedObjectId
    : internalSelectedId;

  useEffect(() => {
    if (effectiveSelectedId && !allItems.some((item) => item.id === effectiveSelectedId)) {
      setInternalSelectedId(null);
    }
    if (editingId && !allItems.some((item) => item.id === editingId)) {
      setEditingId(null);
    }
  }, [allItems, effectiveSelectedId, editingId]);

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

  const selectItem = (item: ObjectTreeItem) => {
    if (selectedObjectId === undefined) setInternalSelectedId(item.id);
    onSelectObject?.(item);
  };

  const requestDelete = (item: ObjectTreeItem) => {
    if (!confirmDestructiveActions) {
      onDeleteObject?.(item.id);
      return;
    }
    setPendingAction({ kind: "delete", item });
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
    } else {
      onClearVisibleObjects?.();
    }
    setPendingAction(null);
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

  const pendingTitle = pendingAction?.kind === "delete"
    ? labels.confirmDeleteTitle
    : labels.confirmClearTitle;
  const pendingDescription = pendingAction?.kind === "delete"
    ? labels.deleteDescription(pendingAction.item.displayLabel)
    : pendingAction?.kind === "clear-visible"
      ? labels.clearDescription(pendingAction.count)
      : "";

  return (
    <aside
      className={cn("flex h-full w-full min-h-0 flex-col bg-card", className)}
      aria-label={labels.title}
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
        <span className="shrink-0 tabular-nums" role="status">
          {labels.objectSummary(totalCount, visibleCount)}
        </span>
      </div>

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
                          const chartFocused = focusedObjectId === item.id;
                          const editing = editingId === item.id;
                          return (
                            <li key={item.id}>
                              <div
                                className={cn(
                                  "group flex min-h-7 items-center gap-1 px-1.5 transition-colors",
                                  selected ? "bg-primary/10" : "hover:bg-accent/60",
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
                                    aria-label={`${item.displayLabel}, ${item.typeLabel}${item.visible ? "" : `, ${labels.hiddenState}`}${item.locked ? `, ${labels.lockedState}` : ""}`}
                                    title={item.customLabel ? `${item.displayLabel} (${item.typeLabel})` : item.typeLabel}
                                    className={cn(
                                      "flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 py-1 text-left",
                                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    )}
                                    onClick={() => selectItem(item)}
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
                                      className="size-5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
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
                                      "size-5 transition-opacity",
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
                                      "size-5 transition-opacity",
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
                                      className="size-5 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 group-focus-within:opacity-100"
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
              {pendingAction?.kind === "delete" ? labels.deleteAction : labels.clearAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
