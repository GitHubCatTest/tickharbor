import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useKlinechartsUI } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { cn } from "@/lib/utils";
import { buildIndicatorPresetExportFilename } from "./import-export";
import { downloadTextFile } from "./preset-file";
import {
  buildIndicatorStyleSlots,
  readIndicatorArrayEntry,
  writeIndicatorSeriesStyle,
  type IndicatorStyleObject,
  type IndicatorStyleSlot,
} from "./indicator-style";
import {
  createIndicatorPreset,
  deletePreset,
  exportPresetLibraryJson,
  importPresetLibraryJson,
  renamePreset,
  updateIndicatorPreset,
  usePresetSnapshot,
} from "./store";
import { validateIndicatorCalcParams, validateIndicatorStyleObject } from "./validation";
import { getIndicatorParamSchema } from "./indicator-schema";
import { PresetNameForm, PresetStatus } from "./preset-ui";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function errorText(t: Translate, errors: string[]): string {
  const first = errors[0] ?? "";
  if (first.startsWith("duplicate")) return t("presets.duplicateName");
  if (first.startsWith("preset-scope-limit")) return t("presets.scopeLimit");
  if (first.startsWith("invalid-params")) return t("presets.invalidParams");
  if (first.startsWith("unknown-indicator-schema")) return t("presets.unsupportedIndicator");
  if (first.startsWith("invalid-preset-name")) return t("presets.invalidName");
  return t("presets.invalidPayload");
}

function cloneStyles(input: unknown): IndicatorStyleObject {
  return input && typeof input === "object" && !Array.isArray(input)
    ? JSON.parse(JSON.stringify(input)) as IndicatorStyleObject
    : {};
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function StyleEditor({
  slot,
  effective,
  onEdit,
}: {
  slot: IndicatorStyleSlot;
  effective: Record<string, unknown>;
  onEdit: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useChartT();
  const colorKeys = slot.type === "line" ? ["color"] : slot.type === "text" ? ["color"] : ["color", "borderColor"];
  return (
    <div className="grid gap-2 rounded-md border border-border/60 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium">{slot.label}</span>
        <span className="text-[10px] uppercase text-muted-foreground">{slot.type}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {colorKeys.map((key) => (
          <label key={key} className="grid gap-1 text-[11px] text-muted-foreground">
            {key === "borderColor" ? t("presets.borderColor") : t("presets.color")}
            <input
              type="text"
              value={readString(effective[key])}
              aria-label={`${slot.label} ${key}`}
              onChange={(event) => onEdit({ [key]: event.target.value })}
              className="h-7 min-w-0 rounded-md border border-input bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            />
          </label>
        ))}
        {slot.type === "line" && (
          <>
            <label className="grid gap-1 text-[11px] text-muted-foreground">
              {t("presets.width")}
              <input
                type="number"
                min={0.5}
                max={20}
                step={0.5}
                value={readNumber(effective.size) ?? ""}
                aria-label={`${slot.label} width`}
                onChange={(event) => onEdit({ size: Number(event.target.value) })}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              />
            </label>
            <label className="grid gap-1 text-[11px] text-muted-foreground">
              {t("presets.lineStyle")}
              <select
                value={readString(effective.style) || "solid"}
                aria-label={`${slot.label} line style`}
                onChange={(event) => onEdit({ style: event.target.value })}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <option value="solid">{t("presets.lineSolid")}</option>
                <option value="dashed">{t("presets.lineDashed")}</option>
              </select>
            </label>
          </>
        )}
        {slot.type === "text" && (
          <label className="grid gap-1 text-[11px] text-muted-foreground">
            {t("presets.textSize")}
            <input
              type="number"
              min={6}
              max={72}
              value={readNumber(effective.size) ?? ""}
              aria-label={`${slot.label} text size`}
              onChange={(event) => onEdit({ size: Number(event.target.value) })}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            />
          </label>
        )}
      </div>
    </div>
  );
}

export function IndicatorPresetControls({
  name,
  paneId,
  values,
  onValuesChange,
  styles,
  onStylesChange,
  className,
}: {
  name: string;
  paneId: string;
  values: number[];
  onValuesChange: (values: number[]) => void;
  styles: IndicatorStyleObject;
  onStylesChange: (styles: IndicatorStyleObject) => void;
  className?: string;
}) {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const library = usePresetSnapshot();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scoped = library.indicator.filter((preset) => preset.indicator === name);
  const [selectedId, setSelectedId] = useState<string>("none");
  const [nameMode, setNameMode] = useState<"save" | "rename" | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [confirmAction, setConfirmAction] = useState<"update" | "delete" | null>(null);
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const selected = scoped.find((preset) => preset.id === selectedId) ?? null;
  const canonicalId = paneId === "candle_pane" ? `main_${name}` : `sub_${name}`;
  const live = state.chart?.getIndicators({ id: canonicalId })?.[0];
  const slots = useMemo(() => buildIndicatorStyleSlots(live?.figures ?? []), [live?.figures]);
  const defaults = state.chart?.getStyles().indicator;

  useEffect(() => {
    setSelectedId("none");
    setNameMode(null);
    setConfirmAction(null);
    setStatus(null);
  }, [name, paneId]);

  function loadPreset(id: string) {
    setSelectedId(id);
    const preset = scoped.find((entry) => entry.id === id);
    if (!preset) return;
    onValuesChange([...preset.calcParams]);
    onStylesChange(cloneStyles(preset.styles));
    setStatus({ tone: "success", text: t("presets.loaded", { name: preset.name }) });
  }

  function editSlot(slot: IndicatorStyleSlot, patch: Record<string, unknown>) {
    onStylesChange(writeIndicatorSeriesStyle(styles, defaults, slots, slot.key, patch));
    setStatus(null);
  }

  function validPayload() {
    const schema = getIndicatorParamSchema(name);
    const paramsResult = validateIndicatorCalcParams(values, schema);
    const stylesResult = validateIndicatorStyleObject(styles);
    if (!paramsResult.ok) return { ok: false as const, error: errorText(t, paramsResult.errors) };
    if (!stylesResult.ok) return { ok: false as const, error: errorText(t, stylesResult.errors) };
    return { ok: true as const, calcParams: paramsResult.value, styles: stylesResult.value };
  }

  function saveAsNew() {
    const payload = validPayload();
    if (!payload.ok) {
      setStatus({ tone: "error", text: payload.error });
      return;
    }
    const result = createIndicatorPreset(nameInput, name, payload.calcParams, payload.styles);
    if (!result.ok) setStatus({ tone: "error", text: errorText(t, result.errors) });
    else {
      setSelectedId(result.value.id);
      setNameMode(null);
      setStatus({ tone: "success", text: t("presets.saved", { name: result.value.name }) });
    }
  }

  function updateSelected() {
    if (!selected) return;
    if (confirmAction !== "update") {
      setConfirmAction("update");
      return;
    }
    const payload = validPayload();
    if (!payload.ok) {
      setStatus({ tone: "error", text: payload.error });
      return;
    }
    const result = updateIndicatorPreset(selected.id, payload.calcParams, payload.styles);
    if (!result.ok) setStatus({ tone: "error", text: errorText(t, result.errors) });
    else {
      setConfirmAction(null);
      setStatus({ tone: "success", text: t("presets.updated", { name: result.value.name }) });
    }
  }

  function renameSelected() {
    if (!selected) return;
    const result = renamePreset("indicator", selected.id, nameInput);
    if (!result.ok) setStatus({ tone: "error", text: errorText(t, result.errors) });
    else {
      setNameMode(null);
      setStatus({ tone: "success", text: t("presets.renamed", { name: result.value.name }) });
    }
  }

  function deleteSelected() {
    if (!selected) return;
    if (confirmAction !== "delete") {
      setConfirmAction("delete");
      return;
    }
    const result = deletePreset("indicator", selected.id);
    if (!result.ok) setStatus({ tone: "error", text: errorText(t, result.errors) });
    else {
      setSelectedId("none");
      setConfirmAction(null);
      setStatus({ tone: "success", text: t("presets.deleted", { name: result.value.name }) });
    }
  }

  function exportScoped() {
    downloadTextFile(
      buildIndicatorPresetExportFilename(name),
      exportPresetLibraryJson({ kind: "indicator", indicator: name }),
    );
    setStatus({ tone: "success", text: t("presets.exported") });
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    try {
      const result = importPresetLibraryJson(await file.text());
      if (!result.ok) {
        setStatus({ tone: "error", text: errorText(t, result.errors) });
        return;
      }
      const relevant = result.value.presets.filter((preset) => preset.kind === "indicator" && preset.indicator === name).length;
      setStatus(
        relevant > 0 || result.value.imported === 0
          ? { tone: "success", text: t("presets.imported", { count: relevant }) }
          : { tone: "error", text: t("presets.importNoMatching") },
      );
    } catch {
      setStatus({ tone: "error", text: t("presets.importReadError") });
    }
  }

  return (
    <section className={cn("space-y-3 rounded-lg border border-border/70 p-3", className)} aria-label={t("presets.indicatorTitle")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("presets.indicatorTitle")}
        </h3>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="icon-xs" aria-label={t("presets.export")} onClick={exportScoped}>
            <Download className="size-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={t("presets.import")} onClick={() => fileInputRef.current?.click()}>
            <Upload className="size-3.5" />
          </Button>
        </div>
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

      <div className="flex gap-2">
        <Select value={selectedId} onValueChange={(value) => value !== "none" && loadPreset(value)}>
          <SelectTrigger size="sm" className="h-8 min-w-0 flex-1" aria-label={t("presets.selectLabel")}>
            <SelectValue placeholder={t("presets.noPreset")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t("presets.noPreset")}</SelectItem>
            {scoped.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>{preset.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" size="sm" variant="outline" onClick={() => { setNameMode("save"); setNameInput(""); }}>
          {t("presets.saveAs")}
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="xs" variant="outline" disabled={!selected} onClick={() => { setNameMode("rename"); setNameInput(selected?.name ?? ""); }}>
          {t("presets.rename")}
        </Button>
        <Button type="button" size="xs" variant={confirmAction === "update" ? "default" : "outline"} disabled={!selected} onClick={updateSelected}>
          {confirmAction === "update" ? t("presets.confirmUpdate") : t("presets.update")}
        </Button>
        <Button type="button" size="xs" variant={confirmAction === "delete" ? "destructive" : "outline"} disabled={!selected} onClick={deleteSelected}>
          {confirmAction === "delete" ? t("presets.confirmDelete") : t("presets.delete")}
        </Button>
      </div>

      {nameMode ? (
        <PresetNameForm
          value={nameInput}
          onChange={setNameInput}
          onSubmit={nameMode === "save" ? saveAsNew : renameSelected}
          onCancel={() => setNameMode(null)}
          nameLabel={t("presets.nameLabel")}
          submitLabel={nameMode === "save" ? t("presets.save") : t("presets.rename")}
          cancelLabel={t("presets.cancel")}
          placeholder={t("presets.namePlaceholder", { max: 80 })}
        />
      ) : null}

      {slots.length > 0 ? (
        <div className="grid max-h-56 gap-2 overflow-y-auto pr-1">
          {slots.map((slot) => (
            <StyleEditor
              key={slot.key}
              slot={slot}
              effective={readIndicatorArrayEntry(defaults, styles, slot.arrayKey, slot.index)}
              onEdit={(patch) => editSlot(slot, patch)}
            />
          ))}
        </div>
      ) : null}

      <PresetStatus status={status} />
    </section>
  );
}
