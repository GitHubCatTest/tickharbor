import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useKlinechartsUI } from "@/core/headless/provider/ChartTerminalContext";
import type { DrawingTemplate } from "@/core/headless/hooks/useDrawingTools";
import { useChartDrawingTools } from "@/features/chart/context/chart-drawing-tools-context";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { drawingStyleToTemplate, extractDrawingStyleFromOverlay } from "./drawing-style";
import { buildPresetExportFilename } from "./import-export";
import { downloadTextFile } from "./preset-file";
import {
  createDrawingPreset,
  deletePreset,
  exportPresetLibraryJson,
  importPresetLibraryJson,
  renamePreset,
  setActiveDrawingPreset,
  updateDrawingPreset,
  usePresetSnapshot,
} from "./store";
import {
  clearDrawingToolDefault,
  isDrawingToolName,
  setDrawingToolDefault,
  useDrawingToolDefaults,
} from "./drawing-tool-defaults";
import {
  MAX_PRESET_NAME_LENGTH,
  validateDrawingPresetStyle,
} from "./validation";
import type { DrawingPresetStyle } from "./types";
import {
  PresetColorInput,
  PresetFieldRow,
  PresetNameForm,
  PresetNumberInput,
  PresetSelect,
  PresetStatus,
} from "./preset-ui";

export interface DrawingPresetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Focused drawing that opened the dialog; null when opened from the drawing toolbar. */
  target: { id: string; name: string } | null;
}

type ChartTranslate = (key: string, params?: Record<string, string | number>) => string;

function resultError(t: ChartTranslate, result: { errors: string[] }): string {
  const first = result.errors[0] ?? "";
  if (first.startsWith("duplicate")) return t("presets.duplicateName");
  if (first.startsWith("preset-scope-limit")) return t("presets.scopeLimit");
  if (first.startsWith("preset-not-found")) return t("presets.notFound");
  if (first.startsWith("invalid-preset-name") || first.startsWith("preset-name-too-long")) {
    return t("presets.invalidName");
  }
  return t("presets.invalidPayload");
}

export function DrawingPresetDialog({ open, onOpenChange, target }: DrawingPresetDialogProps) {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const drawingTools = useChartDrawingTools();
  const library = usePresetSnapshot();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DrawingPresetStyle>({});
  const [nameMode, setNameMode] = useState<"save" | "rename" | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [confirmAction, setConfirmAction] = useState<"update" | "delete" | null>(null);
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const activePreset = library.drawing.find((preset) => preset.id === library.activeDrawingPresetId) ?? null;
  const selectedPreset = library.drawing.find((preset) => preset.id === selectedId) ?? null;
  const validated = validateDrawingPresetStyle(draft);
  const toolDefaults = useDrawingToolDefaults();
  // The per-tool memory only applies to registered drawing tools — foreign
  // overlays (alert lines, order lines) must never acquire one.
  const targetTool = target && isDrawingToolName(target.name) ? target.name : null;
  const targetToolDefault = targetTool ? toolDefaults[targetTool] ?? null : null;

  const overlayLabel = useMemo(() => {
    if (!target) return null;
    const overlay = drawingTools.overlays.find((entry) => entry.id === target.id);
    return overlay?.name ?? target.name;
  }, [drawingTools.overlays, target]);

  function cloneDraftStyle(style: DrawingPresetStyle): DrawingPresetStyle {
    return { ...style };
  }

  function captureTargetStyle(): DrawingPresetStyle {
    if (!target || !state.chart) return {};
    const overlay = state.chart.getOverlays({ id: target.id })[0];
    return overlay ? extractDrawingStyleFromOverlay(overlay) : {};
  }

  function clearModes() {
    setNameMode(null);
    setConfirmAction(null);
  }

  function loadPreset(id: string | null) {
    setSelectedId(id);
    const preset = library.drawing.find((entry) => entry.id === id);
    if (preset) setDraft(cloneDraftStyle(preset.style));
    else if (target) setDraft(captureTargetStyle());
    else setDraft({});
    clearModes();
    setStatus(null);
  }

  useEffect(() => {
    if (!open) return;
    const initialId = library.activeDrawingPresetId ?? library.drawing[0]?.id ?? null;
    if (initialId) {
      const preset = library.drawing.find((entry) => entry.id === initialId);
      setSelectedId(initialId);
      setDraft(preset ? cloneDraftStyle(preset.style) : {});
    } else {
      setSelectedId(null);
      setDraft(target ? captureTargetStyle() : {});
    }
    setNameInput("");
    setNameMode(null);
    setConfirmAction(null);
    setStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function updateStyle<Key extends keyof DrawingPresetStyle>(key: Key, value: DrawingPresetStyle[Key] | undefined) {
    setDraft((previous) => {
      const next = { ...previous };
      if (value === undefined || value === "") delete next[key];
      else next[key] = value as never;
      return next;
    });
    clearModes();
    setStatus(null);
  }

  function applyValidatedTemplate(): DrawingTemplate | null {
    if (!validated.ok) {
      setStatus({ tone: "error", text: t("presets.invalidPayload") });
      return null;
    }
    return drawingStyleToTemplate(validated.value);
  }

  function applyToFutureOnly() {
    const template = applyValidatedTemplate();
    if (!template) return;
    drawingTools.setDrawingTemplate(template);
    setStatus({ tone: "success", text: t("presets.applyNewSuccess") });
  }

  function applyToCurrent() {
    if (!target) return;
    const template = applyValidatedTemplate();
    if (!template) return;
    const applied = drawingTools.applyDrawingTemplate(target.id, template);
    if (applied > 0) {
      // TradingView-style memory: editing a drawing's style updates the
      // default for FUTURE drawings of the same tool. Persisted per-tool, so
      // the memory survives reloads; a failure here must not flip the already
      // successful apply into an error status.
      // `validated` is guaranteed ok here — applyValidatedTemplate returned
      // null early otherwise — so the exact patch applied to the drawing is
      // what the tool remembers.
      if (targetTool && validated.ok) setDrawingToolDefault(targetTool, validated.value);
      setStatus({ tone: "success", text: t("presets.applyCurrentSuccess") });
    } else {
      setStatus({ tone: "error", text: t("presets.applyFailed") });
    }
  }

  function saveAsToolDefault() {
    if (!targetTool) return;
    if (!validated.ok) {
      setStatus({ tone: "error", text: t("presets.invalidPayload") });
      return;
    }
    const result = setDrawingToolDefault(targetTool, validated.value);
    setStatus(
      result.ok
        ? { tone: "success", text: t("presets.toolDefaultSaved") }
        : { tone: "error", text: t("presets.invalidPayload") },
    );
  }

  function clearToolDefault() {
    if (!targetTool) return;
    if (clearDrawingToolDefault(targetTool)) {
      setStatus({ tone: "success", text: t("presets.toolDefaultCleared") });
    }
  }

  function saveAsNew() {
    if (!validated.ok) {
      setStatus({ tone: "error", text: t("presets.invalidPayload") });
      return;
    }
    const result = createDrawingPreset(nameInput, validated.value);
    if (!result.ok) {
      setStatus({ tone: "error", text: resultError(t, result) });
      return;
    }
    setSelectedId(result.value.id);
    setNameMode(null);
    setStatus({ tone: "success", text: t("presets.saved", { name: result.value.name }) });
  }

  function updateSelected() {
    if (!selectedPreset) return;
    if (confirmAction !== "update") {
      setConfirmAction("update");
      return;
    }
    if (!validated.ok) {
      setStatus({ tone: "error", text: t("presets.invalidPayload") });
      return;
    }
    const result = updateDrawingPreset(selectedPreset.id, validated.value);
    if (!result.ok) {
      setStatus({ tone: "error", text: resultError(t, result) });
      return;
    }
    setConfirmAction(null);
    setStatus({ tone: "success", text: t("presets.updated", { name: result.value.name }) });
  }

  function renameSelected() {
    if (!selectedPreset) return;
    const result = renamePreset("drawing", selectedPreset.id, nameInput);
    if (!result.ok) {
      setStatus({ tone: "error", text: resultError(t, result) });
      return;
    }
    setNameMode(null);
    setStatus({ tone: "success", text: t("presets.renamed", { name: result.value.name }) });
  }

  function deleteSelected() {
    if (!selectedPreset) return;
    if (confirmAction !== "delete") {
      setConfirmAction("delete");
      return;
    }
    const result = deletePreset("drawing", selectedPreset.id);
    if (!result.ok) {
      setStatus({ tone: "error", text: resultError(t, result) });
      return;
    }
    const remaining = library.drawing.filter((preset) => preset.id !== selectedPreset.id);
    setSelectedId(remaining[0]?.id ?? null);
    if (remaining[0]) setDraft(cloneDraftStyle(remaining[0].style));
    else setDraft(target ? captureTargetStyle() : {});
    setConfirmAction(null);
    setStatus({ tone: "success", text: t("presets.deleted", { name: result.value.name }) });
  }

  function activateSelected() {
    if (!selectedPreset) return;
    setActiveDrawingPreset(selectedPreset.id);
    drawingTools.setDrawingTemplate(drawingStyleToTemplate(selectedPreset.style));
    setStatus({ tone: "success", text: t("presets.activeSet", { name: selectedPreset.name }) });
  }

  function clearActive() {
    setActiveDrawingPreset(null);
    drawingTools.setDrawingTemplate(null);
    setStatus({ tone: "success", text: t("presets.activeCleared") });
  }

  function exportLibrary() {
    const json = exportPresetLibraryJson({ kind: "drawing" });
    downloadTextFile(buildPresetExportFilename("drawing"), json);
    setStatus({ tone: "success", text: t("presets.exported") });
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const result = importPresetLibraryJson(text);
      if (!result.ok) {
        setStatus({ tone: "error", text: resultError(t, result) });
      } else {
        const relevant = result.value.presets.filter((preset) => preset.kind === "drawing").length;
        setStatus(
          relevant > 0 || result.value.imported === 0
            ? { tone: "success", text: t("presets.imported", { count: relevant }) }
            : { tone: "error", text: t("presets.importWrongKind") },
        );
      }
    } catch {
      setStatus({ tone: "error", text: t("presets.importReadError") });
    }
  }

  const lineStyleOptions = [
    { value: "solid", label: t("presets.lineSolid") },
    { value: "dashed", label: t("presets.lineDashed") },
  ];
  const fillStyleOptions = [
    { value: "stroke", label: t("presets.fillStroke") },
    { value: "fill", label: t("presets.fillFill") },
    { value: "stroke_fill", label: t("presets.fillStrokeFill") },
  ];
  const modeOptions = [
    { value: "normal", label: t("presets.modeNormal") },
    { value: "weak_magnet", label: t("presets.modeWeak") },
    { value: "strong_magnet", label: t("presets.modeStrong") },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[86vh] max-w-xl flex-col gap-4 overflow-hidden p-4" aria-describedby="drawing-presets-description">
        <DialogHeader>
          <DialogTitle>{t("presets.drawingTitle")}</DialogTitle>
          <DialogDescription id="drawing-presets-description" className="text-xs">
            {target ? t("presets.drawingDescriptionTarget", { name: overlayLabel ?? target.name }) : t("presets.drawingDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <div className="grid gap-2">
            <label className="text-xs font-medium" htmlFor="drawing-preset-picker">
              {t("presets.selectLabel")}
            </label>
            <div className="flex gap-2">
              <Select value={selectedId ?? "none"} onValueChange={(value) => loadPreset(value === "none" ? null : value)}>
                <SelectTrigger id="drawing-preset-picker" size="sm" className="h-8 min-w-0 flex-1" aria-label={t("presets.selectLabel")}>
                  <SelectValue placeholder={t("presets.noPreset")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("presets.noPreset")}</SelectItem>
                  {library.drawing.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {preset.name}{preset.id === library.activeDrawingPresetId ? ` • ${t("presets.activeBadge")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" size="sm" variant="outline" onClick={activateSelected} disabled={!selectedPreset}>
                {t("presets.makeActive")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={clearActive} disabled={!activePreset}>
                {t("presets.clearActive")}
              </Button>
            </div>
            {activePreset ? (
              <p className="text-xs text-muted-foreground">{t("presets.activeHint", { name: activePreset.name })}</p>
            ) : null}
          </div>

          <section className="grid gap-3 rounded-lg border border-border/70 p-3" aria-label={t("presets.styleSection")}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("presets.styleSection")}</h3>
            <PresetFieldRow label={t("presets.lineColor")}>
              <PresetColorInput value={draft.lineColor ?? ""} onChange={(value) => updateStyle("lineColor", value)} ariaLabel={t("presets.lineColor")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.lineWidth")}>
              <PresetNumberInput value={draft.lineWidth} onChange={(value) => updateStyle("lineWidth", value)} ariaLabel={t("presets.lineWidth")} min={0.5} max={20} step={0.5} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.lineStyle")}>
              <PresetSelect value={draft.lineStyle} onChange={(value) => updateStyle("lineStyle", value as never)} options={lineStyleOptions} ariaLabel={t("presets.lineStyle")} inheritLabel={t("presets.inherit")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.fillColor")}>
              <PresetColorInput value={draft.fillColor ?? ""} onChange={(value) => updateStyle("fillColor", value)} ariaLabel={t("presets.fillColor")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.fillStyle")}>
              <PresetSelect value={draft.fillStyle} onChange={(value) => updateStyle("fillStyle", value as never)} options={fillStyleOptions} ariaLabel={t("presets.fillStyle")} inheritLabel={t("presets.inherit")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.backgroundColor")}>
              <PresetColorInput value={draft.backgroundColor ?? ""} onChange={(value) => updateStyle("backgroundColor", value)} ariaLabel={t("presets.backgroundColor")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.textColor")}>
              <PresetColorInput value={draft.textColor ?? ""} onChange={(value) => updateStyle("textColor", value)} ariaLabel={t("presets.textColor")} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.textSize")}>
              <PresetNumberInput value={draft.textSize} onChange={(value) => updateStyle("textSize", value)} ariaLabel={t("presets.textSize")} min={6} max={72} />
            </PresetFieldRow>
            <PresetFieldRow label={t("presets.overlayMode")}>
              <PresetSelect value={draft.overlayMode} onChange={(value) => updateStyle("overlayMode", value as never)} options={modeOptions} ariaLabel={t("presets.overlayMode")} inheritLabel={t("presets.inherit")} />
            </PresetFieldRow>
            {target ? (
              <Button type="button" size="sm" variant="secondary" className="justify-self-start" onClick={() => setDraft(captureTargetStyle())}>
                {t("presets.captureFromDrawing")}
              </Button>
            ) : null}
            {targetTool ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2">
                <Button type="button" size="sm" variant="outline" onClick={saveAsToolDefault} disabled={!validated.ok}>
                  {t("presets.saveAsToolDefault")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={clearToolDefault} disabled={!targetToolDefault}>
                  {t("presets.clearToolDefault")}
                </Button>
                {targetToolDefault ? (
                  <p className="w-full text-xs text-muted-foreground">{t("presets.toolDefaultHint")}</p>
                ) : null}
              </div>
            ) : null}
          </section>

          {nameMode ? (
            <PresetNameForm
              value={nameInput}
              onChange={setNameInput}
              onSubmit={nameMode === "save" ? saveAsNew : renameSelected}
              onCancel={() => setNameMode(null)}
              nameLabel={t("presets.nameLabel")}
              submitLabel={nameMode === "save" ? t("presets.save") : t("presets.rename")}
              cancelLabel={t("presets.cancel")}
              placeholder={t("presets.namePlaceholder", { max: MAX_PRESET_NAME_LENGTH })}
            />
          ) : null}

          <PresetStatus status={status} />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
          <Button type="button" size="sm" onClick={applyToFutureOnly} disabled={!validated.ok}>
            {t("presets.applyNew")}
          </Button>
          {target ? (
            <Button type="button" size="sm" variant="secondary" onClick={applyToCurrent} disabled={!validated.ok}>
              {t("presets.applyCurrent")}
            </Button>
          ) : null}
          <Button type="button" size="sm" variant="outline" onClick={() => { setNameMode("save"); setNameInput(""); }}>
            {t("presets.saveAs")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { setNameMode("rename"); setNameInput(selectedPreset?.name ?? ""); }} disabled={!selectedPreset}>
            {t("presets.rename")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={confirmAction === "update" ? "default" : "outline"}
            onClick={updateSelected}
            disabled={!selectedPreset || !validated.ok}
          >
            {confirmAction === "update" ? t("presets.confirmUpdate") : t("presets.update")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={confirmAction === "delete" ? "destructive" : "outline"}
            onClick={deleteSelected}
            disabled={!selectedPreset}
          >
            {confirmAction === "delete" ? t("presets.confirmDelete") : t("presets.delete")}
          </Button>
          <div className="ms-auto flex gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={exportLibrary} aria-label={t("presets.export")}>
              <Download className="size-3.5" /> {t("presets.export")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => fileInputRef.current?.click()} aria-label={t("presets.import")}>
              <Upload className="size-3.5" /> {t("presets.import")}
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label={t("presets.importFileLabel")}
            onChange={(event) => {
              void importFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
