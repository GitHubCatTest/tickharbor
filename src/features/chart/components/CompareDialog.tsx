import { useState } from "react";
import { useCompare, parseCompareInput } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Plus, Trash2, Eye, EyeOff, ChevronUp, ChevronDown } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

interface CompareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PALETTE = ["#2962ff", "#ff9800", "#26a69a", "#ef5350", "#ab47bc", "#42a5f5"];

export function CompareDialog({ open, onOpenChange }: CompareDialogProps) {
  const { t } = useChartT();
  const { symbols, addSymbol, removeSymbol, toggleSymbol, moveSymbol, clearAll } = useCompare();
  const [ticker, setTicker] = useState("");
  const [busy, setBusy] = useState(false);
  const [addFailed, setAddFailed] = useState(false);

  const add = async () => {
    const parsed = parseCompareInput(ticker);
    if (!parsed.ticker) return;
    setBusy(true);
    setAddFailed(false);
    try {
      const added = await addSymbol(parsed.ticker, {
        color: PALETTE[symbols.length % PALETTE.length],
        ...(parsed.source ? { source: parsed.source } : {}),
      });
      if (added) {
        setTicker("");
      } else {
        setAddFailed(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("cmp.title")}</DialogTitle>
          <DialogDescription>
            {t("cmp.desc")}
          </DialogDescription>
        </DialogHeader>

        {addFailed && (
          <p className="text-xs text-destructive" role="alert">
            {t("cmp.addFailed")}
          </p>
        )}

        <div className="flex gap-2">
          <Input
            value={ticker}
            onChange={(e) => {
              setTicker(e.target.value);
              setAddFailed(false);
            }}
            placeholder={t("cmp.tickerPh")}
            className="h-8"
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <Button size="icon-sm" onClick={add} disabled={busy} aria-label={t("cmp.add")}>
            <Plus className="size-4" />
          </Button>
        </div>

        <ScrollArea className="max-h-64 rounded-md border border-border">
          {symbols.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              {t("cmp.empty")}
            </div>
          ) : (
            <ul className="p-1">
              {symbols.map((s, index) => (
                <li
                  key={s.key}
                  className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 hover:bg-accent/50"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <span
                      className="size-3 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.ticker}
                    {s.source && (
                      <span className="text-xs text-muted-foreground">@{s.source}</span>
                    )}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === 0}
                      onClick={() => moveSymbol(s.key, "up")}
                      aria-label={t("cmp.moveUp")}
                    >
                      <ChevronUp className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === symbols.length - 1}
                      onClick={() => moveSymbol(s.key, "down")}
                      aria-label={t("cmp.moveDown")}
                    >
                      <ChevronDown className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => toggleSymbol(s.key)}
                      aria-label={t("cmp.toggle")}
                    >
                      {s.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeSymbol(s.key)}
                      aria-label={t("cmp.remove")}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>

        {symbols.length > 0 && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={clearAll}>
              {t("common.clear")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
