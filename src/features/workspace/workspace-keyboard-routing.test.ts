import { describe, expect, it } from "vitest";
import {
  isEditableKeyboardTarget,
  isOverlayKeyboardTarget,
  shouldSuppressTerminalShortcut,
} from "@/core/headless/utils/keyboard";
import {
  allShortcutBindings,
  PLAIN_KEY_ACTIONS,
} from "@/features/chart/components/keyboard-shortcut-map";
import {
  isWorkspaceMaximizeKeypress,
  shouldRouteKeyboardToCell,
} from "./workspace-keyboard-routing";

describe("workspace keyboard routing", () => {
  it("preserves standalone behavior when no workspace cell is present", () => {
    expect(
      shouldRouteKeyboardToCell({
        inWorkspace: false,
        workspaceCellId: "chart-1",
        activeCellId: "chart-2",
      }),
    ).toBe(true);
    expect(
      shouldRouteKeyboardToCell({
        inWorkspace: true,
        workspaceCellId: undefined,
        activeCellId: "chart-2",
      }),
    ).toBe(true);
  });

  it("routes cell-scoped actions only to the focused active workspace cell", () => {
    expect(
      shouldRouteKeyboardToCell({
        inWorkspace: true,
        workspaceCellId: "chart-1",
        activeCellId: "chart-1",
      }),
    ).toBe(true);
    expect(
      shouldRouteKeyboardToCell({
        inWorkspace: true,
        workspaceCellId: "chart-1",
        activeCellId: "chart-2",
      }),
    ).toBe(false);
    expect(
      shouldRouteKeyboardToCell({
        inWorkspace: true,
        workspaceCellId: "chart-1",
        activeCellId: null,
      }),
    ).toBe(false);
  });

  it("keeps workspace maximize in a modifier scope so bare M remains measure", () => {
    expect(PLAIN_KEY_ACTIONS.m).toBe("measure");
    expect(
      isWorkspaceMaximizeKeypress({
        key: "m",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(false);
    expect(
      isWorkspaceMaximizeKeypress({
        key: "Enter",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      isWorkspaceMaximizeKeypress({
        key: "Enter",
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
  });

  it("rejects maximize for bare or shifted Enter and does not collide with chart bindings", () => {
    for (const event of [
      { key: "Enter", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
      { key: "Enter", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
      { key: "Enter", ctrlKey: true, metaKey: false, altKey: true, shiftKey: false },
    ]) {
      expect(isWorkspaceMaximizeKeypress(event)).toBe(false);
    }

    // `Ctrl/Cmd+Enter` is cataloged exactly once in the canonical inventory;
    // the audit in keyboard-shortcuts.test.ts rejects any future duplicate in
    // the same modifier scope.
    expect(allShortcutBindings().filter((binding) => binding === "mod:Enter")).toHaveLength(1);
    expect(allShortcutBindings()).not.toContain("mod+shift:Enter");
  });

  it("shares typing and overlay suppression guards across terminal shortcut owners", () => {
    const input = { tagName: "INPUT", isContentEditable: false } as EventTarget;
    const overlayChild = {
      tagName: "DIV",
      isContentEditable: false,
      closest: (selector: string) =>
        selector.includes('[role="menu"]') ? ({} as Element) : null,
    } as unknown as EventTarget;
    const plainTarget = { tagName: "DIV", isContentEditable: false } as EventTarget;

    expect(isEditableKeyboardTarget(input)).toBe(true);
    expect(isOverlayKeyboardTarget(overlayChild)).toBe(true);
    expect(shouldSuppressTerminalShortcut({ target: input })).toBe(true);
    expect(shouldSuppressTerminalShortcut({ target: overlayChild })).toBe(true);
    expect(shouldSuppressTerminalShortcut({ target: plainTarget })).toBe(false);
  });
});
