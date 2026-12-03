import { useEffect, useId, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createTerminalPeriod,
  MAX_TERMINAL_PERIOD_SPAN,
  type TerminalPeriod,
} from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";

const UNIT_OPTIONS: readonly TerminalPeriod["type"][] = [
  "minute",
  "hour",
  "day",
  "week",
  "month",
  "year",
];

export interface CustomIntervalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activePeriod: TerminalPeriod;
  onApply: (period: TerminalPeriod) => void;
}

/** Small accessible form for exact user-defined minute/hour/day/week/month/year intervals. */
export function CustomIntervalDialog({
  open,
  onOpenChange,
  activePeriod,
  onApply,
}: CustomIntervalDialogProps) {
  const { t } = useChartT();
  const inputId = useId();
  const unitId = useId();
  const errorId = useId();
  const [spanInput, setSpanInput] = useState(String(activePeriod.span));
  const [unit, setUnit] = useState<TerminalPeriod["type"]>(activePeriod.type);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSpanInput(String(activePeriod.span));
    setUnit(activePeriod.type);
    setError("");
  }, [activePeriod.span, activePeriod.type, open]);

  const submit = () => {
    const span = Number(spanInput);
    const period = createTerminalPeriod(span, unit);
    if (!period) {
      setError(
        t("toolbar.customIntervalInvalid", {
          max: MAX_TERMINAL_PERIOD_SPAN,
        }),
      );
      return;
    }
    onApply(period);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("toolbar.customIntervalTitle")}</DialogTitle>
          <DialogDescription>
            {t("toolbar.customIntervalDescription")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(8rem,0.8fr)] gap-3">
            <div className="grid gap-2">
              <Label htmlFor={inputId}>{t("toolbar.customIntervalAmount")}</Label>
              <Input
                id={inputId}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_TERMINAL_PERIOD_SPAN}
                step={1}
                value={spanInput}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setSpanInput(event.target.value);
                  setError("");
                }}
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={unitId}>{t("toolbar.customIntervalUnit")}</Label>
              <select
                id={unitId}
                value={unit}
                onChange={(event) => {
                  setUnit(event.target.value as TerminalPeriod["type"]);
                  setError("");
                }}
                className="h-9 w-full appearance-none rounded-md border border-input bg-transparent px-2.5 text-sm text-foreground shadow-xs outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
              >
                {UNIT_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {t(`toolbar.customIntervalUnit_${option}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error ? (
            <p id={errorId} role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{t("toolbar.customIntervalApply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
