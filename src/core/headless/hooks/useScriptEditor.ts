import { useState, useCallback, useEffect, useMemo, useRef, useId } from "react";
import { registerIndicator } from "klinecharts";
import type { Chart, KLineData } from "klinecharts";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import TA from "../utils/TA";

const DEFAULT_SCRIPT = `// Custom Indicator — Pine Script Style
// Available: TA, dataList, params

const period = params[0] ?? 14
const closes = dataList.map(d => d.close)
const highs  = dataList.map(d => d.high)
const lows   = dataList.map(d => d.low)

// Example: RSI + Bollinger Bands
const rsi  = TA.rsi(closes, period)
const boll = TA.bollinger(closes, period, 2)

// Return one object per candle — each key = one line on chart
return rsi.map((v, i) => ({
  rsi:   v,
  upper: boll.upper[i],
  mid:   boll.mid[i],
  lower: boll.lower[i],
}))`;

const SERIES_COLORS = [
  "#2962FF",
  "#FF6D00",
  "#00BCD4",
  "#E91E63",
  "#76FF03",
  "#FFD600",
];

export const MAX_SCRIPT_SOURCE_CHARS = 50_000;
export const MAX_SCRIPT_FILE_BYTES = 100_000;

/**
 * Globals shadowed inside the best-effort execution wrapper so ordinary user
 * code cannot reach them by name. This is deliberately NOT called a sandbox:
 * JavaScript running in the page can never be fully isolated with `new Function`.
 */
const SHADOW_KEYS = [
  "window",
  "document",
  "globalThis",
  "self",
  "navigator",
  "location",
  "top",
  "parent",
  "frames",
  "opener",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "importScripts",
  "caches",
  "indexedDB",
  "localStorage",
  "sessionStorage",
  "process",
  "require",
  "module",
  "exports",
];

const BLOCKED_GLOBAL_PATTERN = new RegExp(
  `\\b(${SHADOW_KEYS.join("|")})\\b`,
);

let scriptCounter = 0;

export type ScriptPlacement = "main" | "sub";

export interface ParsedScriptParams {
  params: number[];
  invalid: string[];
}

export interface ScriptSourceValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ScriptResultValidation {
  valid: boolean;
  errors: string[];
  seriesKeys: string[];
}

export type CompiledScript = (
  ta: typeof TA,
  dataList: KLineData[],
  params: number[],
) => unknown;

/** Parse the comma-separated params input without accepting partial numbers. */
export function parseScriptParams(input: string): ParsedScriptParams {
  const params: number[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    const value = Number(token);
    if (Number.isFinite(value)) params.push(value);
    else invalid.push(token);
  }
  return { params, invalid };
}

/**
 * Blank out comments and string contents before heuristic token scans. This is
 * only a validation convenience, not a parser or security boundary.
 */
function maskJsStringsAndComments(source: string): string {
  const chars = source.split("");
  const blank = (i: number) => {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  };
  function scanQuoted(index: number, quote: "'" | '"'): number {
    blank(index);
    let escaped = false;
    for (let i = index + 1; i < chars.length; i++) {
      blank(i);
      if (escaped) {
        escaped = false;
      } else if (chars[i] === "\\") {
        escaped = true;
      } else if (chars[i] === quote) {
        return i + 1;
      }
    }
    return chars.length;
  }

  function scanTemplate(index: number): number {
    blank(index); // opening backtick
    for (let i = index + 1; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === "\\") {
        blank(i);
        if (i + 1 < chars.length) blank(i + 1);
        i++;
        continue;
      }
      if (ch === "`") {
        blank(i);
        return i + 1;
      }
      if (ch === "$" && chars[i + 1] === "{") {
        blank(i);
        blank(i + 1);
        // scanCode returns just after the closing brace; the for-loop update
        // consumes the following character, so compensate here.
        i = scanCode(i + 2, true) - 1;
        continue;
      }
      blank(i);
    }
    return chars.length;
  }

  function scanCode(index: number, inTemplateExpression: boolean): number {
    let braceDepth = 0;
    for (let i = index; i < chars.length; i++) {
      const ch = chars[i];
      const next = chars[i + 1];
      if (ch === "/" && next === "/") {
        blank(i);
        blank(i + 1);
        i += 2;
        while (i < chars.length && chars[i] !== "\n" && chars[i] !== "\r") {
          blank(i);
          i++;
        }
        i--;
      } else if (ch === "/" && next === "*") {
        blank(i);
        blank(i + 1);
        i += 2;
        while (i < chars.length) {
          const closing = chars[i] === "*" && chars[i + 1] === "/";
          blank(i);
          if (closing) {
            blank(i + 1);
            i++;
            break;
          }
          i++;
        }
      } else if (ch === "'" || ch === '"') {
        i = scanQuoted(i, ch) - 1;
      } else if (ch === "`") {
        i = scanTemplate(i) - 1;
      } else if (ch === "{") {
        braceDepth++;
      } else if (ch === "}") {
        if (inTemplateExpression && braceDepth === 0) return i + 1;
        braceDepth = Math.max(0, braceDepth - 1);
      }
    }
    return chars.length;
  }

  scanCode(0, false);
  return chars.join("");
}


/**
 * Validate source before compile/import/export. Checks are intentionally
 * conservative usability guardrails; they do not make execution a true sandbox.
 */
export function validateScriptSource(code: string): ScriptSourceValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof code !== "string" || code.trim().length === 0) {
    errors.push("Script source is empty.");
  } else if (code.length > MAX_SCRIPT_SOURCE_CHARS) {
    errors.push(`Script source is too large (maximum ${MAX_SCRIPT_SOURCE_CHARS} characters).`);
  }

  if (errors.length === 0) {
    const masked = maskJsStringsAndComments(code);
    if (/\bimport\s*(?:\(|[\w*{])/.test(masked)) {
      errors.push("import statements and dynamic import() are not supported in custom scripts.");
    }
    if (/\bexport\b/.test(masked)) {
      errors.push("export statements are not supported; return the indicator series instead.");
    }
    if (/\beval\s*\(/.test(masked) || /\bnew\s+Function\b/.test(masked) || /\brequire\s*\(/.test(masked)) {
      errors.push("eval, new Function, and require are not allowed in custom scripts.");
    }
    if (BLOCKED_GLOBAL_PATTERN.test(masked)) {
      errors.push("Browser, network, storage, and worker globals are not available inside custom scripts.");
    }
  }

  if (errors.length === 0) {
    try {
      // Compilation validates syntax without executing the function body.
      new Function(`"use strict";\n${code}`);
    } catch (e) {
      errors.push(`Syntax error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/** Compile a validated script into a reusable function with shadowed globals. */
export function compileScriptSource(code: string): CompiledScript {
  const validation = validateScriptSource(code);
  if (!validation.valid) {
    throw new Error(validation.errors.join(" "));
  }
  const allArgs = [
    ...SHADOW_KEYS,
    "TA",
    "dataList",
    "params",
    `"use strict";\n${code}`,
  ];
  const compiledFn = new Function(...allArgs) as (...args: unknown[]) => unknown;
  const shadowValues = SHADOW_KEYS.map(() => undefined);
  return (ta, dataList, params) =>
    compiledFn(...shadowValues, ta, dataList, params);
}

/** Validate the array-of-series-objects contract required by klinecharts. */
export function validateScriptResult(
  result: unknown,
  expectedLength?: number,
): ScriptResultValidation {
  const errors: string[] = [];
  const addError = (message: string) => {
    if (errors.length < 8) errors.push(message);
  };

  if (!Array.isArray(result)) {
    return {
      valid: false,
      errors: ["Script must return an Array."],
      seriesKeys: [],
    };
  }

  if (
    expectedLength !== undefined &&
    Number.isFinite(expectedLength) &&
    result.length !== Math.max(0, Math.floor(expectedLength))
  ) {
    addError(`Script returned ${result.length} rows for ${Math.max(0, Math.floor(expectedLength))} candles.`);
  }

  let seriesKeys: string[] = [];
  let sawObject = false;
  for (let index = 0; index < result.length; index++) {
    const row = result[index] as unknown;
    if (row === null || row === undefined) continue;
    if (typeof row !== "object" || Array.isArray(row)) {
      addError(`Row ${index} must be an object, null, or undefined.`);
      continue;
    }
    sawObject = true;
    const keys = Object.keys(row as Record<string, unknown>);
    if (keys.length === 0) {
      addError(`Row ${index} has no series keys.`);
      continue;
    }
    if (seriesKeys.length === 0) {
      seriesKeys = keys;
    } else {
      const extraKeys = keys.filter((key) => !seriesKeys.includes(key));
      if (extraKeys.length > 0) {
        addError(`Row ${index} introduces inconsistent series key(s): ${extraKeys.join(", ")}.`);
      }
    }
    for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
      if (value === null || value === undefined) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        addError(`Series "${key}" at row ${index} must be a finite number, null, or undefined.`);
      }
    }
  }

  if (!sawObject && result.length > 0) {
    addError("Script returned no plottable object rows.");
  }

  // An empty chart cannot reveal keys yet. Keep the historical fallback so a
  // script can still be registered and will populate once data arrives.
  if (seriesKeys.length === 0 && result.length === 0) seriesKeys = ["value"];

  return { valid: errors.length === 0, errors, seriesKeys };
}

/** Validate a file before importing it into the editor. Returns an error or null. */
export function validateScriptImportFile(
  file: Pick<File, "name" | "size">,
): string | null {
  if (!/\.(js|txt)$/i.test(file.name)) {
    return "Import a .js or .txt script file.";
  }
  if (file.size <= 0) {
    return "The selected script file is empty.";
  }
  if (file.size > MAX_SCRIPT_FILE_BYTES) {
    return `The selected script file is too large (maximum ${MAX_SCRIPT_FILE_BYTES / 1000} KB).`;
  }
  return null;
}

/** Make a safe, readable base name for exported script files. */
export function sanitizeScriptFileBaseName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/\.(?:js|txt)$/i, "")
    .replace(/\.(js|txt)$/i, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/[._-]+(?=\.)/g, "")
    .replace(/^\.+/, "")
    .slice(0, 64)
    .replace(/[._-]+$/, "");
  return cleaned || "custom_indicator";
}

export interface UseScriptEditorReturn {
  /** Current script source code */
  code: string;
  setCode: (code: string) => void;
  /** Display name of the script */
  scriptName: string;
  setScriptName: (name: string) => void;
  /** Comma-separated numeric params (e.g. "14, 26, 9") */
  params: string;
  setParams: (params: string) => void;
  /** Where to place the indicator */
  placement: ScriptPlacement;
  setPlacement: (p: ScriptPlacement) => void;
  /** Last error message (empty = no error) */
  error: string;
  /** Last status message */
  status: string;
  /** Whether the script is currently running */
  isRunning: boolean;
  /** Whether there is a script indicator currently on the chart */
  hasActiveScript: boolean;
  /** Execute the script and register the indicator */
  runScript: () => void;
  /** Remove the current script indicator from the chart */
  removeScript: () => void;
  /** Reset code to the default template */
  resetCode: () => void;
  /** Export the current code as a downloadable .js file */
  exportScript: () => void;
  /** Import a script from a File object */
  importScript: (file: File) => void;
  /** The default template code */
  defaultScript: string;
  /**
   * Live validation of the current source, recomputed when the code changes.
   * Surfaced in the UI so mistakes show before Run, not after. Validation is
   * cheap relative to editing (regex scan + syntax compile, no execution).
   */
  sourceValidation: ScriptSourceValidation;
  /** Param tokens that are not finite numbers (empty when all params parse). */
  invalidParams: string[];
}

/**
 * Headless hook for a Pine Script-style custom indicator editor.
 *
 * Scripts are plain JavaScript function bodies that receive:
 *   - `TA`       — technical analysis math library
 *   - `dataList` — KLineData[] (open, high, low, close, volume, timestamp)
 *   - `params`   — number[] from the params input
 *
 * Must return an array of objects, one per candle. Each key = one chart series.
 */
export interface ScriptEditorInitialState {
  code?: string;
  scriptName?: string;
  params?: string;
  placement?: ScriptPlacement;
}

export function useScriptEditor(initial?: ScriptEditorInitialState): UseScriptEditorReturn {
  const { state } = useKlinechartsUI();

  const [code, setCode] = useState(initial?.code ?? DEFAULT_SCRIPT);
  const [scriptName, setScriptName] = useState(initial?.scriptName ?? "");
  const [params, setParams] = useState(initial?.params ?? "14");
  const [placement, setPlacement] = useState<ScriptPlacement>(initial?.placement ?? "sub");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [isRunning, setIsRunning] = useState(false);

  // Live validation so the UI can surface problems before Run. The scan is a
  // regex pass plus a syntax-only compile of at most MAX_SCRIPT_SOURCE_CHARS —
  // a few milliseconds worst case, and only recomputed when the text changes.
  const sourceValidation = useMemo(() => validateScriptSource(code), [code]);
  const invalidParams = useMemo(() => parseScriptParams(params).invalid, [params]);

  // The live script binding. `hasActiveScript` is reactive so the UI (e.g. a
  // "Remove" button) updates immediately when a script is run/removed. The
  // owning chart is stored alongside the ids: the chart is NOT remounted on a
  // symbol/period change but IS replaced on remount, and the new instance has
  // none of our indicators — deriving `hasActiveScript` with a chart-identity
  // check (instead of a bare non-null flag) stops the UI from claiming a live
  // script whose ids point at a discarded chart, with no reset effect needed.
  const [active, setActive] = useState<{
    chart: Chart;
    name: string;
    id: string | null;
  } | null>(null);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const hasActiveScript = active !== null && active.chart === state.chart;

  // A running script indicator can vanish behind our back — loadLayout wipes
  // every indicator via chart.removeIndicator without telling this hook —
  // leaving hasActiveScript true with a Remove button that no-ops. Reconcile
  // against the chart when the provider's indicator lists change (a layout
  // load dispatches SET_MAIN/SUB_INDICATORS in the same commit).
  useEffect(() => {
    if (!active || active.chart !== state.chart || !active.id) return;
    if (state.chart!.getIndicators({ id: active.id }).length === 0) {
      setActive(null);
      setStatus("Indicator removed.");
    }
  }, [active, state.chart, state.mainIndicators, state.subIndicators]);
  // Per-instance salt for the registered template name (same pattern as
  // useCompare). The klinecharts registry is global: two provider instances
  // (multi-chart workspace) sharing one template name would silently
  // recompute chart A's indicator with chart B's code/params.
  const instanceSalt = useId().replace(/[^a-zA-Z0-9]/g, "");

  const runScript = useCallback(() => {
    const chart = state.chart;
    if (!chart) {
      setError("Chart not initialized");
      return;
    }

    setError("");
    setStatus("Running...");
    setIsRunning(true);

    try {
      const parsed = parseScriptParams(params);
      if (parsed.invalid.length > 0) {
        throw new Error(`Invalid numeric parameter(s): ${parsed.invalid.join(", ")}`);
      }

      const dataList = (chart as any).getDataList?.() ?? [];

      // Compile once. `calc` re-executes the compiled function against live
      // data on every chart data change so streamed/scrolled-in bars extend the
      // indicator instead of reusing a stale one-time result.
      const compiled = compileScriptSource(code);
      const sampleResult = compiled(TA, dataList, parsed.params);
      const resultValidation = validateScriptResult(sampleResult, dataList.length);
      if (!resultValidation.valid) {
        throw new Error(resultValidation.errors.join(" "));
      }
      const seriesKeys = resultValidation.seriesKeys;

      scriptCounter++;
      // Use a STABLE indicator template name per hook instance and let
      // `registerIndicator` overwrite the previous registration: klinecharts
      // exposes no unregister API, so an incrementing name would leak a
      // template into the global registry on every Run. The per-instance
      // salt (useId) fixes the cross-provider collision — an unsalted name
      // made a script run on chart B silently recompute chart A's indicator
      // with B's code and params. Trade-off accepted: the registry now grows
      // O(mounts) of script-editor components instead of O(1), and separate
      // React roots share the klinecharts registry with independent useId
      // counters, so the salt is unique only within one root.
      // `scriptCounter` is still used for display names below.
      const indicatorName = `_custom_script_active_${instanceSalt}`;

      const figures = seriesKeys.map((key, i) => ({
        key,
        title: `${key}: `,
        type: "line" as const,
        styles: () => ({ color: SERIES_COLORS[i % SERIES_COLORS.length] }),
      }));

      registerIndicator({
        name: indicatorName,
        shortName:
          (scriptName.trim() || `Script #${scriptCounter}`) +
          (placement === "main" ? " (Main)" : " (Sub)"),
        calcParams: parsed.params,
        figures: figures as any,
        calc: (liveDataList: KLineData[]) =>
          compiled(TA, liveDataList, parsed.params) as any,
        extendData: {
          isCustomScript: true,
          code,
          placement,
        },
      });

      // Remove the previous custom script indicator, from the chart it was
      // created on (after a chart swap that instance is gone and its ids are
      // meaningless on the new one).
      const prev = activeRef.current;
      if (prev && prev.id) {
        try {
          prev.chart.removeIndicator({
            id: prev.id,
            name: prev.name,
          } as any);
        } catch {
          // ignore
        }
      }

      // Add to chart. klinecharts v10 createIndicator returns the indicator id
      // (the old pane-id return was a beta artefact). Main placement stacks the
      // custom indicator over the candle series on the candle pane.
      let indicatorId: string | null = null;
      if (placement === "main") {
        indicatorId = chart.createIndicator(
          { name: indicatorName, paneId: "candle_pane" },
          true,
        );
      } else {
        indicatorId = chart.createIndicator({ name: indicatorName }, false);
      }

      const bound: { chart: Chart; name: string; id: string | null } = {
        chart,
        name: indicatorName,
        id: typeof indicatorId === "string" ? indicatorId : null,
      };
      activeRef.current = bound;
      setActive(bound);

      const title = scriptName.trim() || `Script #${scriptCounter}`;
      setStatus(
        `${title} applied to ${placement === "main" ? "Main Chart" : "Sub Pane"} — ${seriesKeys.length} series: ${seriesKeys.join(", ")}`,
      );
    } catch (e: any) {
      setStatus("");
      setError(e?.message ?? String(e));
    } finally {
      setIsRunning(false);
    }
  }, [state.chart, code, scriptName, params, placement, instanceSalt]);

  const removeScript = useCallback(() => {
    const prev = activeRef.current;
    if (prev && prev.id) {
      try {
        prev.chart.removeIndicator({
          id: prev.id,
          name: prev.name,
        } as any);
      } catch {
        // ignore
      }
      activeRef.current = null;
      setActive(null);
      setStatus("Indicator removed.");
    }
  }, []);

  const resetCode = useCallback(() => {
    setCode(DEFAULT_SCRIPT);
    setError("");
    setStatus("");
  }, []);

  const exportScript = useCallback(() => {
    const validation = validateScriptSource(code);
    if (!validation.valid) {
      setStatus("");
      setError(`Cannot export invalid script: ${validation.errors.join(" ")}`);
      return;
    }
    const blob = new Blob([code], {
      type: "text/javascript;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeScriptFileBaseName(scriptName)}.js`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Revoke after the click task has had a chance to start the download.
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setError("");
    setStatus("Script exported.");
  }, [code, scriptName]);

  const importScript = useCallback(
    (file: File) => {
      const fileError = validateScriptImportFile(file);
      if (fileError) {
        setStatus("");
        setError(fileError);
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result;
        if (typeof content !== "string") {
          setStatus("");
          setError(`Could not read ${file.name} as text.`);
          return;
        }
        const validation = validateScriptSource(content);
        if (!validation.valid) {
          setStatus("");
          setError(`Cannot import ${file.name}: ${validation.errors.join(" ")}`);
          return;
        }
        setCode(content);
        if (!scriptName) {
          setScriptName(file.name.replace(/\.(js|txt)$/i, ""));
        }
        setError("");
        setStatus(`Loaded ${file.name}`);
      };
      reader.onerror = () => {
        setStatus("");
        setError(`Could not read ${file.name}.`);
      };
      reader.readAsText(file);
    },
    [scriptName],
  );

  return {
    code,
    setCode,
    scriptName,
    setScriptName,
    params,
    setParams,
    placement,
    setPlacement,
    error,
    status,
    isRunning,
    hasActiveScript,
    runScript,
    removeScript,
    resetCode,
    exportScript,
    importScript,
    defaultScript: DEFAULT_SCRIPT,
    sourceValidation,
    invalidParams,
  };
}
