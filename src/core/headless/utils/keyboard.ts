/**
 * Shared keyboard-event target guards for terminal-level shortcuts.
 *
 * These helpers deliberately live in the headless core rather than in a React
 * component: provider-owned editing shortcuts and feature-owned plain-key
 * shortcuts must make the same typing/menu/dialog decisions when several
 * chart providers coexist in one document.
 */

/** True when focus is in an editable field — keystrokes must pass through. */
export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable === true
  );
}

/**
 * True when focus sits inside an open overlay container (menu, dialog,
 * listbox, radix popper). Overlay typeahead (e.g. jumping to a menu item by
 * first letter) must win over app-level shortcuts.
 */
export function isOverlayKeyboardTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return (
    el.closest(
      '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper]',
    ) !== null
  );
}

/**
 * True while any modal overlay is open anywhere in the document. Terminal
 * shortcuts are global by nature; letting them fire while the user interacts
 * with a dialog applies keystrokes behind the user's back — or worse, while
 * they believe the keystroke belonged to the dialog.
 */
export function hasOpenModalOverlay(doc: Document | undefined = typeof document === "undefined" ? undefined : document): boolean {
  if (!doc) return false;
  return (
    doc.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null
  );
}

/** Combined suppression guard used by every terminal-owned key binding. */
export function shouldSuppressTerminalShortcut(event: Pick<KeyboardEvent, "target">): boolean {
  return (
    isEditableKeyboardTarget(event.target) ||
    isOverlayKeyboardTarget(event.target) ||
    hasOpenModalOverlay()
  );
}
