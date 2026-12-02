import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, StickyNote, X } from "lucide-react";
import type { WatchlistItem } from "@/core/headless";
import { Input } from "@/components/ui/input";
import { ExchangeBadge } from "@/lib/market-icons";
import { cn, formatPercent, formatPrice } from "@/lib/utils";
import {
  WATCHLIST_FLAG_COLORS,
  type WatchlistEntry,
  type WatchlistFlagColor,
} from "../watchlist-utils";

type Translate = (key: string, params?: Record<string, string | number>) => string;

const FLAG_CLASSES: Record<WatchlistFlagColor, string> = {
  none: "border-border bg-transparent",
  red: "border-red-500 bg-red-500",
  orange: "border-orange-500 bg-orange-500",
  yellow: "border-yellow-400 bg-yellow-400",
  green: "border-green-500 bg-green-500",
  blue: "border-blue-500 bg-blue-500",
  purple: "border-purple-500 bg-purple-500",
};

function nextFlag(flag: WatchlistFlagColor): WatchlistFlagColor {
  const index = WATCHLIST_FLAG_COLORS.indexOf(flag);
  return WATCHLIST_FLAG_COLORS[(index + 1) % WATCHLIST_FLAG_COLORS.length];
}

export function WatchlistRow({
  t,
  entry,
  item,
  active,
  canMoveUp,
  canMoveDown,
  onSelect,
  onRemove,
  onMove,
  onNoteChange,
  onFlagChange,
}: {
  t: Translate;
  entry: WatchlistEntry;
  item: WatchlistItem | undefined;
  active: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onMove: (offset: number) => void;
  onNoteChange: (note: string) => void;
  onFlagChange: (flag: WatchlistFlagColor) => void;
}) {
  const up = (item?.changePercent ?? 0) >= 0;
  const [flash, setFlash] = useState<"up" | "down" | "">("");
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(entry.note);
  const noteInputRef = useRef<HTMLInputElement>(null);
  const previousPrice = useRef<number | null>(null);

  useEffect(() => {
    if (item?.lastPrice == null) return;
    if (previousPrice.current != null && item.lastPrice !== previousPrice.current) {
      setFlash(item.lastPrice > previousPrice.current ? "up" : "down");
      const timer = window.setTimeout(() => setFlash(""), 450);
      previousPrice.current = item.lastPrice;
      return () => window.clearTimeout(timer);
    }
    previousPrice.current = item.lastPrice;
  }, [item?.lastPrice]);

  useEffect(() => {
    if (!editingNote) return;
    noteInputRef.current?.focus();
    noteInputRef.current?.select();
  }, [editingNote]);

  const startNoteEdit = () => {
    setNoteDraft(entry.note);
    setEditingNote(true);
  };

  const commitNote = () => {
    onNoteChange(noteDraft);
    setEditingNote(false);
  };

  const cancelNoteEdit = () => {
    setNoteDraft(entry.note);
    setEditingNote(false);
  };

  return (
    <li
      className={cn(
        "group border-b border-border/35 transition-colors last:border-b-0 hover:bg-accent/60",
        active && "bg-primary/10 hover:bg-primary/15",
        flash === "up" && "flash-up",
        flash === "down" && "flash-down",
      )}
    >
      <div className="flex min-w-0 items-center gap-1 px-2 py-1">
        <button
          type="button"
          aria-label={t("wl.flag", {
            ticker: entry.ticker,
            color: t(`wl.colors.${entry.flag}`),
          })}
          title={t("wl.flag", {
            ticker: entry.ticker,
            color: t(`wl.colors.${entry.flag}`),
          })}
          className="flex size-5 shrink-0 items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          onClick={() => onFlagChange(nextFlag(entry.flag))}
        >
          <span
            className={cn("size-2 rounded-full border", FLAG_CLASSES[entry.flag])}
            aria-hidden
          />
        </button>

        <button
          type="button"
          onClick={onSelect}
          onKeyDown={(event) => {
            if (event.altKey && event.key === "ArrowUp") {
              event.preventDefault();
              onMove(-1);
            } else if (event.altKey && event.key === "ArrowDown") {
              event.preventDefault();
              onMove(1);
            } else if (event.key === "Delete" || event.key === "Backspace") {
              event.preventDefault();
              onRemove();
            } else if (!event.metaKey && !event.ctrlKey && event.key.toLowerCase() === "n") {
              event.preventDefault();
              startNoteEdit();
            }
          }}
          aria-current={active ? "true" : undefined}
          aria-label={t("wl.open", { ticker: entry.ticker, source: entry.source })}
          aria-describedby="watchlist-keyboard-help"
          className="min-w-0 flex-1 rounded px-1 py-0.5 text-left outline-none focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-medium text-foreground">
                {entry.ticker}
              </span>
              <ExchangeBadge
                sourceId={entry.source}
                label={entry.source}
                className="h-4 gap-0.5 px-1 text-[9px]"
              />
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-end tabular-nums">
              <span className="text-[11px] text-foreground">
                {formatPrice(item?.lastPrice)}
              </span>
              <span className={cn("w-14 text-[11px]", up ? "text-bull" : "text-bear")}>
                {formatPercent(item?.changePercent)}
              </span>
            </span>
          </span>
          {entry.note && !editingNote && (
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
              {entry.note}
            </span>
          )}
        </button>

        <span className="flex shrink-0 flex-col">
          <button
            type="button"
            disabled={!canMoveUp}
            aria-label={t("wl.moveUp", { ticker: entry.ticker })}
            title={t("wl.moveUp", { ticker: entry.ticker })}
            className="flex h-3.5 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/60 disabled:opacity-25"
            onClick={() => onMove(-1)}
          >
            <ChevronUp className="size-3" />
          </button>
          <button
            type="button"
            disabled={!canMoveDown}
            aria-label={t("wl.moveDown", { ticker: entry.ticker })}
            title={t("wl.moveDown", { ticker: entry.ticker })}
            className="flex h-3.5 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/60 disabled:opacity-25"
            onClick={() => onMove(1)}
          >
            <ChevronDown className="size-3" />
          </button>
        </span>

        <button
          type="button"
          aria-label={t("wl.editNote", { ticker: entry.ticker })}
          title={t("wl.editNote", { ticker: entry.ticker })}
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
            (entry.note || editingNote) && "text-info",
          )}
          onMouseDown={(event) => {
            if (editingNote) event.preventDefault();
          }}
          onClick={() => (editingNote ? cancelNoteEdit() : startNoteEdit())}
        >
          <StickyNote className="size-3" />
        </button>
        <button
          type="button"
          aria-label={t("wl.remove", { ticker: entry.ticker })}
          title={t("wl.remove", { ticker: entry.ticker })}
          className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          onClick={onRemove}
        >
          <X className="size-3" />
        </button>
      </div>

      {editingNote && (
        <form
          className="px-7 pb-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            commitNote();
          }}
        >
          <Input
            ref={noteInputRef}
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            onBlur={commitNote}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelNoteEdit();
              }
            }}
            maxLength={240}
            placeholder={t("wl.notePh")}
            aria-label={t("wl.noteFor", { ticker: entry.ticker })}
            className="h-6 px-1.5 text-[11px]"
          />
        </form>
      )}
    </li>
  );
}
