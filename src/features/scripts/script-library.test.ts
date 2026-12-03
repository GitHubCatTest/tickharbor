import { describe, expect, it } from "vitest";
import {
  addScript,
  createEmptyLibraryState,
  deleteScript,
  duplicateScript,
  isWorkingCopyDirty,
  libraryFromLegacyDraft,
  loadScriptLibrary,
  makeUniqueScriptName,
  MAX_LIBRARY_SCRIPTS,
  MAX_LIBRARY_SERIALIZED_BYTES,
  mergeLibraryImport,
  normalizeScriptLibraryState,
  parseScriptLibraryImport,
  renameScript,
  saveScriptLibrary,
  scanKeyTree,
  selectScript,
  serializeScriptLibrary,
  updateScriptContent,
  validateScriptName,
  SCRIPT_LIBRARY_FORMAT,
  SCRIPT_LIBRARY_VERSION,
  SCRIPT_LIBRARY_STORAGE_KEY,
  type LibraryScriptInput,
  type ScriptLibraryState,
} from "./script-library";
import {
  saveScriptEditorDraft,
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

function input(overrides: Partial<LibraryScriptInput> = {}): LibraryScriptInput {
  return {
    name: "Alpha",
    code: "return dataList.map(d => ({ close: d.close }))",
    params: "14",
    placement: "sub",
    ...overrides,
  };
}

function stateWith(...names: string[]): ScriptLibraryState {
  let state = createEmptyLibraryState();
  names.forEach((name, index) => {
    const result = addScript(state, input({ name }), 1000 + index);
    if (!result.ok) throw new Error(`setup failed for ${name}`);
    state = result.state;
  });
  return state;
}

describe("validateScriptName", () => {
  it("accepts ordinary names and rejects bad ones", () => {
    expect(validateScriptName("My script 2")).toBeNull();
    expect(validateScriptName("")).toBe("name:empty");
    expect(validateScriptName("   ")).toBe("name:empty");
    expect(validateScriptName("x".repeat(121))).toBe("name:too-long");
    expect(validateScriptName("bad\u0002name")).toBe("name:control-chars");
    expect(validateScriptName(42)).toBe("name:not-string");
    // Tab/newline inside a name are control chars too.
    expect(validateScriptName("bad\tname")).toBe("name:control-chars");
  });
});

describe("makeUniqueScriptName", () => {
  it("returns the base when free and suffixes collisions", () => {
    const taken = new Set(["alpha", "alpha (2)"]);
    expect(makeUniqueScriptName("Beta", taken)).toBe("Beta");
    expect(makeUniqueScriptName("Alpha", taken)).toBe("Alpha (3)");
  });

  it("matches case-insensitively and stays within the length cap", () => {
    const taken = new Set(["ALPHA"]);
    expect(makeUniqueScriptName("alpha", taken)).toBe("alpha (2)");
    const long = "x".repeat(120);
    const unique = makeUniqueScriptName(long, new Set([long.toLocaleLowerCase()]));
    expect(unique.length).toBeLessThanOrEqual(120);
    expect(unique).toMatch(/\(2\)$/);
  });
});

describe("normalizeScriptLibraryState", () => {
  it("round-trips a valid state", () => {
    const state = stateWith("One", "Two");
    expect(normalizeScriptLibraryState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it("rejects non-objects, wrong version, unknown keys", () => {
    expect(normalizeScriptLibraryState(null)).toBeNull();
    expect(normalizeScriptLibraryState([])).toBeNull();
    expect(normalizeScriptLibraryState({ version: 99, activeId: null, scripts: [] })).toBeNull();
    expect(
      normalizeScriptLibraryState({ version: 1, activeId: null, scripts: [], extra: 1 }),
    ).toBeNull();
  });

  it("rejects prototype-pollution keys at root and in entries", () => {
    const root = JSON.parse(
      '{"version":1,"activeId":null,"scripts":[],"__proto__":{"x":1}}',
    );
    expect(normalizeScriptLibraryState(root)).toBeNull();
    const entry = JSON.parse(
      '{"version":1,"activeId":null,"scripts":[{"id":"sc_abc","name":"A","code":"x","params":"","placement":"sub","createdAt":1,"updatedAt":1,"constructor":{}}]}',
    );
    expect(normalizeScriptLibraryState(entry)).toBeNull();
  });

  it("rejects duplicate ids and case-insensitive duplicate names", () => {
    const base = stateWith("One");
    const script = base.scripts[0];
    const dupeId = {
      version: 1,
      activeId: null,
      scripts: [script, { ...script, name: "Different" }],
    };
    expect(normalizeScriptLibraryState(dupeId)).toBeNull();
    const dupeName = {
      version: 1,
      activeId: null,
      scripts: [script, { ...script, id: "sc_other", name: "ONE" }],
    };
    expect(normalizeScriptLibraryState(dupeName)).toBeNull();
  });

  it("rejects dangling activeId, invalid ids, oversized fields, bad placement", () => {
    const base = stateWith("One");
    const script = base.scripts[0];
    expect(
      normalizeScriptLibraryState({ version: 1, activeId: "sc_missing", scripts: [script] }),
    ).toBeNull();
    expect(
      normalizeScriptLibraryState({
        version: 1,
        activeId: null,
        scripts: [{ ...script, id: "bad id!" }],
      }),
    ).toBeNull();
    expect(
      normalizeScriptLibraryState({
        version: 1,
        activeId: null,
        scripts: [{ ...script, code: "x".repeat(50_001) }],
      }),
    ).toBeNull();
    expect(
      normalizeScriptLibraryState({
        version: 1,
        activeId: null,
        scripts: [{ ...script, placement: "sideways" }],
      }),
    ).toBeNull();
    expect(
      normalizeScriptLibraryState({
        version: 1,
        activeId: null,
        scripts: [{ ...script, updatedAt: -5 }],
      }),
    ).toBeNull();
  });
});

describe("library CRUD operations", () => {
  it("addScript appends, selects, and deduplicates names", () => {
    let state = createEmptyLibraryState();
    const first = addScript(state, input({ name: "Alpha" }), 100);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    state = first.state;
    expect(state.activeId).toBe(first.script!.id);

    const dupe = addScript(state, input({ name: "alpha" }), 200);
    expect(dupe.ok).toBe(true);
    if (!dupe.ok) return;
    expect(dupe.script!.name).toBe("alpha (2)");
    expect(dupe.warnings).toContain("name:deduplicated");
  });

  it("addScript enforces the capacity cap and validates fields", () => {
    let state = createEmptyLibraryState();
    for (let index = 0; index < MAX_LIBRARY_SCRIPTS; index++) {
      const result = addScript(state, input({ name: `S${index}` }), index);
      if (!result.ok) throw new Error("setup failed");
      state = result.state;
    }
    const overflow = addScript(state, input({ name: "Overflow" }), 999);
    expect(overflow.ok).toBe(false);
    if (overflow.ok) return;
    expect(overflow.errors).toContain("library:full");

    expect(addScript(createEmptyLibraryState(), input({ name: " " }), 1).ok).toBe(false);
    expect(
      addScript(createEmptyLibraryState(), input({ code: "x".repeat(50_001) }), 1).ok,
    ).toBe(false);
    expect(
      addScript(createEmptyLibraryState(), input({ placement: "nope" as never }), 1).ok,
    ).toBe(false);
  });

  it("renameScript renames with dedupe and rejects missing scripts", () => {
    const state = stateWith("Alpha", "Beta");
    const alpha = state.scripts[0];
    const renamed = renameScript(state, alpha.id, "Beta", 5000);
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.script!.name).toBe("Beta (2)");
    expect(renameScript(state, "sc_missing", "X", 1).ok).toBe(false);
    expect(renameScript(state, alpha.id, "", 1).ok).toBe(false);
  });

  it("updateScriptContent overwrites content and bumps updatedAt", () => {
    const state = stateWith("Alpha");
    const alpha = state.scripts[0];
    const result = updateScriptContent(
      state,
      alpha.id,
      input({ name: "Alpha", code: "return []", params: "5", placement: "main" }),
      9999,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const updated = result.state.scripts[0];
    expect(updated.code).toBe("return []");
    expect(updated.params).toBe("5");
    expect(updated.placement).toBe("main");
    expect(updated.updatedAt).toBe(9999);
    expect(updated.createdAt).toBe(alpha.createdAt);
  });

  it("duplicateScript copies content under a unique name and selects it", () => {
    const state = stateWith("Alpha");
    const alpha = state.scripts[0];
    const result = duplicateScript(state, alpha.id, 7000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.script!.name).toBe("Alpha copy");
    expect(result.script!.code).toBe(alpha.code);
    expect(result.script!.id).not.toBe(alpha.id);
    expect(result.state.activeId).toBe(result.script!.id);
  });

  it("deleteScript removes and reselects a neighbor", () => {
    const state = stateWith("Alpha", "Beta", "Gamma");
    const beta = state.scripts[1];
    const selected = selectScript(state, beta.id);
    if (!selected.ok) throw new Error("setup failed");
    const result = deleteScript(selected.state, beta.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.scripts.map((script) => script.name)).toEqual(["Alpha", "Gamma"]);
    // Neighbor at the same index position (or the last one) becomes active.
    expect(result.state.activeId).toBe(result.state.scripts[1].id);
    // Deleting everything ends with no active script.
    let empty = result.state;
    for (const script of [...empty.scripts]) {
      const step = deleteScript(empty, script.id);
      if (!step.ok) throw new Error("delete failed");
      empty = step.state;
    }
    expect(empty.scripts).toEqual([]);
    expect(empty.activeId).toBeNull();
  });

  it("isWorkingCopyDirty compares all four fields against the active script", () => {
    const state = stateWith("Alpha");
    const alpha = state.scripts[0];
    const clean = { name: alpha.name, code: alpha.code, params: alpha.params, placement: alpha.placement };
    expect(isWorkingCopyDirty(state, clean)).toBe(false);
    expect(isWorkingCopyDirty(state, { ...clean, code: "// changed" })).toBe(true);
    expect(isWorkingCopyDirty(state, { ...clean, params: "99" })).toBe(true);
    expect(isWorkingCopyDirty(state, { ...clean, placement: "main" })).toBe(true);
    expect(isWorkingCopyDirty(state, { ...clean, name: "Renamed" })).toBe(true);
    // Detached working copies are never dirty (nothing to compare against).
    expect(isWorkingCopyDirty(createEmptyLibraryState(), clean)).toBe(false);
  });
});

describe("library storage and migration", () => {
  it("saves and reloads a library through storage", () => {
    const storage = memStorage();
    const state = stateWith("Alpha", "Beta");
    expect(saveScriptLibrary(state, storage)).toBe(true);
    const loaded = loadScriptLibrary(storage);
    expect(loaded.scripts.map((script) => script.name)).toEqual(["Alpha", "Beta"]);
  });

  it("refuses to persist oversized or invalid states", () => {
    const storage = memStorage();
    const huge = stateWith("Alpha");
    huge.scripts[0] = { ...huge.scripts[0], code: "x".repeat(49_000) };
    // Force serialized size beyond the cap by replicating content within field caps.
    const bloated: ScriptLibraryState = {
      version: 1,
      activeId: null,
      scripts: Array.from({ length: 9 }, (_, index) => ({
        ...huge.scripts[0],
        id: `sc_big${index}`,
        name: `Big${index}`,
      })),
    };
    const serializedSize = new TextEncoder().encode(JSON.stringify(bloated)).byteLength;
    expect(serializedSize).toBeGreaterThan(MAX_LIBRARY_SERIALIZED_BYTES);
    expect(saveScriptLibrary(bloated, storage)).toBe(false);
    expect(
      storage.getItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY),
    ).toBeNull();
  });

  it("migrates the legacy single draft into a one-script library exactly once", () => {
    const storage = memStorage();
    saveScriptEditorDraft(
      { code: "return []", scriptName: "Legacy draft", params: "21", placement: "main" },
      storage,
    );
    const migrated = loadScriptLibrary(storage, 42_000);
    expect(migrated.scripts).toHaveLength(1);
    expect(migrated.scripts[0].name).toBe("Legacy draft");
    expect(migrated.scripts[0].code).toBe("return []");
    expect(migrated.scripts[0].placement).toBe("main");
    expect(migrated.activeId).toBe(migrated.scripts[0].id);

    // Deleting everything afterwards must NOT re-seed from the draft —
    // the persisted (empty) library wins.
    const deleted = deleteScript(migrated, migrated.scripts[0].id);
    if (!deleted.ok) throw new Error("delete failed");
    saveScriptLibrary(deleted.state, storage);
    const reloaded = loadScriptLibrary(storage);
    expect(reloaded.scripts).toEqual([]);
  });

  it("uses a fallback name when the legacy draft is unnamed", () => {
    const storage = memStorage();
    saveScriptEditorDraft({ code: "return []", scriptName: "", params: "", placement: "sub" }, storage);
    const migrated = loadScriptLibrary(storage);
    expect(migrated.scripts[0].name).toBe("Migrated script");
  });

  it("starts empty when nothing is stored", () => {
    const storage = memStorage();
    const loaded = loadScriptLibrary(storage);
    expect(loaded.scripts).toEqual([]);
    expect(loaded.activeId).toBeNull();
  });

  it("recovers from corrupted library storage by re-migrating the draft", () => {
    const storage = memStorage();
    saveScriptEditorDraft({ code: "return []", scriptName: "Draft", params: "", placement: "sub" }, storage);
    storage.setItem(SCRIPT_STORAGE_PREFIX + SCRIPT_LIBRARY_STORAGE_KEY, "{corrupted json");
    const loaded = loadScriptLibrary(storage);
    expect(loaded.scripts).toHaveLength(1);
    expect(loaded.scripts[0].name).toBe("Draft");
  });

  it("libraryFromLegacyDraft preserves content verbatim", () => {
    const library = libraryFromLegacyDraft(
      { code: "// code", scriptName: "  ", params: "1,2", placement: "sub" },
      123,
    );
    expect(library.scripts[0].createdAt).toBe(123);
    expect(library.scripts[0].params).toBe("1,2");
  });
});

describe("scanKeyTree", () => {
  it("finds credential-shaped keys at any depth", () => {
    const scan = scanKeyTree({ a: { nested: [{ api_key: "x" }] } });
    expect(scan.credentialKeys).toHaveLength(1);
    expect(scan.credentialKeys[0]).toContain("api_key");
  });

  it("finds prototype-pollution keys and ignores ordinary keys", () => {
    const scan = scanKeyTree(JSON.parse('{"safe":{"__proto__":{"x":1}}}'));
    expect(scan.prototypeKeys).toHaveLength(1);
    const ordinary = scanKeyTree({ author: "me", color: "red", name: "Alpha" });
    expect(ordinary.credentialKeys).toEqual([]);
    expect(ordinary.prototypeKeys).toEqual([]);
    // camelCase and snake_case credential shapes are both caught.
    expect(scanKeyTree({ apiKey: "x" }).credentialKeys).toHaveLength(1);
    expect(scanKeyTree({ refresh_token: "x" }).credentialKeys).toHaveLength(1);
  });
});

describe("library import/export", () => {
  it("round-trips through serialize and parse", () => {
    const state = stateWith("Alpha", "Beta");
    const json = serializeScriptLibrary(state, "2024-01-01T00:00:00.000Z");
    const file = JSON.parse(json);
    expect(file.format).toBe(SCRIPT_LIBRARY_FORMAT);
    expect(file.version).toBe(SCRIPT_LIBRARY_VERSION);
    // Ids never leave the app.
    expect(file.scripts.every((script: Record<string, unknown>) => !("id" in script))).toBe(true);
    const parsed = parseScriptLibraryImport(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.entries.map((entry) => entry.name)).toEqual(["Alpha", "Beta"]);
  });

  it("merges entries with deduped names and regenerated ids", () => {
    const state = stateWith("Alpha");
    const json = serializeScriptLibrary(stateWith("Alpha", "Gamma"));
    const parsed = parseScriptLibraryImport(json);
    if (!parsed.ok) throw new Error("parse failed");
    const merged = mergeLibraryImport(state, parsed.entries, 5000);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    const names = merged.state.scripts.map((script) => script.name);
    expect(names).toEqual(["Alpha", "Alpha (2)", "Gamma"]);
    const ids = new Set(merged.state.scripts.map((script) => script.id));
    expect(ids.size).toBe(3);
    // The last imported script becomes active.
    expect(merged.state.activeId).toBe(merged.state.scripts[2].id);
  });

  it("skips entries beyond capacity instead of failing the import", () => {
    let state = createEmptyLibraryState();
    for (let index = 0; index < MAX_LIBRARY_SCRIPTS - 1; index++) {
      const result = addScript(state, input({ name: `S${index}` }), index);
      if (!result.ok) throw new Error("setup failed");
      state = result.state;
    }
    const json = serializeScriptLibrary(stateWith("X", "Y", "Z"));
    const parsed = parseScriptLibraryImport(json);
    if (!parsed.ok) throw new Error("parse failed");
    const merged = mergeLibraryImport(state, parsed.entries, 5000);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.state.scripts).toHaveLength(MAX_LIBRARY_SCRIPTS);
    expect(merged.warnings.some((warning) => warning.startsWith("import:skipped-cap:2"))).toBe(true);
  });

  it("rejects malformed import files strictly", () => {
    expect(parseScriptLibraryImport("").ok).toBe(false);
    expect(parseScriptLibraryImport("not json").ok).toBe(false);
    expect(parseScriptLibraryImport("{}").ok).toBe(false);
    expect(parseScriptLibraryImport('{"format":"other","version":1,"scripts":[]}').ok).toBe(false);
    const wrongVersion = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 99,
      scripts: [],
    });
    const wrongVersionResult = parseScriptLibraryImport(wrongVersion);
    expect(wrongVersionResult.ok).toBe(false);
    if (!wrongVersionResult.ok) expect(wrongVersionResult.errors[0]).toMatch(/version/);
    const unknownKey = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 1,
      scripts: [],
      evil: true,
    });
    expect(parseScriptLibraryImport(unknownKey).ok).toBe(false);
  });

  it("rejects credential-shaped keys anywhere in the tree", () => {
    const file = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 1,
      scripts: [
        {
          name: "A",
          code: "return []",
          params: "",
          placement: "sub",
          createdAt: 1,
          updatedAt: 1,
          apiKey: "secret",
        },
      ],
    });
    const result = parseScriptLibraryImport(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/credential/);
  });

  it("rejects prototype-pollution keys in import files", () => {
    const file = `{"format":"${SCRIPT_LIBRARY_FORMAT}","version":1,"scripts":[{"name":"A","code":"return []","params":"","placement":"sub","createdAt":1,"updatedAt":1}],"__proto__":{"polluted":true}}`;
    const result = parseScriptLibraryImport(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/prototype/);
  });

  it("rejects entries with bad fields but reports per-entry paths", () => {
    const file = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 1,
      scripts: [
        { name: "", code: "return []", params: "", placement: "sub" },
        { name: "Ok", code: "return []", params: "", placement: "sideways" },
      ],
    });
    const result = parseScriptLibraryImport(file);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((error) => error.startsWith("scripts[0]"))).toBe(true);
      expect(result.errors.some((error) => error.startsWith("scripts[1]"))).toBe(true);
    }
  });

  it("rejects unknown entry keys and oversized content", () => {
    const file = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 1,
      scripts: [{ name: "A", code: "return []", params: "", placement: "sub", extra: 1 }],
    });
    expect(parseScriptLibraryImport(file).ok).toBe(false);
    const huge = JSON.stringify({
      format: SCRIPT_LIBRARY_FORMAT,
      version: 1,
      scripts: [{ name: "A", code: "x".repeat(50_001), params: "", placement: "sub" }],
    });
    expect(parseScriptLibraryImport(huge).ok).toBe(false);
  });
});
