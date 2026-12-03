import { useCallback, useMemo, useRef, useState } from "react";
import type { UseScriptEditorReturn } from "@/core/headless/hooks/useScriptEditor";
import {
  addScript,
  deleteScript,
  duplicateScript,
  isWorkingCopyDirty,
  loadScriptLibrary,
  MAX_LIBRARY_IMPORT_BYTES,
  mergeLibraryImport,
  parseScriptLibraryImport,
  renameScript,
  saveScriptLibrary,
  selectScript,
  serializeScriptLibrary,
  updateScriptContent,
  type LibraryScript,
  type ScriptLibraryState,
} from "./script-library";
import type { ScriptTemplate } from "./script-templates";

export interface UseScriptLibraryReturn {
  /** All saved scripts in stable order. */
  scripts: LibraryScript[];
  /** The currently selected library script (null when library is empty/detached). */
  activeScript: LibraryScript | null;
  /** True when the working copy differs from the active script's saved content. */
  isDirty: boolean;
  /** Library-level error message (empty = none). */
  libraryError: string;
  /** Library-level status message. */
  libraryStatus: string;
  /** Select a script, auto-saving unsaved changes to the current one first. */
  select: (id: string) => void;
  /** Create a new script (optionally from a template) and select it. */
  create: (template?: ScriptTemplate) => void;
  /** Save the working copy into the active script, or create one when detached. */
  save: () => void;
  /** Apply the editor's current name input as the active script's name. */
  renameActive: () => void;
  /** Duplicate the active script (or a given one) and select the copy. */
  duplicate: (id?: string) => void;
  /** Delete a script (defaults to the active one). */
  remove: (id?: string) => void;
  /** Download the whole library as a validated JSON file. */
  exportLibrary: () => void;
  /** Import scripts from a library JSON file, merging with dedupe and caps. */
  importLibrary: (file: File) => void;
  /**
   * Load the active script's saved content into the editor without changing
   * the selection. Used once on mount when no legacy draft exists — without
   * it the default template would sit in the editor posing as a dirty copy
   * of the active script (and auto-save-on-switch could overwrite it).
   */
  adoptActive: () => void;
}

type EditorPick = Pick<
  UseScriptEditorReturn,
  | "code"
  | "scriptName"
  | "params"
  | "placement"
  | "setCode"
  | "setScriptName"
  | "setParams"
  | "setPlacement"
>;

/**
 * Glue between the script editor working copy and the persisted local script
 * library. The editor hook stays library-agnostic; this hook owns selection,
 * dirty tracking, and CRUD. Draft persistence (the legacy `script.editor`
 * key consumed by backups) stays in the dialog and is untouched here.
 */
export function useScriptLibrary(editor: EditorPick): UseScriptLibraryReturn {
  const [library, setLibrary] = useState<ScriptLibraryState>(() => loadScriptLibrary());
  const [libraryError, setLibraryError] = useState("");
  const [libraryStatus, setLibraryStatus] = useState("");
  const libraryRef = useRef(library);
  libraryRef.current = library;

  const {
    code,
    scriptName,
    params,
    placement,
    setCode,
    setScriptName,
    setParams,
    setPlacement,
  } = editor;

  const persist = useCallback((next: ScriptLibraryState) => {
    libraryRef.current = next;
    setLibrary(next);
    saveScriptLibrary(next);
  }, []);

  const loadIntoEditor = useCallback(
    (script: LibraryScript) => {
      setCode(script.code);
      setScriptName(script.name);
      setParams(script.params);
      setPlacement(script.placement);
    },
    [setCode, setScriptName, setParams, setPlacement],
  );

  const activeScript = useMemo(
    () => library.scripts.find((script) => script.id === library.activeId) ?? null,
    [library],
  );

  const isDirty = useMemo(
    () =>
      isWorkingCopyDirty(library, {
        name: scriptName,
        code,
        params,
        placement,
      }),
    [library, scriptName, code, params, placement],
  );

  /** Auto-save the working copy into the active script when it is dirty. */
  const autoSaveActive = useCallback((): ScriptLibraryState => {
    const state = libraryRef.current;
    const active = state.scripts.find((script) => script.id === state.activeId);
    if (!active) return state;
    const working = { name: scriptName, code, params, placement };
    if (!isWorkingCopyDirty(state, working)) return state;
    const result = updateScriptContent(state, active.id, working, Date.now());
    if (!result.ok) return state;
    return result.state;
  }, [code, scriptName, params, placement]);

  const select = useCallback(
    (id: string) => {
      const current = libraryRef.current;
      if (id === current.activeId) return;
      // Never silently discard unsaved edits: switching scripts first saves
      // the dirty working copy back into the previously active script.
      const withSaved = autoSaveActive();
      const result = selectScript(withSaved, id);
      if (!result.ok) {
        setLibraryStatus("");
        setLibraryError(result.errors.join(" "));
        return;
      }
      persist(result.state);
      const target = result.state.scripts.find((script) => script.id === id);
      if (target) loadIntoEditor(target);
      setLibraryError("");
      setLibraryStatus("");
    },
    [autoSaveActive, loadIntoEditor, persist],
  );

  const create = useCallback(
    (template?: ScriptTemplate) => {
      const state = autoSaveActive();
      const input = template
        ? {
            name: template.name,
            code: template.code,
            params: template.params,
            placement: template.placement,
          }
        : {
            name: "Untitled script",
            code: "// New script — return one object per candle.\n\nconst closes = dataList.map(d => d.close)\n\nreturn closes.map(close => ({ close }))",
            params: "14",
            placement: "sub" as const,
          };
      const result = addScript(state, input, Date.now());
      if (!result.ok) {
        setLibraryStatus("");
        setLibraryError(result.errors.join(" "));
        return;
      }
      persist(result.state);
      if (result.script) loadIntoEditor(result.script);
      setLibraryError("");
      setLibraryStatus(template ? `Created from template: ${result.script?.name}` : "Script created.");
    },
    [autoSaveActive, loadIntoEditor, persist],
  );

  const save = useCallback(() => {
    const state = libraryRef.current;
    const active = state.scripts.find((script) => script.id === state.activeId);
    // A blank name input must not make saving impossible: fall back to the
    // script's existing name (or a generic one for a detached working copy)
    // and mirror the final name back into the input below.
    const fallbackName = active?.name ?? "Untitled script";
    const working = {
      name: scriptName.trim() || fallbackName,
      code,
      params,
      placement,
    };
    const result = active
      ? updateScriptContent(state, active.id, working, Date.now())
      : addScript(state, working, Date.now());
    if (!result.ok) {
      setLibraryStatus("");
      setLibraryError(result.errors.join(" "));
      return;
    }
    persist(result.state);
    // The saved name may have been deduplicated or fallen back — mirror the
    // final name back so the working copy matches the saved content exactly
    // (clean state).
    if (result.script) {
      if (result.script.name !== scriptName) setScriptName(result.script.name);
      if (!active) loadIntoEditor(result.script);
    }
    setLibraryError("");
    setLibraryStatus(`Saved ${result.script?.name ?? "script"}.`);
  }, [code, scriptName, params, placement, persist, loadIntoEditor, setScriptName]);

  const renameActive = useCallback(() => {
    const state = libraryRef.current;
    const active = state.scripts.find((script) => script.id === state.activeId);
    if (!active) {
      setLibraryStatus("");
      setLibraryError("No script selected to rename.");
      return;
    }
    const result = renameScript(state, active.id, scriptName, Date.now());
    if (!result.ok) {
      setLibraryStatus("");
      setLibraryError(result.errors.join(" "));
      return;
    }
    persist(result.state);
    if (result.script && result.script.name !== scriptName) setScriptName(result.script.name);
    setLibraryError("");
    setLibraryStatus(`Renamed to ${result.script?.name ?? "script"}.`);
  }, [scriptName, persist, setScriptName]);

  const duplicate = useCallback(
    (id?: string) => {
      const state = libraryRef.current;
      const targetId = id ?? state.activeId;
      if (!targetId) {
        setLibraryStatus("");
        setLibraryError("No script selected to duplicate.");
        return;
      }
      const result = duplicateScript(state, targetId, Date.now());
      if (!result.ok) {
        setLibraryStatus("");
        setLibraryError(result.errors.join(" "));
        return;
      }
      persist(result.state);
      if (result.script) loadIntoEditor(result.script);
      setLibraryError("");
      setLibraryStatus(`Duplicated as ${result.script?.name ?? "copy"}.`);
    },
    [loadIntoEditor, persist],
  );

  const remove = useCallback(
    (id?: string) => {
      const state = libraryRef.current;
      const targetId = id ?? state.activeId;
      if (!targetId) {
        setLibraryStatus("");
        setLibraryError("No script selected to delete.");
        return;
      }
      const target = state.scripts.find((script) => script.id === targetId);
      const result = deleteScript(state, targetId);
      if (!result.ok) {
        setLibraryStatus("");
        setLibraryError(result.errors.join(" "));
        return;
      }
      persist(result.state);
      // When the active script was deleted, adopt the newly selected neighbor
      // so the editor never shows stale content masquerading as that script.
      // With nothing left, the working copy stays as unsaved content — Save
      // recreates it as a new script.
      if (targetId === state.activeId && result.state.activeId) {
        const next = result.state.scripts.find((script) => script.id === result.state.activeId);
        if (next) loadIntoEditor(next);
      }
      setLibraryError("");
      setLibraryStatus(`Deleted ${target?.name ?? "script"}.`);
    },
    [loadIntoEditor, persist],
  );

  const exportLibrary = useCallback(() => {
    const state = libraryRef.current;
    if (state.scripts.length === 0) {
      setLibraryStatus("");
      setLibraryError("Nothing to export — the library is empty.");
      return;
    }
    const json = serializeScriptLibrary(state);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "tickharbor-scripts.json";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setLibraryError("");
    setLibraryStatus(`Exported ${state.scripts.length} script(s).`);
  }, []);

  const importLibrary = useCallback(
    (file: File) => {
      if (!/\.json$/i.test(file.name)) {
        setLibraryStatus("");
        setLibraryError("Import a .json script library file.");
        return;
      }
      if (file.size <= 0) {
        setLibraryStatus("");
        setLibraryError("The selected library file is empty.");
        return;
      }
      if (file.size > MAX_LIBRARY_IMPORT_BYTES) {
        setLibraryStatus("");
        setLibraryError(`The selected library file is too large (maximum ${MAX_LIBRARY_IMPORT_BYTES / 1000} KB).`);
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result;
        if (typeof content !== "string") {
          setLibraryStatus("");
          setLibraryError(`Could not read ${file.name} as text.`);
          return;
        }
        const parsed = parseScriptLibraryImport(content);
        if (!parsed.ok) {
          setLibraryStatus("");
          setLibraryError(`Cannot import ${file.name}: ${parsed.errors.join(" ")}`);
          return;
        }
        const merged = mergeLibraryImport(libraryRef.current, parsed.entries, Date.now());
        if (!merged.ok) {
          setLibraryStatus("");
          setLibraryError(`Cannot import ${file.name}: ${merged.errors.join(" ")}`);
          return;
        }
        persist(merged.state);
        if (merged.script) loadIntoEditor(merged.script);
        setLibraryError("");
        const skipped = merged.warnings.find((warning) => warning.startsWith("import:skipped-cap:"));
        setLibraryStatus(
          `Imported ${parsed.entries.length} script(s) from ${file.name}.` +
            (skipped ? ` ${skipped.split(":").pop()} skipped — library full.` : ""),
        );
      };
      reader.onerror = () => {
        setLibraryStatus("");
        setLibraryError(`Could not read ${file.name}.`);
      };
      reader.readAsText(file);
    },
    [loadIntoEditor, persist],
  );

  const adoptActive = useCallback(() => {
    const state = libraryRef.current;
    const active = state.scripts.find((script) => script.id === state.activeId);
    if (active) loadIntoEditor(active);
  }, [loadIntoEditor]);

  return {
    scripts: library.scripts,
    activeScript,
    isDirty,
    libraryError,
    libraryStatus,
    select,
    create,
    save,
    renameActive,
    duplicate,
    remove,
    exportLibrary,
    importLibrary,
    adoptActive,
  };
}
