import { useEffect, useState } from "react";
import {
  usePeriods,
  useKlinechartsUITheme,
  useFullscreen,
  useReplay,
  useMeasure,
  useUndoRedo,
} from "@/core/headless";
import {
  shouldSuppressTerminalShortcut,
} from "@/core/headless/utils/keyboard";
import { useTerminalActions } from "./actions";
import { useChartInteraction } from "@/features/chart/context/chart-interaction-context";
import { useChartDrawingTools } from "@/features/chart/context/chart-drawing-tools-context";
import { useChartEscCascade } from "@/features/chart/hooks/use-chart-esc-cascade";
import { useWorkspaceKeyboardTarget } from "@/features/workspace/workspace-keyboard-routing";
import { useObjectOperations } from "@/features/object-tree/use-object-operations";
import { hasDrawingClipboard } from "@/features/chart/lib/drawing-clipboard";
import { DRAWING_HOTKEY_TOOLS } from "./drawing-hotkeys";
import {
  isTerminalGlobalPlainKeyAction,
  PLAIN_KEY_ACTIONS,
  type PlainKeyActionId,
} from "./keyboard-shortcut-map";
import {
  createFirstMountedOwnershipRegistry,
  useFirstMountedOwnership,
} from "./keyboard-ownership";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog";
import {
  dispatchTerminalThemeKeyboardEvent,
  TERMINAL_THEME_KEYBOARD_EVENT,
} from "./terminal-theme-events";

const terminalShortcutOwnership = createFirstMountedOwnershipRegistry();
let nextTerminalShortcutInstanceId = 0;
const nextTerminalShortcutId = () => ++nextTerminalShortcutInstanceId;

/**
 * Compact workspace cells do not render the full toolbar (the normal owner of
 * a `useUndoRedo` instance). Mounting this bridge only in compact mode makes
 * the provider-owned Ctrl+Z/Ctrl+Y listener operational there without adding
 * a redundant instance to the single-chart terminal.
 */
function UndoRedoHotkeyBridge() {
  useUndoRedo();
  return null;
}

export interface KeyboardShortcutsProps {
  /** Workspace cell whose provider this controller belongs to. Omit standalone. */
  workspaceCellId?: string;
  /** Mount the undo/redo owner bridge needed by compact workspace cells. */
  enableUndoRedo?: boolean;
}

/**
 * App-wide keyboard shortcuts. Single-key bindings are ignored while typing
 * in an input and while menus/dialogs are open. Undo/redo (Ctrl+Z / Ctrl+Y)
 * are handled inside `useUndoRedo`, and the command palette (Ctrl/Cmd+K)
 * inside the actions provider. The plain-key inventory itself lives in
 * `keyboard-shortcut-map.ts` — shared with the `?` shortcuts dialog and the
 * conflict-audit tests.
 *
 * Multi-chart routing: every cell mounts one controller and every controller
 * receives the same window keydown. Cell-scoped actions run only when this
 * controller's cell is the workspace-active cell. `toggleTheme` and
 * `shortcutsHelp` intentionally remain terminal-global; those are owned by
 * the first-mounted controller (with promotion on unmount) so they cannot
 * duplicate.
 */
export function KeyboardShortcuts({
  workspaceCellId,
  enableUndoRedo = false,
}: KeyboardShortcutsProps = {}) {
  const { periods, setPeriod } = usePeriods();
  const { selectTool } = useChartDrawingTools();
  const { theme, setTheme } = useKlinechartsUITheme();
  const { toggle: toggleFullscreen } = useFullscreen();
  const { isReplaying, startReplay, stopReplay } = useReplay();
  const { startMeasure } = useMeasure();
  const { open } = useTerminalActions();
  const { focusedTarget, deleteFocusedTarget } = useChartInteraction();
  const {
    copyObjects: copyDrawingObjects,
    duplicateObjects: duplicateDrawingObjects,
    pasteObjects: pasteDrawingObjects,
  } = useObjectOperations();
  const handleEscape = useChartEscCascade();
  const { isWorkspaceCell, isKeyboardTarget } = useWorkspaceKeyboardTarget(workspaceCellId);
  const isTerminalShortcutOwner = useFirstMountedOwnership(
    terminalShortcutOwnership,
    nextTerminalShortcutId,
  );
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Apply a terminal-wide keyboard theme selection to THIS cell's provider.
  // The broadcast is explicit and idempotent; unlike independent toggle calls,
  // providers cannot drift if one was mounted or remounted at a different time.
  useEffect(() => {
    const applyTheme = (event: Event) => {
      const nextTheme = (event as CustomEvent<string>).detail;
      if (nextTheme === "light" || nextTheme === "dark") setTheme(nextTheme);
    };
    window.addEventListener(TERMINAL_THEME_KEYBOARD_EVENT, applyTheme);
    return () => window.removeEventListener(TERMINAL_THEME_KEYBOARD_EVENT, applyTheme);
  }, [setTheme]);

  useEffect(() => {
    const actions: Record<PlainKeyActionId, () => void> = {
      symbolSearch: () => open("symbol"),
      indicators: () => open("indicators"),
      orderLines: () => open("orderLines"),
      alerts: () => open("alerts"),
      compare: () => open("compare"),
      annotations: () => open("annotations"),
      layouts: () => open("layouts"),
      settings: () => open("settings"),
      timezone: () => open("timezone"),
      scriptEditor: () => open("script"),
      measure: startMeasure,
      replayToggle: isReplaying ? stopReplay : startReplay,
      toggleTheme: () => {
        // Terminal-global by design. Only the owner emits one broadcast; every
        // cell then applies the SAME target theme to its own provider.
        if (!isTerminalShortcutOwner) return;
        const nextTheme = theme === "dark" ? "light" : "dark";
        dispatchTerminalThemeKeyboardEvent(nextTheme);
      },
      fullscreen: toggleFullscreen,
      shortcutsHelp: () => {
        // The help content is not chart-specific, so it is terminal-global.
        // First-mounted ownership prevents one stacked dialog per cell.
        if (isTerminalShortcutOwner) setShortcutsOpen(true);
      },
    };

    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!isKeyboardTarget) return;
        // The shortcuts dialog is NOT part of the actions-provider modal
        // registry, so the cascade would not close it — but radix closes it
        // natively on Escape. Running the cascade anyway would double-act
        // (close the dialog AND e.g. exit replay) on one keypress.
        if (
          shortcutsOpen ||
          document.querySelector("[data-terminal-shortcuts-dialog]") !== null
        ) {
          return;
        }
        if (handleEscape()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      const suppressed = shouldSuppressTerminalShortcut(e);
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        focusedTarget &&
        isKeyboardTarget &&
        !suppressed
      ) {
        e.preventDefault();
        deleteFocusedTarget();
        return;
      }

      if (suppressed) return;

      // Alt + key → quick drawing tools. This must run before the generic
      // modifier guard below, otherwise Alt is filtered out before reaching it.
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (!isKeyboardTarget) return;
        const tool = DRAWING_HOTKEY_TOOLS[e.key.toLowerCase()];
        if (tool) {
          e.preventDefault();
          selectTool(tool);
        }
        return;
      }

      // Ctrl/Cmd+C/V/D — clipboard-style drawing duplication, scoped to the
      // focused drawing object. Each branch only preventDefaults when it
      // actually acts, so browser-native copy/bookmark behavior survives
      // whenever no drawing operation applies.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        const clipboardKey = e.key.length === 1 ? e.key.toLowerCase() : "";
        if (clipboardKey === "c" || clipboardKey === "v" || clipboardKey === "d") {
          if (!isKeyboardTarget) return;
          const overlayTarget = focusedTarget?.kind === "overlay" ? focusedTarget : null;
          if (clipboardKey === "c") {
            // Never hijack a genuine text selection — copying selected text
            // (e.g. from the data window) must keep working.
            const selection = window.getSelection()?.toString();
            if (overlayTarget && !selection) {
              e.preventDefault();
              copyDrawingObjects([overlayTarget.id]);
            }
            return;
          }
          if (clipboardKey === "d") {
            if (overlayTarget) {
              e.preventDefault();
              duplicateDrawingObjects([overlayTarget.id]);
            }
            return;
          }
          // Ctrl/Cmd+V pastes the session drawing clipboard onto this chart;
          // it is chart-level rather than focused-target-level.
          if (hasDrawingClipboard()) {
            e.preventDefault();
            pasteDrawingObjects();
          }
          return;
        }
      }

      // Don't hijack other modifier combos.
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Digits 1–9 / 0 → select timeframe by position in the active cell.
      if (/^[0-9]$/.test(e.key)) {
        if (!isKeyboardTarget) return;
        const idx = e.key === "0" ? 9 : Number(e.key) - 1;
        const period = periods[idx];
        if (period) {
          e.preventDefault();
          setPeriod(period);
        }
        return;
      }

      const action = PLAIN_KEY_ACTIONS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (action) {
        if (!isTerminalGlobalPlainKeyAction(action) && !isKeyboardTarget) return;
        e.preventDefault();
        actions[action]();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    periods,
    setPeriod,
    selectTool,
    theme,
    toggleFullscreen,
    isReplaying,
    startReplay,
    stopReplay,
    startMeasure,
    open,
    focusedTarget,
    deleteFocusedTarget,
    copyDrawingObjects,
    duplicateDrawingObjects,
    pasteDrawingObjects,
    handleEscape,
    shortcutsOpen,
    isTerminalShortcutOwner,
    isKeyboardTarget,
  ]);

  return (
    <>
      {enableUndoRedo ? <UndoRedoHotkeyBridge /> : null}
      {isTerminalShortcutOwner ? (
        <KeyboardShortcutsDialog
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
          showWorkspaceShortcuts={isWorkspaceCell}
        />
      ) : null}
    </>
  );
}
