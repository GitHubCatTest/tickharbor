import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  useScreenshot,
  useKlinechartsUITheme,
  useFullscreen,
  useDataExport,
  useReplay,
  useMeasure,
} from "@/core/headless";
import { AlertSound } from "./AlertSound";
import type { Command } from "./CommandPalette";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { shouldSuppressTerminalShortcut } from "@/core/headless/utils/keyboard";
import { useWorkspaceKeyboardTarget } from "@/features/workspace/workspace-keyboard-routing";
import { dispatchTerminalThemeKeyboardEvent } from "./terminal-theme-events";

const SymbolSearchDialog = lazy(() => import("./SymbolSearchDialog").then((m) => ({ default: m.SymbolSearchDialog })));
const IndicatorDialog = lazy(() => import("./IndicatorDialog").then((m) => ({ default: m.IndicatorDialog })));
const SettingsDialog = lazy(() => import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const TimezoneDialog = lazy(() => import("./TimezoneDialog").then((m) => ({ default: m.TimezoneDialog })));
const ScreenshotDialog = lazy(() => import("./ScreenshotDialog").then((m) => ({ default: m.ScreenshotDialog })));
const OrderLinesDialog = lazy(() => import("./OrderLinesDialog").then((m) => ({ default: m.OrderLinesDialog })));
const LayoutManagerDialog = lazy(() => import("./LayoutManagerDialog").then((m) => ({ default: m.LayoutManagerDialog })));
const CompareDialog = lazy(() => import("./CompareDialog").then((m) => ({ default: m.CompareDialog })));
const AlertsDialog = lazy(() => import("./AlertsDialog").then((m) => ({ default: m.AlertsDialog })));
const AnnotationsDialog = lazy(() => import("./AnnotationsDialog").then((m) => ({ default: m.AnnotationsDialog })));
const ScriptEditorDialog = lazy(() => import("./ScriptEditorDialog").then((m) => ({ default: m.ScriptEditorDialog })));
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));

export type ModalKey =
  | "symbol"
  | "indicators"
  | "settings"
  | "timezone"
  | "screenshot"
  | "orderLines"
  | "layouts"
  | "compare"
  | "alerts"
  | "annotations"
  | "script"
  | "command";

interface OpenOptions {
  /** Pre-fill a price into the opened dialog (e.g. from a right-click on the chart). */
  price?: number;
}

interface TerminalActions {
  open: (key: ModalKey, opts?: OpenOptions) => void;
  /** Capture the chart and open the screenshot preview dialog (with copy / download). */
  screenshot: () => void;
  tradeMode: boolean;
  toggleTrade: () => void;
  disableTradeMode: () => void;
  rrMode: boolean;
  toggleRR: () => void;
  disableRRMode: () => void;
  /** Close the first open chart modal/dialog. Returns true if something was closed. */
  closeAnyOpenModal: () => boolean;
}

const Ctx = createContext<TerminalActions | null>(null);

export function useTerminalActions(): TerminalActions {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTerminalActions must be used within TerminalActionsProvider");
  return ctx;
}

/** Esc closes command palette before other dialogs. */
const MODAL_CLOSE_ORDER: ModalKey[] = [
  "command",
  "symbol",
  "indicators",
  "settings",
  "timezone",
  "screenshot",
  "orderLines",
  "layouts",
  "compare",
  "alerts",
  "annotations",
  "script",
];

const EMPTY: Record<ModalKey, boolean> = {
  symbol: false,
  indicators: false,
  settings: false,
  timezone: false,
  screenshot: false,
  orderLines: false,
  layouts: false,
  compare: false,
  alerts: false,
  annotations: false,
  script: false,
  command: false,
};


function LazyMounted({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [hasOpened, setHasOpened] = useState(open);
  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);
  return hasOpened ? children : null;
}

export function TerminalActionsProvider({
  children,
  workspaceCellId,
}: {
  children: React.ReactNode;
  /** Workspace cell whose terminal this provider serves. Omit standalone. */
  workspaceCellId?: string;
}) {
  const { t } = useChartT();
  const { isWorkspaceCell, isKeyboardTarget } = useWorkspaceKeyboardTarget(workspaceCellId);
  const [state, setState] = useState<Record<ModalKey, boolean>>(EMPTY);
  const { capture } = useScreenshot();
  const { theme, toggleTheme } = useKlinechartsUITheme();
  const { toggle: toggleFullscreen } = useFullscreen();
  const { exportAll, exportVisible } = useDataExport();
  const { isReplaying, startReplay, stopReplay } = useReplay();
  const { startMeasure } = useMeasure();
  const toggleReplay = useCallback(() => {
    if (isReplaying) {
      stopReplay();
    } else {
      startReplay();
    }
  }, [isReplaying, startReplay, stopReplay]);

  // Workspace command-palette theme selection must use the same explicit
  // terminal-wide broadcast as the `T` keyboard binding. Standalone providers
  // keep the ordinary local toggle so embedders can use this provider without
  // mounting KeyboardShortcuts.
  const runThemeCommand = useCallback(() => {
    if (!workspaceCellId) {
      toggleTheme();
      return;
    }
    dispatchTerminalThemeKeyboardEvent(theme === "dark" ? "light" : "dark");
  }, [workspaceCellId, theme, toggleTheme]);

  const [pendingPrice, setPendingPrice] = useState<number | null>(null);

  const set = useCallback(
    (key: ModalKey, value: boolean) => setState((s) => ({ ...s, [key]: value })),
    [],
  );
  const open = useCallback(
    (key: ModalKey, opts?: OpenOptions) => {
      setPendingPrice(opts?.price ?? null);
      set(key, true);
    },
    [set],
  );

  const screenshot = useCallback(() => {
    capture();
    set("screenshot", true);
  }, [capture, set]);

  const [tradeMode, setTradeMode] = usePersistentState("trade.mode", false);
  const toggleTrade = useCallback(() => {
    setTradeMode((v) => !v);
  }, [setTradeMode]);

  const [rrMode, setRRMode] = usePersistentState("rr.mode", false);
  const toggleRR = useCallback(() => setRRMode((v) => !v), [setRRMode]);
  const disableTradeMode = useCallback(() => setTradeMode(false), [setTradeMode]);
  const disableRRMode = useCallback(() => setRRMode(false), [setRRMode]);

  const closeAnyOpenModal = useCallback(() => {
    for (const key of MODAL_CLOSE_ORDER) {
      if (state[key]) {
        set(key, false);
        return true;
      }
    }
    return false;
  }, [state, set]);

  const actions = useMemo<TerminalActions>(
    () => ({
      open,
      screenshot,
      tradeMode,
      toggleTrade,
      disableTradeMode,
      rrMode,
      toggleRR,
      disableRRMode,
      closeAnyOpenModal,
    }),
    [
      open,
      screenshot,
      tradeMode,
      toggleTrade,
      disableTradeMode,
      rrMode,
      toggleRR,
      disableRRMode,
      closeAnyOpenModal,
    ],
  );

  const commands = useMemo<Command[]>(
    () => [
      { id: "symbol", label: t("cmd.symbolSearch"), run: () => open("symbol") },
      { id: "indicators", label: t("toolbar.indicators"), run: () => open("indicators") },
      { id: "settings", label: t("cmd.settingsFull"), run: () => open("settings") },
      { id: "timezone", label: t("tools.timezone"), run: () => open("timezone") },
      { id: "orderLines", label: t("tools.orderLines"), run: () => open("orderLines") },
      { id: "layouts", label: t("tools.layouts"), run: () => open("layouts") },
      { id: "compare", label: t("tools.compare"), run: () => open("compare") },
      { id: "alerts", label: t("al.title"), run: () => open("alerts") },
      { id: "annotations", label: t("tools.annotations"), run: () => open("annotations") },
      { id: "script", label: t("tools.script"), run: () => open("script") },
      { id: "measure", label: t("tools.measure"), run: startMeasure },
      { id: "replay", label: t("tools.replay"), run: toggleReplay },
      { id: "screenshot", label: t("cmd.screenshot"), run: screenshot },
      { id: "export-csv", label: t("cmd.exportCsvFull"), hint: "CSV", run: () => exportAll("csv") },
      { id: "export-tsv", label: t("cmd.exportTsvFull"), hint: "TSV", run: () => exportAll("tsv") },
      { id: "export-json", label: t("cmd.exportJsonFull"), hint: "JSON", run: () => exportAll("json") },
      { id: "export-visible-csv", label: t("cmd.exportCsvVisible"), hint: "CSV", run: () => exportVisible("csv") },
      { id: "export-visible-tsv", label: t("cmd.exportTsvVisible"), hint: "TSV", run: () => exportVisible("tsv") },
      { id: "export-visible-json", label: t("cmd.exportJsonVisible"), hint: "JSON", run: () => exportVisible("json") },
      { id: "theme", label: t("cmd.theme"), run: runThemeCommand },
      { id: "fullscreen", label: t("toolbar.fullscreen"), run: toggleFullscreen },
    ],
    [t, open, screenshot, startMeasure, toggleReplay, exportAll, exportVisible, runThemeCommand, toggleFullscreen],
  );

  // Ctrl/Cmd+K opens the command palette. In a workspace every cell owns one
  // actions provider, so only the focused/active cell may answer; typing,
  // menu, and dialog suppression matches the plain-key terminal shortcuts.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!isKeyboardTarget) return;
      // The overlay guard is part of workspace conflict resolution. Standalone
      // Ctrl/Cmd+K keeps its long-standing global-command behavior exactly.
      if (isWorkspaceCell && shouldSuppressTerminalShortcut(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        set("command", true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [set, isKeyboardTarget, isWorkspaceCell]);

  return (
    <Ctx.Provider value={actions}>
      {children}

      <Suspense fallback={null}>
        <LazyMounted open={state.symbol}><SymbolSearchDialog open={state.symbol} onOpenChange={(o) => set("symbol", o)} /></LazyMounted>
        <LazyMounted open={state.indicators}><IndicatorDialog open={state.indicators} onOpenChange={(o) => set("indicators", o)} /></LazyMounted>
        <LazyMounted open={state.settings}><SettingsDialog open={state.settings} onOpenChange={(o) => set("settings", o)} /></LazyMounted>
        <LazyMounted open={state.timezone}><TimezoneDialog open={state.timezone} onOpenChange={(o) => set("timezone", o)} /></LazyMounted>
        <LazyMounted open={state.screenshot}><ScreenshotDialog open={state.screenshot} onOpenChange={(o) => set("screenshot", o)} /></LazyMounted>
        <LazyMounted open={state.orderLines}>
          <OrderLinesDialog
            open={state.orderLines}
            onOpenChange={(o) => set("orderLines", o)}
            initialPrice={pendingPrice}
          />
        </LazyMounted>
        <LazyMounted open={state.layouts}><LayoutManagerDialog open={state.layouts} onOpenChange={(o) => set("layouts", o)} /></LazyMounted>
        <LazyMounted open={state.compare}><CompareDialog open={state.compare} onOpenChange={(o) => set("compare", o)} /></LazyMounted>
        <LazyMounted open={state.alerts}>
          <AlertsDialog
            open={state.alerts}
            onOpenChange={(o) => set("alerts", o)}
            initialPrice={pendingPrice}
          />
        </LazyMounted>
        <LazyMounted open={state.annotations}><AnnotationsDialog open={state.annotations} onOpenChange={(o) => set("annotations", o)} /></LazyMounted>
        <LazyMounted open={state.script}><ScriptEditorDialog open={state.script} onOpenChange={(o) => set("script", o)} /></LazyMounted>
        <LazyMounted open={state.command}>
          <CommandPalette
            open={state.command}
            onOpenChange={(o) => set("command", o)}
            commands={commands}
          />
        </LazyMounted>
      </Suspense>
      <AlertSound />
    </Ctx.Provider>
  );
}
