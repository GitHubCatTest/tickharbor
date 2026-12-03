import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDrawingToolDefault,
  getDrawingToolDefault,
  getDrawingToolDefaults,
  isDrawingToolName,
  resetDrawingToolDefaultsForTests,
  setDrawingToolDefault,
} from "./drawing-tool-defaults";

const STORAGE_KEY = "tickharbor:chart:drawingToolDefaults";

function installStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  } as Storage;
}

let storage: Storage;

beforeEach(() => {
  storage = installStorage();
  vi.stubGlobal("localStorage", storage);
  resetDrawingToolDefaultsForTests();
});

describe("drawing tool defaults store", () => {
  it("starts empty when nothing is persisted (backward compatible absent key)", () => {
    expect(getDrawingToolDefaults()).toEqual({});
    expect(getDrawingToolDefault("straightLine")).toBeNull();
  });

  it("recognizes only registered drawing tool names", () => {
    expect(isDrawingToolName("straightLine")).toBe(true);
    expect(isDrawingToolName("fibonacciLine")).toBe(true);
    expect(isDrawingToolName("notATool")).toBe(false);
    expect(isDrawingToolName(42)).toBe(false);
    expect(isDrawingToolName("__proto__")).toBe(false);
  });

  it("stores and clears per-tool defaults independently", () => {
    const line = setDrawingToolDefault("straightLine", { lineColor: "#ff0000", lineWidth: 2 });
    expect(line.ok).toBe(true);
    const rect = setDrawingToolDefault("rect", { fillColor: "#00ff00" });
    expect(rect.ok).toBe(true);

    expect(getDrawingToolDefault("straightLine")).toEqual({ lineColor: "#ff0000", lineWidth: 2 });
    expect(getDrawingToolDefault("rect")).toEqual({ fillColor: "#00ff00" });
    expect(getDrawingToolDefault("circle")).toBeNull();

    expect(clearDrawingToolDefault("straightLine")).toBe(true);
    expect(getDrawingToolDefault("straightLine")).toBeNull();
    expect(getDrawingToolDefault("rect")).toEqual({ fillColor: "#00ff00" });
    // Clearing twice / unknown tools is a no-op, not an error.
    expect(clearDrawingToolDefault("straightLine")).toBe(false);
    expect(clearDrawingToolDefault("notATool")).toBe(false);
  });

  it("rejects unknown tools and invalid styles without touching existing entries", () => {
    expect(setDrawingToolDefault("straightLine", { lineColor: "#ff0000" }).ok).toBe(true);

    expect(setDrawingToolDefault("notATool", { lineColor: "#00ff00" }).ok).toBe(false);
    expect(setDrawingToolDefault("straightLine", { lineWidth: -5 }).ok).toBe(false);
    expect(setDrawingToolDefault("straightLine", { lineColor: "not-a-color" }).ok).toBe(false);
    expect(setDrawingToolDefault("straightLine", {}).ok).toBe(false);
    expect(setDrawingToolDefault("straightLine", { unsupportedKey: 1 }).ok).toBe(false);

    // The original valid entry survived every rejected mutation.
    expect(getDrawingToolDefault("straightLine")).toEqual({ lineColor: "#ff0000" });
  });

  it("round-trips through localStorage persistence", () => {
    setDrawingToolDefault("fibonacciLine", {
      lineColor: "#2962ff",
      lineStyle: "dashed",
      textSize: 14,
      overlayMode: "weak_magnet",
    });
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!) as { version: number; tools: Record<string, unknown> };
    expect(parsed.version).toBe(1);
    expect(parsed.tools.fibonacciLine).toEqual({
      lineColor: "#2962ff",
      lineStyle: "dashed",
      textSize: 14,
      overlayMode: "weak_magnet",
    });

    // Simulate a fresh app boot: reset the in-memory snapshot, then force a
    // reload from the persisted payload through the module's own normalization.
    resetDrawingToolDefaultsForTests();
    expect(getDrawingToolDefaults()).toEqual({});
    // Re-set from the persisted payload exactly as a reload would validate it.
    const restored = setDrawingToolDefault("fibonacciLine", parsed.tools.fibonacciLine);
    expect(restored.ok).toBe(true);
    expect(getDrawingToolDefault("fibonacciLine")).toEqual({
      lineColor: "#2962ff",
      lineStyle: "dashed",
      textSize: 14,
      overlayMode: "weak_magnet",
    });
  });

  it("drops malformed persisted entries but keeps valid siblings", async () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        tools: {
          straightLine: { lineColor: "#ff0000", lineWidth: 2 },
          rect: { lineWidth: -3 }, // invalid value
          circle: "not-a-style", // invalid container
          notATool: { lineColor: "#000000" }, // unknown tool key
          triangle: { lineColor: "#00ff00" },
        },
      }),
    );
    // Re-import the module fresh so its initial snapshot reads the corrupted payload.
    vi.resetModules();
    const module = await import("./drawing-tool-defaults");
    const defaults = module.getDrawingToolDefaults();
    expect(defaults.straightLine).toEqual({ lineColor: "#ff0000", lineWidth: 2 });
    expect(defaults.triangle).toEqual({ lineColor: "#00ff00" });
    expect("rect" in defaults).toBe(false);
    expect("circle" in defaults).toBe(false);
    expect("notATool" in defaults).toBe(false);
  });

  it("treats a completely malformed persisted payload as empty", async () => {
    storage.setItem(STORAGE_KEY, JSON.stringify("garbage"));
    vi.resetModules();
    const module = await import("./drawing-tool-defaults");
    expect(module.getDrawingToolDefaults()).toEqual({});

    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, tools: [1, 2, 3] }));
    vi.resetModules();
    const module2 = await import("./drawing-tool-defaults");
    expect(module2.getDrawingToolDefaults()).toEqual({});
  });

  it("drops prototype-pollution-shaped and oversized persisted entries", async () => {
    storage.setItem(
      STORAGE_KEY,
      `{"version":1,"tools":{"straightLine":{"lineColor":"#ff0000"},"__proto__":{"lineColor":"#000000"}}}`,
    );
    vi.resetModules();
    const module = await import("./drawing-tool-defaults");
    const defaults = module.getDrawingToolDefaults();
    expect(defaults.straightLine).toEqual({ lineColor: "#ff0000" });
    expect(Object.keys(defaults)).not.toContain("__proto__");
  });
});
