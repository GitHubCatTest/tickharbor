import { describe, expect, it } from "vitest";
import {
  loadScriptEditorDraft,
  normalizeScriptEditorDraft,
  saveScriptEditorDraft,
  SCRIPT_EDITOR_STORAGE_KEY,
  SCRIPT_STORAGE_PREFIX,
  type ScriptKeyValueStorage,
} from "./script-persistence";

function memStorage(): ScriptKeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  };
}

describe("script editor persistence validation", () => {
  it("accepts a complete valid draft", () => {
    expect(
      normalizeScriptEditorDraft({
        code: "return dataList",
        scriptName: "Draft",
        params: "14",
        placement: "main",
      }),
    ).toEqual({
      code: "return dataList",
      scriptName: "Draft",
      params: "14",
      placement: "main",
    });
  });

  it("rejects partial drafts, invalid placement, and oversized fields", () => {
    expect(normalizeScriptEditorDraft(null)).toBeNull();
    expect(normalizeScriptEditorDraft({ code: "return dataList" })).toBeNull();
    expect(
      normalizeScriptEditorDraft({
        code: "return dataList",
        scriptName: "Draft",
        params: "14",
        placement: " sideways ",
      }),
    ).toBeNull();
    expect(
      normalizeScriptEditorDraft({
        code: "x".repeat(50_001),
        scriptName: "Draft",
        params: "14",
        placement: "sub",
      }),
    ).toBeNull();
  });
});

describe("script editor draft storage round-trip", () => {
  it("saves and reloads a draft through injected storage", () => {
    const storage = memStorage();
    const draft = { code: "return []", scriptName: "Draft", params: "14", placement: "sub" as const };
    saveScriptEditorDraft(draft, storage);
    expect(storage.map.has(SCRIPT_STORAGE_PREFIX + SCRIPT_EDITOR_STORAGE_KEY)).toBe(true);
    expect(loadScriptEditorDraft(storage)).toEqual(draft);
  });

  it("refuses to persist drafts that fail normalization", () => {
    const storage = memStorage();
    saveScriptEditorDraft(
      { code: "x".repeat(50_001), scriptName: "Draft", params: "14", placement: "sub" },
      storage,
    );
    expect(storage.map.size).toBe(0);
  });

  it("returns null for corrupted or invalid stored content", () => {
    const storage = memStorage();
    expect(loadScriptEditorDraft(storage)).toBeNull();
    storage.setItem(SCRIPT_STORAGE_PREFIX + SCRIPT_EDITOR_STORAGE_KEY, "{broken");
    expect(loadScriptEditorDraft(storage)).toBeNull();
    storage.setItem(SCRIPT_STORAGE_PREFIX + SCRIPT_EDITOR_STORAGE_KEY, '{"code":1}');
    expect(loadScriptEditorDraft(storage)).toBeNull();
  });
});
