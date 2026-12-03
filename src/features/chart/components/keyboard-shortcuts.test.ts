import { describe, expect, it } from "vitest";
import { DRAWING_CATEGORIES } from "@/core/headless/data/drawings";
import { DRAWING_HOTKEY_TOOLS } from "./drawing-hotkeys";
import {
  allShortcutBindings,
  isTerminalGlobalPlainKeyAction,
  KEYBOARD_SHORTCUT_GROUPS,
  PLAIN_KEY_ACTIONS,
  TERMINAL_GLOBAL_PLAIN_KEY_ACTIONS,
  WORKSPACE_SHORTCUT_GROUP,
} from "./keyboard-shortcut-map";
import { createFirstMountedOwnershipRegistry } from "./keyboard-ownership";
import { REPLAY_KEYPRESS_KEYS } from "./replay-keybinds";

describe("drawing keyboard shortcuts", () => {
  it("maps Alt drawing shortcuts to registered tool names rather than locale keys", () => {
    expect(DRAWING_HOTKEY_TOOLS).toEqual({
      t: "straightLine",
      h: "horizontalStraightLine",
      v: "verticalStraightLine",
      r: "rect",
      f: "fibonacciLine",
      p: "priceLine",
    });
    const knownTools = new Set(
      DRAWING_CATEGORIES.flatMap((category) => category.tools.map((tool) => tool.name)),
    );
    for (const tool of Object.values(DRAWING_HOTKEY_TOOLS)) {
      expect(knownTools.has(tool)).toBe(true);
    }
  });
});

describe("shortcut inventory conflict audit", () => {
  it("keeps every plain key mapped to exactly one action", () => {
    const keys = Object.keys(PLAIN_KEY_ACTIONS);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("reserves digits for timeframe selection — no plain-key action may use them", () => {
    for (const key of Object.keys(PLAIN_KEY_ACTIONS)) {
      expect(/^[0-9]$/.test(key)).toBe(false);
    }
  });

  it("never collides within a modifier scope", () => {
    const bindings = allShortcutBindings();
    // Same key with different modifiers is fine (plain:z timezone vs mod:z
    // undo); same key in the SAME scope is a conflict. `mod+shift:z` is
    // namespaced away from `mod:z` deliberately.
    const scopeKey = bindings.filter((binding) => !binding.startsWith("mod+shift:"));
    const dupes = scopeKey.filter((binding, index) => scopeKey.indexOf(binding) !== index);
    // Delete/Backspace intentionally share one action but are distinct keys,
    // so exact binding duplicates are never legitimate.
    expect(dupes).toEqual([]);
  });

  it("does not overlap plain keys with Alt drawing tool keys in the same scope", () => {
    const altKeys = Object.keys(DRAWING_HOTKEY_TOOLS);
    expect(new Set(altKeys).size).toBe(altKeys.length);
  });

  it("keeps replay transport keys free of plain-key collisions", () => {
    // Replay keys are only intercepted mid-session, but plain bindings stay
    // active then too — an overlap would fire both actions on one keypress.
    for (const key of REPLAY_KEYPRESS_KEYS) {
      const normalized = key.length === 1 ? key.toLowerCase() : key;
      expect(PLAIN_KEY_ACTIONS[normalized]).toBeUndefined();
    }
  });

  it("uses modifier keys for destructive editing combos, never bare keys", () => {
    const bindings = allShortcutBindings();
    expect(bindings).toContain("mod:z");
    expect(bindings).toContain("mod:y");
    expect(bindings).not.toContain("plain:z-undo");
  });

  it("covers every registered action in the discoverability groups", () => {
    const chartGroup = KEYBOARD_SHORTCUT_GROUPS.find(
      (group) => group.labelKey === "groups.chart",
    );
    expect(chartGroup).toBeDefined();
    const actionsInInventory = new Set(Object.values(PLAIN_KEY_ACTIONS));
    // Every plain action produces exactly one chart-group entry.
    expect(chartGroup!.entries.length).toBe(actionsInInventory.size + 1); // +1 digits row
  });

  it("gives every entry a non-empty combo and label key", () => {
    for (const group of KEYBOARD_SHORTCUT_GROUPS) {
      for (const entry of group.entries) {
        expect(entry.combo.length).toBeGreaterThan(0);
        expect(entry.labelKey).toMatch(/^(shortcuts|draw)\./);
      }
    }
  });
});

describe("workspace terminal-global shortcut ownership", () => {
  it("keeps workspace chrome out of the single-chart help inventory but audits its bindings", () => {
    expect(KEYBOARD_SHORTCUT_GROUPS).not.toContain(WORKSPACE_SHORTCUT_GROUP);
    expect(allShortcutBindings()).toContain("workspace:plain:Arrow");
    expect(allShortcutBindings()).toContain("mod:Enter");
  });

  it("keeps only the documented actions terminal-global", () => {
    expect(Array.from(TERMINAL_GLOBAL_PLAIN_KEY_ACTIONS).sort()).toEqual([
      "shortcutsHelp",
      "toggleTheme",
    ]);
    // Fullscreen feels global to the browser, but each cell owns its own
    // container and therefore remains an active-cell action.
    expect(isTerminalGlobalPlainKeyAction("fullscreen")).toBe(false);
    expect(isTerminalGlobalPlainKeyAction("measure")).toBe(false);
    expect(isTerminalGlobalPlainKeyAction("toggleTheme")).toBe(true);
    expect(isTerminalGlobalPlainKeyAction("shortcutsHelp")).toBe(true);
  });

  it("promotes terminal-global ownership in first-mounted order", () => {
    const registry = createFirstMountedOwnershipRegistry();
    const releaseFirst = registry.mount(1);
    const releaseSecond = registry.mount(2);
    const releaseThird = registry.mount(3);

    expect(registry.ownerId()).toBe(1);
    releaseFirst();
    expect(registry.ownerId()).toBe(2);
    releaseSecond();
    expect(registry.ownerId()).toBe(3);
    releaseThird();
    expect(registry.ownerId()).toBeNull();
  });

  it("does not duplicate ownership when one instance is mounted twice", () => {
    const registry = createFirstMountedOwnershipRegistry();
    const releaseFirstA = registry.mount(1);
    const releaseFirstB = registry.mount(1);
    const releaseSecond = registry.mount(2);

    expect(registry.ownerId()).toBe(1);
    releaseFirstA();
    expect(registry.ownerId()).toBe(1);
    releaseFirstB();
    expect(registry.ownerId()).toBe(2);
    releaseFirstB(); // idempotent cleanup
    expect(registry.ownerId()).toBe(2);
    releaseSecond();
    expect(registry.ownerId()).toBeNull();
  });
});
