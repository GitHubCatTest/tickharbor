/**
 * Canonical inventory of the terminal's keyboard shortcuts.
 *
 * This module is the single source of truth for BOTH the runtime bindings
 * (`KeyboardShortcuts` consumes {@link PLAIN_KEY_ACTIONS}; the drawing
 * bindings live in `drawing-hotkeys.ts` and are re-exposed here) AND the
 * discoverability surface (the `?` shortcuts dialog renders
 * {@link KEYBOARD_SHORTCUT_GROUPS}). The conflict audit in
 * `keyboard-shortcuts.test.ts` verifies that no two bindings in the same
 * modifier scope collide and that the inventory stays in sync with the
 * actual handler maps.
 *
 * Scope model: a binding is `<scope>:<key>` where scope is the exact modifier
 * combination (`plain`, `shift`, `alt`, `mod` = Ctrl-or-Cmd, `mod+shift`).
 * Replay-transport keys get their own `replay` scope because they are only
 * intercepted while a replay session is active — but they must still not
 * collide with `plain` keys, since plain bindings keep working mid-replay.
 */

import { DRAWING_HOTKEY_TOOLS } from "./drawing-hotkeys";
import { REPLAY_KEYPRESS_KEYS } from "./replay-keybinds";

/** Symbolic ids for the plain-key (no modifier) chart actions. */
export type PlainKeyActionId =
  | "symbolSearch"
  | "indicators"
  | "orderLines"
  | "alerts"
  | "compare"
  | "annotations"
  | "layouts"
  | "settings"
  | "timezone"
  | "scriptEditor"
  | "measure"
  | "replayToggle"
  | "toggleTheme"
  | "fullscreen"
  | "shortcutsHelp";

/**
 * Plain-key bindings. Digits 0–9 are handled separately (timeframe by
 * position) and deliberately must NOT appear here — the audit test enforces
 * the reservation.
 */
export const PLAIN_KEY_ACTIONS: Record<string, PlainKeyActionId> = {
  "/": "symbolSearch",
  i: "indicators",
  o: "orderLines",
  a: "alerts",
  c: "compare",
  n: "annotations",
  l: "layouts",
  g: "settings",
  z: "timezone",
  e: "scriptEditor",
  m: "measure",
  r: "replayToggle",
  t: "toggleTheme",
  f: "fullscreen",
  "?": "shortcutsHelp",
};

/**
 * Actions that intentionally remain terminal-global in a multi-chart
 * workspace. Everything else is routed only to the focused/active cell:
 * - `toggleTheme` changes the document-wide color theme (broadcast to every
 *   chart provider so their canvases stay in sync);
 * - `shortcutsHelp` is not chart-specific, so the first-mounted controller
 *   owns exactly one help dialog.
 */
export const TERMINAL_GLOBAL_PLAIN_KEY_ACTIONS: ReadonlySet<PlainKeyActionId> =
  new Set(["toggleTheme", "shortcutsHelp"]);

export function isTerminalGlobalPlainKeyAction(action: PlainKeyActionId): boolean {
  return TERMINAL_GLOBAL_PLAIN_KEY_ACTIONS.has(action);
}

export interface ShortcutEntry {
  /** Display combo, e.g. `R`, `Alt+T`, `Ctrl+Z`. */
  combo: string;
  /** Normalized binding identity used by the conflict audit. */
  binding: string;
  /**
   * Full locale key path in the chart namespace. Most entries live under
   * `shortcuts.*`; drawing entries reuse the existing `draw.tool.*` keys so
   * tool names stay consistent with the drawing sidebar in every locale.
   */
  labelKey: string;
}

export interface ShortcutGroup {
  /** Locale key under `shortcuts.groups.*`. */
  labelKey: string;
  entries: ShortcutEntry[];
}

function upper(key: string): string {
  return key.length === 1 ? key.toUpperCase() : key;
}

const PLAIN_LABEL_KEYS: Record<PlainKeyActionId, string> = {
  symbolSearch: "symbolSearch",
  indicators: "indicators",
  orderLines: "orderLines",
  alerts: "alerts",
  compare: "compare",
  annotations: "annotations",
  layouts: "layouts",
  settings: "settings",
  timezone: "timezone",
  scriptEditor: "scriptEditor",
  measure: "measure",
  replayToggle: "replayToggle",
  toggleTheme: "toggleTheme",
  fullscreen: "fullscreen",
  shortcutsHelp: "shortcutsHelp",
};

const chartEntries: ShortcutEntry[] = [
  ...Object.entries(PLAIN_KEY_ACTIONS).map(([key, action]) => ({
    combo: upper(key),
    binding: `plain:${key}`,
    labelKey: `shortcuts.${PLAIN_LABEL_KEYS[action]}`,
  })),
  { combo: "1–9, 0", binding: "plain:digit", labelKey: "shortcuts.timeframes" },
];

const editingEntries: ShortcutEntry[] = [
  { combo: "Ctrl+Z", binding: "mod:z", labelKey: "shortcuts.undo" },
  { combo: "Ctrl+Y", binding: "mod:y", labelKey: "shortcuts.redo" },
  { combo: "Ctrl+Shift+Z", binding: "mod+shift:z", labelKey: "shortcuts.redo" },
  { combo: "Ctrl+K", binding: "mod:k", labelKey: "shortcuts.commandPalette" },
  { combo: "Ctrl+C", binding: "mod:c", labelKey: "shortcuts.copyDrawing" },
  { combo: "Ctrl+V", binding: "mod:v", labelKey: "shortcuts.pasteDrawing" },
  { combo: "Ctrl+D", binding: "mod+d", labelKey: "shortcuts.duplicateDrawing" },
  { combo: "Delete", binding: "plain:Delete", labelKey: "shortcuts.deleteFocused" },
  { combo: "Backspace", binding: "plain:Backspace", labelKey: "shortcuts.deleteFocused" },
  { combo: "Esc", binding: "plain:Escape", labelKey: "shortcuts.escapeCascade" },
];

// camelCase tool names (klinecharts) → snake_case locale keys under
// `draw.tool.*`, which already exist in every locale for the drawing sidebar.
function toolLocaleKey(tool: string): string {
  return `draw.tool.${tool.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
}

const drawingEntries: ShortcutEntry[] = Object.entries(DRAWING_HOTKEY_TOOLS).map(
  ([key, tool]) => ({
    combo: `Alt+${upper(key)}`,
    binding: `alt:${key}`,
    labelKey: toolLocaleKey(tool),
  }),
);

const REPLAY_LABEL_KEYS: Record<string, string> = {
  " ": "shortcuts.replayPlayPause",
  ArrowRight: "shortcuts.replayStepForward",
  ArrowLeft: "shortcuts.replayStepBackward",
  Home: "shortcuts.replaySeekStart",
  End: "shortcuts.replaySeekEnd",
};

const replayEntries: ShortcutEntry[] = [
  ...REPLAY_KEYPRESS_KEYS.map((key) => ({
    combo: key === " " ? "Space" : key,
    binding: `replay:${key}`,
    labelKey: REPLAY_LABEL_KEYS[key],
  })),
  {
    combo: "Shift+←/→",
    binding: "replay+shift:Arrow",
    labelKey: "shortcuts.replayJumpBars",
  },
];

export const KEYBOARD_SHORTCUT_GROUPS: ShortcutGroup[] = [
  { labelKey: "groups.chart", entries: chartEntries },
  { labelKey: "groups.editing", entries: editingEntries },
  { labelKey: "groups.drawing", entries: drawingEntries },
  { labelKey: "groups.replay", entries: replayEntries },
];

/**
 * Workspace-only chrome bindings, shown in the `?` dialog only while the
 * terminal is running inside a multi-chart workspace. `Ctrl/Cmd+Enter` uses
 * the real `mod:` scope so the audit catches any future collision; arrows are
 * namespaced because active replay sessions intentionally take precedence
 * over cell navigation through the capture-phase replay transport.
 */
export const WORKSPACE_SHORTCUT_GROUP: ShortcutGroup = {
  labelKey: "groups.workspace",
  entries: [
    {
      combo: "←/→/↑/↓",
      binding: "workspace:plain:Arrow",
      labelKey: "shortcuts.workspaceNavigate",
    },
    {
      combo: "Ctrl+Enter",
      binding: "mod:Enter",
      labelKey: "shortcuts.workspaceMaximize",
    },
  ],
};

/** Every binding identity in the inventory, flat — the audit input. */
export function allShortcutBindings(): string[] {
  return [...KEYBOARD_SHORTCUT_GROUPS, WORKSPACE_SHORTCUT_GROUP].flatMap((group) =>
    group.entries.map((entry) => entry.binding),
  );
}
