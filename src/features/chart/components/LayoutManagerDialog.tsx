import { useRef, useState } from "react";
import {
  useLayoutManager,
  validateLayoutImportFile,
  MAX_LAYOUT_FILE_BYTES,
  type LayoutEntry,
} from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Save, FolderOpen, Trash2, Pencil, Check, Download, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface LayoutManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LayoutManagerDialog({ open, onOpenChange }: LayoutManagerDialogProps) {
  const { t } = useChartT();
  const {
    layouts,
    saveLayout,
    loadLayout,
    deleteLayout,
    renameLayout,
    exportLayout,
    importLayout,
    autoSaveEnabled,
    setAutoSaveEnabled,
  } = useLayoutManager();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [importText, setImportText] = useState("");
  const [importingFile, setImportingFile] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [transferStatus, setTransferStatus] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  const save = () => {
    const n = name.trim();
    if (!n) return;
    saveLayout(n);
    setName("");
  };

  const exportOne = (layout: LayoutEntry) => {
    const result = exportLayout(layout.id);
    if (result.ok) {
      setTransferError("");
      setTransferStatus(
        result.warnings.length > 0
          ? result.warnings.join(" ")
          : tt("lm.exported", "Layout exported."),
      );
    } else {
      setTransferStatus("");
      setTransferError(result.errors.join(" "));
    }
  };

  const finishImport = (result: ReturnType<typeof importLayout>) => {
    if (result.ok) {
      setImportText("");
      setTransferError("");
      setTransferStatus(tt("lm.imported", "Layout imported."));
    } else {
      setTransferStatus("");
      setTransferError(result.errors.join(" "));
    }
  };

  const importPasted = () => {
    if (!importText.trim()) {
      setTransferStatus("");
      setTransferError(tt("lm.importEmpty", "Paste layout JSON first."));
      return;
    }
    finishImport(importLayout(importText));
  };

  const importFile = async (file: File) => {
    const validationError = validateLayoutImportFile(file);
    if (validationError) {
      setTransferStatus("");
      setTransferError(validationError);
      return;
    }

    setImportingFile(true);
    try {
      const text = await file.text();
      finishImport(importLayout(text));
    } catch {
      setTransferStatus("");
      setTransferError(tt("lm.readFileError", "The selected layout file could not be read."));
    } finally {
      setImportingFile(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("lm.title")}</DialogTitle>
        </DialogHeader>

        {(transferError || transferStatus) && (
          <div
            role={transferError ? "alert" : "status"}
            className={
              transferError
                ? "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                : "rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            }
          >
            {transferError || transferStatus}
          </div>
        )}

        <Tabs defaultValue="saved">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="saved">{tt("lm.savedTab", "Saved")}</TabsTrigger>
            <TabsTrigger value="import">{tt("lm.importTab", "Import")}</TabsTrigger>
          </TabsList>

          <TabsContent value="saved" className="space-y-3">
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span className="text-sm">{t("lm.autosave")}</span>
              <Switch checked={autoSaveEnabled} onCheckedChange={setAutoSaveEnabled} />
            </div>

            <div className="flex gap-2">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("lm.namePh")}
                className="h-8"
                onKeyDown={(e) => e.key === "Enter" && save()}
              />
              <Button size="sm" onClick={save} className="gap-1.5">
                <Save className="size-4" /> {t("lm.save")}
              </Button>
            </div>

            <ScrollArea className="max-h-72 rounded-md border border-border">
              {layouts.length === 0 ? (
                <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {t("lm.empty")}
                </div>
              ) : (
                <ul className="p-1">
                  {layouts.map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 hover:bg-accent/50"
                    >
                      {editing === l.id ? (
                        <Input
                          autoFocus
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              renameLayout(l.id, editName.trim() || l.name);
                              setEditing(null);
                            }
                          }}
                          className="h-7"
                        />
                      ) : (
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{l.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {l.symbol} · {l.period}
                          </div>
                        </div>
                      )}
                      <div className="flex shrink-0 items-center gap-0.5">
                        {editing === l.id ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={tt("lm.confirmRename", "Confirm rename")}
                            onClick={() => {
                              renameLayout(l.id, editName.trim() || l.name);
                              setEditing(null);
                            }}
                          >
                            <Check className="size-3.5" />
                          </Button>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tt("lm.loadLayout", "Load layout")}
                              onClick={() => {
                                loadLayout(l.id);
                                onOpenChange(false);
                              }}
                            >
                              <FolderOpen className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tt("lm.exportLayout", "Export layout")}
                              onClick={() => exportOne(l)}
                            >
                              <Download className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tt("lm.renameLayout", "Rename layout")}
                              onClick={() => {
                                setEditing(l.id);
                                setEditName(l.name);
                              }}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={tt("lm.deleteLayout", "Delete layout")}
                              onClick={() => deleteLayout(l.id)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </ScrollArea>
          </TabsContent>

          <TabsContent value="import" className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="layout-import-json" className="text-sm font-medium">
                {tt("lm.pasteLabel", "Paste layout JSON")}
              </label>
              <textarea
                id="layout-import-json"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                spellCheck={false}
                placeholder='{"kind":"tickharbor/chart-layout",...}'
                className="h-40 w-full resize-none rounded-md border border-border bg-muted/30 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={importPasted} disabled={!importText.trim()} className="gap-1.5">
                <Upload className="size-4" /> {tt("lm.importPaste", "Import pasted JSON")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={importingFile}
                className="gap-1.5"
              >
                <Upload className="size-4" />
                {importingFile
                  ? tt("lm.readingFile", "Reading file…")
                  : tt("lm.chooseFile", "Choose JSON file")}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                aria-label={tt("lm.importFile", "Import layout JSON file")}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void importFile(file);
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {tt(
                "lm.importHint",
                `Layout files are validated before import and limited to ${Math.round(MAX_LAYOUT_FILE_BYTES / 1024)} KB.`,
              )}
            </p>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
