import { useMemo, useRef, useState } from "react";
import { Download, RefreshCw, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  BACKUP_SECTION_KEYS,
  MAX_BACKUP_FILE_BYTES,
  applyTerminalBackupSections,
  backupExportFilename,
  collectTerminalBackup,
  parseTerminalBackup,
  serializeTerminalBackup,
  type BackupSectionKey,
  type BackupSectionSelection,
  type TerminalBackup,
} from "./backup";

function downloadJson(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function sectionCount(backup: TerminalBackup, section: BackupSectionKey): number | null {
  if (section === "watchlists") return backup.sections.watchlists.lists.length;
  if (section === "alerts") return backup.sections.alerts.length;
  if (section === "notifications") return backup.sections.notifications.length;
  if (section === "drawings") return backup.sections.drawings.entries?.length ?? 0;
  if (section === "layouts") return backup.sections.layouts.entries.length;
  if (section === "presets") {
    return backup.sections.presets.drawing.length + backup.sections.presets.indicator.length;
  }
  if (section === "scripts") return backup.sections.scripts.draft ? 1 : 0;
  return null;
}

export function BackupDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useChartT();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasteText, setPasteText] = useState("");
  const [candidate, setCandidate] = useState<TerminalBackup | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [selection, setSelection] = useState<BackupSectionSelection>({});
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [imported, setImported] = useState(false);
  const [reading, setReading] = useState(false);

  const tt = (key: string, fallback: string, params?: Record<string, string | number>) =>
    t(key, { defaultValue: fallback, ...params });

  const selectedCount = useMemo(
    () => BACKUP_SECTION_KEYS.filter((key) => selection[key] !== false).length,
    [selection],
  );

  const clearMessages = () => {
    setError("");
    setStatus("");
    setImported(false);
  };

  const exportBackup = () => {
    clearMessages();
    try {
      const backup = collectTerminalBackup();
      downloadJson(backupExportFilename(), serializeTerminalBackup(backup));
      setStatus(tt("backup.exported", "Backup exported."));
    } catch {
      setError(tt("backup.exportFailed", "The backup could not be exported."));
    }
  };

  const parseCandidate = (text: string) => {
    clearMessages();
    const result = parseTerminalBackup(text);
    if (!result.ok) {
      setCandidate(null);
      setParseWarnings([]);
      setError(result.errors.slice(0, 8).join(" · "));
      return;
    }
    setCandidate(result.backup);
    setParseWarnings(result.warnings);
    setSelection({});
    setStatus(tt("backup.fileValid", "Backup validated. Choose sections to restore."));
  };

  const importFile = async (file: File) => {
    clearMessages();
    if (file.size === 0 || file.size > MAX_BACKUP_FILE_BYTES) {
      setError(tt("backup.invalidFileSize", "Choose a non-empty backup file within the size limit."));
      return;
    }
    setReading(true);
    try {
      parseCandidate(await file.text());
    } catch {
      setError(tt("backup.readFileError", "The selected backup file could not be read."));
    } finally {
      setReading(false);
    }
  };

  const restoreSelected = () => {
    if (!candidate) return;
    clearMessages();
    if (!window.confirm(tt("backup.confirmRestore", "Restore the selected sections? Existing local data in those sections will be replaced."))) {
      return;
    }
    const result = applyTerminalBackupSections(candidate, selection);
    if (!result.ok) {
      setError(result.errors.join(" · ") || tt("backup.importFailed", "The backup could not be imported."));
      return;
    }
    setCandidate(null);
    setPasteText("");
    setImported(true);
    setStatus(
      tt("backup.importedSections", "Restored {{count}} section(s). Reload the terminal to activate every restored slice.", {
        count: result.applied.length,
      }),
    );
  };

  const sectionLabel = (section: BackupSectionKey) =>
    tt(`backup.sections.${section}`, section);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tt("backup.title", "Backup & restore")}</DialogTitle>
          <DialogDescription>
            {tt(
              "backup.description",
              "Export or restore browser-local watchlists, alerts, layouts, presets, settings, workspace state, and scripts. Imports are fully validated before anything is written.",
            )}
          </DialogDescription>
        </DialogHeader>

        {(error || status) && (
          <div
            role={error ? "alert" : "status"}
            className={
              error
                ? "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                : "rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            }
          >
            {error || status}
          </div>
        )}

        <Tabs defaultValue="export">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="export">{tt("backup.exportTab", "Export")}</TabsTrigger>
            <TabsTrigger value="import">{tt("backup.importTab", "Import")}</TabsTrigger>
          </TabsList>

          <TabsContent value="export" className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {tt(
                "backup.exportHint",
                "The JSON backup stays in this browser unless you download and share it yourself. Credential-shaped keys are rejected by the import validator.",
              )}
            </p>
            <Button size="sm" onClick={exportBackup} className="gap-1.5">
              <Download className="size-4" /> {tt("backup.exportButton", "Download backup")}
            </Button>
          </TabsContent>

          <TabsContent value="import" className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={reading}
                className="gap-1.5"
              >
                <Upload className="size-4" />
                {reading ? tt("backup.reading", "Reading…") : tt("backup.chooseFile", "Choose backup file")}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label={tt("backup.chooseFile", "Choose backup file")}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void importFile(file);
                }}
              />
            </div>

            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              {tt(
                "backup.scriptsWarning",
                "Only restore backups you trust. Script source is not executed during import, but restored scripts can run when later applied in the editor.",
              )}
            </p>

            <div className="space-y-1.5">
              <label htmlFor="backup-import-json" className="text-sm font-medium">
                {tt("backup.pasteLabel", "Or paste backup JSON")}
              </label>
              <textarea
                id="backup-import-json"
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                spellCheck={false}
                placeholder='{"format":"tickharbor/backup",...}'
                className="h-32 w-full resize-none rounded-md border border-border bg-muted/30 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={!pasteText.trim()}
                onClick={() => parseCandidate(pasteText)}
              >
                {tt("backup.validatePaste", "Validate pasted backup")}
              </Button>
            </div>

            {candidate && (
              <div className="space-y-2 rounded-md border border-border p-3">
                <div className="text-sm font-medium">{tt("backup.selectSections", "Sections to restore")}</div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {BACKUP_SECTION_KEYS.map((section) => {
                    const count = sectionCount(candidate, section);
                    const checked = selection[section] !== false;
                    return (
                      <label key={section} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent/50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) =>
                            setSelection((previous) => ({
                              ...previous,
                              [section]: event.target.checked,
                            }))
                          }
                        />
                        <span>{sectionLabel(section)}</span>
                        {count !== null && <span className="text-xs text-muted-foreground">({count})</span>}
                      </label>
                    );
                  })}
                </div>
                {parseWarnings.length > 0 && (
                  <ScrollArea className="max-h-20 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
                    {parseWarnings.slice(0, 20).join(" · ")}
                  </ScrollArea>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={restoreSelected} disabled={selectedCount === 0}>
                    {tt("backup.restoreSelected", "Restore selected")}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {tt("backup.restoreWarning", "Selected sections replace their current browser-local contents.")}
                  </span>
                </div>
              </div>
            )}

            {imported && (
              <Button variant="outline" size="sm" onClick={() => window.location.reload()} className="gap-1.5">
                <RefreshCw className="size-4" /> {tt("backup.reloadNow", "Reload now")}
              </Button>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
