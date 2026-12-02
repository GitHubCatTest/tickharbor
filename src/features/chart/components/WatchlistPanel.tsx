import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  CirclePlus,
  Download,
  ListPlus,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useKlinechartsUI, useSymbolSearch } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  isSameChartSymbol,
  parseWatchlistEntry,
  watchlistEntryKey,
} from "@/features/chart/utils/chart-symbol-url";
import type { RoutedSymbolInfo } from "@/features/chart/datafeed";
import { cn } from "@/lib/utils";
import { WatchlistRow } from "@/features/watchlist/components/WatchlistRow";
import { useSyncedWatchlistQuotes } from "@/features/watchlist/use-watchlist-quotes";
import { watchlistQuoteKey } from "@/core/headless";
import { useWatchlists } from "@/features/watchlist/use-watchlists";
import {
  activeWatchlist,
  normalizeWatchlistEntry,
  normalizeWatchlistSource,
  normalizeWatchlistTicker,
  parseWatchlistAnyImport,
  serializeWatchlistsState,
  watchlistEntryExists,
  watchlistExportFilename,
} from "@/features/watchlist/watchlist-utils";

function downloadJsonFile(filename: string, json: string) {
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function WatchlistPanel() {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { selectSymbol } = useSymbolSearch();
  const {
    state: watchlistsState,
    replaceState,
    setActiveList,
    createList,
    renameList,
    removeList,
    addEntry,
    removeEntry,
    moveEntry,
    setEntryNote,
    setEntryFlag,
  } = useWatchlists();
  const quoteItems = useSyncedWatchlistQuotes(watchlistsState);
  const activeList = useMemo(() => activeWatchlist(watchlistsState), [watchlistsState]);
  const activeSymbol = state.symbol as RoutedSymbolInfo | null;

  const [ticker, setTicker] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [editingListName, setEditingListName] = useState(false);
  const [listNameDraft, setListNameDraft] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const activeSource = normalizeWatchlistSource(activeSymbol?.source) ?? "binance";

  const currentEntry = useMemo(() => {
    const currentTicker = normalizeWatchlistTicker(activeSymbol?.ticker);
    if (!currentTicker) return null;
    return { source: activeSource, ticker: currentTicker };
  }, [activeSymbol?.ticker, activeSource]);

  const currentEntryInList = currentEntry
    ? watchlistEntryExists(activeList, currentEntry)
    : false;

  const addEntryWithFeedback = (input: { source: string; ticker: string }) => {
    const normalized = normalizeWatchlistEntry(input);
    if (!normalized) {
      setNotice(t("wl.invalidSymbol"));
      return false;
    }
    if (watchlistEntryExists(activeList, normalized)) {
      setNotice(t("wl.duplicate", { ticker: normalized.ticker, list: activeList.name }));
      return false;
    }
    if (addEntry(normalized, activeList.id)) {
      setNotice(t("wl.added", { ticker: normalized.ticker, list: activeList.name }));
      return true;
    }
    setNotice(t("wl.invalidSymbol"));
    return false;
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const raw = ticker.trim();
    if (!raw) return;
    const parsed = parseWatchlistEntry(raw);
    const entry = parsed ?? { source: activeSource, ticker: raw };
    if (addEntryWithFeedback(entry)) setTicker("");
  };

  const startRenameList = () => {
    setListNameDraft(activeList.name);
    setEditingListName(true);
  };

  const commitRenameList = () => {
    if (renameList(activeList.id, listNameDraft)) {
      setNotice(t("wl.listRenamed"));
    }
    setEditingListName(false);
  };

  const exportWatchlists = () => {
    downloadJsonFile(
      watchlistExportFilename(),
      serializeWatchlistsState(watchlistsState),
    );
    setNotice(t("wl.exported", { count: watchlistsState.lists.length }));
  };

  const importWatchlistFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setNotice(t("wl.importInvalid"));
      return;
    }

    try {
      const result = parseWatchlistAnyImport(await file.text());
      if (!result.ok || !result.state) {
        setNotice(t("wl.importInvalid"));
        return;
      }
      if (!window.confirm(t("wl.confirmImportReplace"))) return;
      replaceState(result.state);
      setNotice(
        result.warnings.length > 0
          ? t("wl.importedWithWarnings", {
              count: result.state.lists.length,
              warnings: result.warnings.length,
            })
          : t("wl.imported", { count: result.state.lists.length }),
      );
    } catch {
      setNotice(t("wl.importInvalid"));
    }
  };

  const summary = t("wl.summary", {
    count: activeList.entries.length,
    lists: watchlistsState.lists.length,
  });

  return (
    <aside className="flex h-full w-full flex-col bg-card" aria-label={t("wl.title")}>
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("wl.title")}
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!currentEntry || currentEntryInList}
            aria-label={t("wl.addCurrent")}
            title={
              currentEntryInList ? t("wl.currentAlreadyListed") : t("wl.addCurrent")
            }
            onClick={() => currentEntry && addEntryWithFeedback(currentEntry)}
          >
            <ListPlus className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("wl.import")}
            title={t("wl.import")}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("wl.export")}
            title={t("wl.export")}
            onClick={exportWatchlists}
          >
            <Download className="size-3.5" />
          </Button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.txt,.csv,.tsv,application/json,text/plain,text/csv,text/tab-separated-values"
        className="hidden"
        onChange={(event) => void importWatchlistFile(event)}
      />

      <div className="shrink-0 space-y-1.5 border-b border-border p-2">
        <div className="flex min-w-0 items-center gap-1">
          {editingListName ? (
            <form
              className="flex min-w-0 flex-1 items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                commitRenameList();
              }}
            >
              <Input
                autoFocus
                value={listNameDraft}
                onChange={(event) => setListNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setEditingListName(false);
                  }
                }}
                maxLength={48}
                aria-label={t("wl.listName")}
                className="h-7 min-w-0 flex-1 px-1.5 text-xs"
              />
              <Button
                type="submit"
                variant="ghost"
                size="icon-xs"
                aria-label={t("wl.saveListName")}
                title={t("wl.saveListName")}
              >
                <Check className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("wl.cancelListRename")}
                title={t("wl.cancelListRename")}
                onClick={() => setEditingListName(false)}
              >
                <X className="size-3.5" />
              </Button>
            </form>
          ) : (
            <>
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">{t("wl.activeList")}</span>
                <select
                  value={activeList.id}
                  onChange={(event) => setActiveList(event.target.value)}
                  className="h-7 w-full appearance-none rounded-md border border-input bg-transparent pl-2 pr-7 text-xs text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                >
                  {watchlistsState.lists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.name} ({list.entries.length})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("wl.newList")}
                title={t("wl.newList")}
                onClick={() => {
                  if (createList(t("wl.newListName", { count: watchlistsState.lists.length + 1 }))) {
                    setNotice(t("wl.listCreated"));
                  }
                }}
              >
                <CirclePlus className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("wl.renameList")}
                title={t("wl.renameList")}
                onClick={startRenameList}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={watchlistsState.lists.length <= 1}
                aria-label={t("wl.deleteList")}
                title={t("wl.deleteList")}
                onClick={() => {
                  if (!window.confirm(t("wl.confirmDeleteList", { name: activeList.name }))) return;
                  if (removeList(activeList.id)) setNotice(t("wl.listDeleted"));
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </>
          )}
        </div>

        <form onSubmit={submit} className="flex gap-1">
          <Input
            value={ticker}
            onChange={(event) => setTicker(event.target.value)}
            placeholder={t("wl.addPh")}
            aria-label={t("wl.addPh")}
            className="h-7 min-w-0 flex-1 text-xs"
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="secondary"
            aria-label={t("wl.addSymbol")}
            title={t("wl.addSymbol")}
          >
            <Plus className="size-4" />
          </Button>
        </form>
      </div>

      <span id="watchlist-keyboard-help" className="sr-only">
        {t("wl.keyboardHelp")}
      </span>

      <ScrollArea className="min-h-0 flex-1">
        {activeList.entries.length === 0 ? (
          <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1 p-4 text-center" role="status">
            <div className="text-xs font-medium text-foreground">{t("wl.empty")}</div>
            <div className="text-xs text-muted-foreground">{t("wl.emptyHint")}</div>
          </div>
        ) : (
          <ul>
            {activeList.entries.map((entry, index) => {
              const key = watchlistEntryKey(entry);
              const item = quoteItems.find(
                (quote) =>
                  watchlistQuoteKey(quote.ticker, quote.source) ===
                  watchlistQuoteKey(entry.ticker, entry.source),
              );
              return (
                <WatchlistRow
                  key={key}
                  t={t}
                  entry={entry}
                  item={item}
                  active={isSameChartSymbol(activeSymbol, entry)}
                  canMoveUp={index > 0}
                  canMoveDown={index < activeList.entries.length - 1}
                  onSelect={() => selectSymbol({ ticker: entry.ticker, source: entry.source })}
                  onRemove={() => {
                    if (removeEntry(key, activeList.id)) {
                      setNotice(t("wl.removed", { ticker: entry.ticker }));
                    }
                  }}
                  onMove={(offset) => moveEntry(key, offset, activeList.id)}
                  onNoteChange={(note) => setEntryNote(key, note, activeList.id)}
                  onFlagChange={(flag) => setEntryFlag(key, flag, activeList.id)}
                />
              );
            })}
          </ul>
        )}
      </ScrollArea>

      <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-border px-2 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate" aria-live="polite">
          {notice ?? summary}
        </span>
        <span className="hidden shrink-0 sm:inline">{t("wl.reorderHint")}</span>
      </div>
    </aside>
  );
}
