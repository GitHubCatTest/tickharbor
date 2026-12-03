import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  KEYBOARD_SHORTCUT_GROUPS,
  WORKSPACE_SHORTCUT_GROUP,
} from "./keyboard-shortcut-map";

interface KeyboardShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Include workspace-only cell navigation/maximize bindings. */
  showWorkspaceShortcuts?: boolean;
}

/**
 * Discoverability surface for the terminal's keyboard workflow, opened with
 * `?`. Renders the canonical inventory from `keyboard-shortcut-map.ts`, so
 * the list cannot drift from the actual bindings for the chart/drawing/replay
 * entries (both derive from the same constants; the conflict audit covers the
 * rest).
 */
export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
  showWorkspaceShortcuts = false,
}: KeyboardShortcutsDialogProps) {
  const { t } = useChartT();
  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });
  const groups = showWorkspaceShortcuts
    ? [...KEYBOARD_SHORTCUT_GROUPS, WORKSPACE_SHORTCUT_GROUP]
    : KEYBOARD_SHORTCUT_GROUPS;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
        aria-label={tt("shortcuts.title", "Keyboard shortcuts")}
        data-terminal-shortcuts-dialog
      >
        <DialogHeader>
          <DialogTitle>{tt("shortcuts.title", "Keyboard shortcuts")}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <section key={group.labelKey}>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {tt(`shortcuts.${group.labelKey}`, group.labelKey)}
              </h3>
              <ul className="flex flex-col">
                {group.entries.map((entry) => (
                  <li
                    key={entry.binding}
                    className="flex items-center justify-between gap-4 border-b border-border/50 py-1 last:border-0"
                  >
                    <span className="text-sm">
                      {tt(entry.labelKey, entry.labelKey)}
                    </span>
                    <kbd className="shrink-0 rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {entry.combo}
                    </kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
            <p>
              {tt(
                "shortcuts.inputHint",
                "Single-key shortcuts are inactive while typing in inputs or while menus and dialogs are open.",
              )}
            </p>
            <p>
              {tt(
                "shortcuts.workspaceHint",
                "In multi-chart workspaces, chart actions apply to the focused chart. Theme and this help dialog remain terminal-wide.",
              )}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
