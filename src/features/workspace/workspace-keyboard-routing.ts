import { useCallback, useContext } from "react";
import { WorkspaceContext } from "@/core/headless/workspace/WorkspaceContext";

/**
 * Workspace cell routing for keyboard actions.
 *
 * A standalone terminal has no workspace coordinator and must behave exactly
 * as before: every terminal-owned shortcut is live. In a workspace each chart
 * provider still receives the same window-level keydown, but cell-scoped
 * actions (timeframes, dialogs, drawing tools, replay, fullscreen, undo/redo)
 * may run only in the focused/active cell. Terminal-global actions are owned
 * separately by the first-mounted shortcut controller.
 */
export function shouldRouteKeyboardToCell({
  inWorkspace,
  workspaceCellId,
  activeCellId,
}: {
  inWorkspace: boolean;
  workspaceCellId?: string;
  activeCellId: string | null;
}): boolean {
  if (!inWorkspace || !workspaceCellId) return true;
  return activeCellId === workspaceCellId;
}

export interface WorkspaceKeyboardTarget {
  /** Whether this terminal is one routed cell inside a workspace. */
  isWorkspaceCell: boolean;
  /** Whether cell-scoped keyboard actions may run in this terminal. */
  isKeyboardTarget: boolean;
  /** Stable-shaped predicate for provider-owned keyboard listeners. */
  acceptsKeyboardEvent: (event: KeyboardEvent) => boolean;
}

/**
 * Optional-workspace hook. `WorkspaceContext` is intentionally read directly
 * rather than through `useWorkspace()`, because the same terminal components
 * are also used standalone where no provider exists.
 */
export function useWorkspaceKeyboardTarget(
  workspaceCellId?: string,
): WorkspaceKeyboardTarget {
  const workspace = useContext(WorkspaceContext);
  const inWorkspace = workspace !== null && Boolean(workspaceCellId);
  const activeCellId = workspace?.state.activeCellId ?? null;
  const isKeyboardTarget = shouldRouteKeyboardToCell({
    inWorkspace,
    workspaceCellId,
    activeCellId,
  });
  const acceptsKeyboardEvent = useCallback(
    () => isKeyboardTarget,
    [isKeyboardTarget],
  );

  return { isWorkspaceCell: inWorkspace, isKeyboardTarget, acceptsKeyboardEvent };
}

/**
 * Workspace maximize binding. Ctrl/Cmd+Enter is deliberately modifier-gated:
 * bare `M` already belongs to the chart's measure workflow and plain arrows
 * already belong to replay while a session is active. Keeping the workspace
 * navigation binding in a separate modifier scope avoids a one-keypress/two-
 * action conflict inside a cell.
 */
export function isWorkspaceMaximizeKeypress(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return (
    event.key === "Enter" &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey
  );
}
