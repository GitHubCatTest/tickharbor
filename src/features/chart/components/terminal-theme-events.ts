/**
 * Terminal-wide theme-selection event used in multi-chart workspaces.
 *
 * The event carries the explicit target theme rather than a bare "toggle" so
 * independent chart providers cannot drift when cells mount or remount at
 * different times. Listeners are deliberately feature-local: headless embedders
 * that do not use the terminal keyboard shell keep the ordinary per-provider
 * theme API.
 */
export const TERMINAL_THEME_KEYBOARD_EVENT = "tickharbor:terminal-theme-keyboard";

export type TerminalThemeName = "light" | "dark";

export function dispatchTerminalThemeKeyboardEvent(theme: TerminalThemeName): void {
  window.dispatchEvent(
    new CustomEvent<TerminalThemeName>(TERMINAL_THEME_KEYBOARD_EVENT, {
      detail: theme,
    }),
  );
}
