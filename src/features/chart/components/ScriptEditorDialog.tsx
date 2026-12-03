import { useEffect, useRef } from "react";
import { useScriptEditor } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  Play,
  Trash2,
  RotateCcw,
  Download,
  Upload,
  TriangleAlert,
  Save,
  FilePlus2,
  Copy,
  Pencil,
  Library,
  FileDown,
  FileUp,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { loadScriptEditorDraft, saveScriptEditorDraft } from "@/features/scripts/script-persistence";
import { useScriptLibrary } from "@/features/scripts/use-script-library";
import { SCRIPT_TEMPLATES } from "@/features/scripts/script-templates";

interface ScriptEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ScriptEditorDialog({ open, onOpenChange }: ScriptEditorDialogProps) {
  const { t } = useChartT();
  const initialDraftRef = useRef(loadScriptEditorDraft() ?? undefined);
  const s = useScriptEditor(initialDraftRef.current);
  const lib = useScriptLibrary(s);
  const fileRef = useRef<HTMLInputElement>(null);
  const libraryFileRef = useRef<HTMLInputElement>(null);
  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  // One-time hydration: when no legacy draft exists (fresh profile, or a
  // backup restore that cleared it) but the library has an active script,
  // adopt that script's saved content instead of leaving the default template
  // in the editor posing as unsaved changes to it.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (!initialDraftRef.current) lib.adoptActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The legacy single-draft key is still mirrored on every edit: backups
  // capture exactly this key, so the current working copy keeps round-tripping
  // through backup/restore even though the library itself is local-only.
  useEffect(() => {
    saveScriptEditorDraft({
      code: s.code,
      scriptName: s.scriptName,
      params: s.params,
      placement: s.placement,
    });
  }, [s.code, s.scriptName, s.params, s.placement]);

  const runDisabled =
    s.isRunning || !s.sourceValidation.valid || s.invalidParams.length > 0;

  // Library operations report machine tokens (e.g. "name:empty") so tests can
  // match them exactly; translate the common ones for display here.
  const libraryErrorText = (raw: string) =>
    raw
      .replace(/name:empty/g, tt("se.errNameEmpty", "Script name cannot be empty"))
      .replace(/name:too-long/g, tt("se.errNameTooLong", "Script name is too long"))
      .replace(/name:control-chars/g, tt("se.errNameControlChars", "Script name contains invalid characters"))
      .replace(/library:full/g, tt("se.errLibraryFull", "Script library is full"))
      .replace(/script:not-found/g, tt("se.errScriptNotFound", "Script not found"))
      .replace(/params:too-long/g, tt("se.errParamsTooLong", "Too many parameter characters"))
      .replace(/code:too-long/g, tt("se.errCodeTooLong", "Script source is too large"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("se.title")}</DialogTitle>
          <DialogDescription>{t("se.desc")}</DialogDescription>
        </DialogHeader>

        {/* Script library row: selection + CRUD + library import/export */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Library className="size-4 text-muted-foreground" aria-hidden />
          <select
            value={lib.activeScript?.id ?? ""}
            aria-label={tt("se.library", "Script library")}
            disabled={lib.scripts.length === 0}
            onChange={(e) => {
              if (e.target.value) lib.select(e.target.value);
            }}
            className="h-8 max-w-48 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {lib.scripts.length === 0 ? (
              <option value="" className="bg-popover">
                {tt("se.noScripts", "No saved scripts")}
              </option>
            ) : (
              <>
                {!lib.activeScript && (
                  <option value="" disabled className="bg-popover">
                    {tt("se.selectScript", "Select a script")}
                  </option>
                )}
                {lib.scripts.map((script) => (
                  <option key={script.id} value={script.id} className="bg-popover">
                    {script.name}
                    {script.id === lib.activeScript?.id && lib.isDirty ? " •" : ""}
                  </option>
                ))}
              </>
            )}
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={lib.save}
            className="gap-1.5"
            aria-label={tt("se.save", "Save script")}
          >
            <Save className="size-4" />
            {tt("se.save", "Save")}
            {lib.isDirty && (
              <span
                className="ml-0.5 inline-block size-1.5 rounded-full bg-amber-500"
                title={tt("se.dirty", "Unsaved changes")}
                aria-label={tt("se.dirty", "Unsaved changes")}
              />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => lib.create()}
            aria-label={tt("se.new", "New script")}
            title={tt("se.new", "New script")}
          >
            <FilePlus2 className="size-4" />
          </Button>
          <select
            value=""
            aria-label={tt("se.templatesPh", "New from template")}
            onChange={(e) => {
              const template = SCRIPT_TEMPLATES.find((item) => item.key === e.target.value);
              if (template) lib.create(template);
              e.target.value = "";
            }}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <option value="" className="bg-popover">
              {tt("se.templatesPh", "New from template…")}
            </option>
            {SCRIPT_TEMPLATES.map((template) => (
              <option key={template.key} value={template.key} className="bg-popover">
                {tt(`se.templates.${template.key}`, template.name)}
              </option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => lib.renameActive()}
            disabled={!lib.activeScript}
            aria-label={tt("se.rename", "Rename active script to the name input")}
            title={tt("se.rename", "Rename")}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => lib.duplicate()}
            disabled={!lib.activeScript}
            aria-label={tt("se.duplicate", "Duplicate")}
            title={tt("se.duplicate", "Duplicate")}
          >
            <Copy className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              if (!lib.activeScript) return;
              if (
                window.confirm(
                  t("se.confirmDelete", {
                    name: lib.activeScript.name,
                    defaultValue: 'Delete "{{name}}"? This cannot be undone.',
                  }),
                )
              ) {
                lib.remove();
              }
            }}
            disabled={!lib.activeScript}
            aria-label={tt("se.delete", "Delete")}
            title={tt("se.delete", "Delete")}
          >
            <Trash2 className="size-4" />
          </Button>
          <span className="mx-1 h-4 w-px bg-border" aria-hidden />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={lib.exportLibrary}
            aria-label={tt("se.exportLibrary", "Export library")}
            title={tt("se.exportLibrary", "Export library")}
          >
            <FileDown className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => libraryFileRef.current?.click()}
            aria-label={tt("se.importLibrary", "Import library")}
            title={tt("se.importLibrary", "Import library")}
          >
            <FileUp className="size-4" />
          </Button>
          <input
            ref={libraryFileRef}
            type="file"
            accept=".json"
            aria-label={tt("se.importLibraryFile", "Import script library file")}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) lib.importLibrary(f);
              e.target.value = "";
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={s.scriptName}
            onChange={(e) => s.setScriptName(e.target.value)}
            placeholder={t("se.namePh")}
            aria-label={t("se.namePh")}
            className="h-8 w-40"
          />
          <Input
            value={s.params}
            onChange={(e) => s.setParams(e.target.value)}
            placeholder={t("se.paramsPh")}
            aria-label={t("se.paramsPh")}
            className="h-8 w-44"
          />
          <select
            value={s.placement}
            aria-label={tt("se.placement", "Indicator placement")}
            onChange={(e) => s.setPlacement(e.target.value as "main" | "sub")}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <option value="main" className="bg-popover">{t("se.onChart")}</option>
            <option value="sub" className="bg-popover">{t("se.inPane")}</option>
          </select>
          {lib.isDirty && (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              {tt("se.dirty", "Unsaved changes")}
            </span>
          )}
        </div>

        <textarea
          value={s.code}
          onChange={(e) => s.setCode(e.target.value)}
          spellCheck={false}
          aria-label={tt("se.source", "Script source code")}
          aria-invalid={!s.sourceValidation.valid}
          className="h-72 w-full resize-none rounded-md border border-border bg-muted/30 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        />

        <div
          role="note"
          className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {tt(
              "se.securityWarning",
              "Scripts execute as JavaScript in this page and are not fully sandboxed. Browser, network, and storage access is restricted only on a best-effort basis; run only code you trust; a long-running script can still freeze this tab.",
            )}
          </span>
        </div>

        {/* Live validation: problems are visible before pressing Run. */}
        {!s.sourceValidation.valid && (
          <div role="alert" className="space-y-0.5 text-xs text-destructive">
            {s.sourceValidation.errors.slice(0, 3).map((message, index) => (
              <div key={index}>{message}</div>
            ))}
          </div>
        )}
        {s.invalidParams.length > 0 && (
          <div role="alert" className="text-xs text-destructive">
            {tt("se.invalidParams", "Invalid numeric parameter(s)")}: {s.invalidParams.join(", ")}
          </div>
        )}

        {(s.error || s.status) && (
          <div
            role={s.error ? "alert" : "status"}
            className={
              s.error ? "text-xs text-destructive" : "text-xs text-muted-foreground"
            }
          >
            {s.error || s.status}
          </div>
        )}
        {(lib.libraryError || lib.libraryStatus) && (
          <div
            role={lib.libraryError ? "alert" : "status"}
            className={
              lib.libraryError ? "text-xs text-destructive" : "text-xs text-muted-foreground"
            }
          >
            {lib.libraryError ? libraryErrorText(lib.libraryError) : lib.libraryStatus}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <Button size="sm" onClick={s.runScript} disabled={runDisabled} className="gap-1.5">
              <Play className="size-4" /> {t("se.run")}
            </Button>
            {s.hasActiveScript && (
              <Button variant="outline" size="sm" onClick={s.removeScript} className="gap-1.5">
                <Trash2 className="size-4" /> {t("se.remove")}
              </Button>
            )}
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon-sm" onClick={s.resetCode} aria-label={t("se.reset")}>
              <RotateCcw className="size-4" />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={s.exportScript} aria-label={t("se.export")}>
              <Download className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => fileRef.current?.click()}
              aria-label={t("se.import")}
            >
              <Upload className="size-4" />
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".js,.txt"
              aria-label={tt("se.importFile", "Import script file")}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) s.importScript(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
