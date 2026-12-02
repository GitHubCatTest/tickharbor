import { useCallback, useEffect, useState } from "react";
import {
  getAlertFrequency,
  getAlertStatus,
  useAlerts,
  type AlertFrequency,
} from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import type { AlertCondition } from "@/core/headless";
import {
  Plus,
  Trash2,
  BellRing,
  Bell,
  BellOff,
  Pencil,
  RotateCcw,
  X,
  Check,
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { cn, formatPrice } from "@/lib/utils";

interface AlertsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPrice?: number | null;
}

const CONDITIONS: { value: AlertCondition; labelKey: string }[] = [
  { value: "crossing_up", labelKey: "al.crossingUp" },
  { value: "crossing_down", labelKey: "al.crossingDown" },
  { value: "crossing", labelKey: "al.crossing" },
];

function formatTriggerTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return "";
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AlertsDialog({ open, onOpenChange, initialPrice }: AlertsDialogProps) {
  const { t } = useChartT();
  const {
    alerts,
    addAlert,
    updateAlert,
    setAlertEnabled,
    resetAlert,
    removeAlert,
    clearAlerts,
    notificationPermission,
    requestNotificationPermission,
  } = useAlerts();
  const [price, setPrice] = useState("");
  const [condition, setCondition] = useState<AlertCondition>("crossing_up");
  const [frequency, setFrequency] = useState<AlertFrequency>("once");
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");

  // i18next falls back to defaultValue for keys not yet present in the locale
  // bundles, keeping this dialog readable in every shipped language.
  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  const resetForm = useCallback(() => {
    setPrice("");
    setMessage("");
    setCondition("crossing_up");
    setFrequency("once");
    setEditingId(null);
    setFormError("");
  }, []);

  // Prefill the price when opened from a right-click on the chart.
  useEffect(() => {
    if (open && initialPrice != null) setPrice(String(initialPrice));
    if (!open) resetForm();
  }, [open, initialPrice, resetForm]);

  const submit = () => {
    const p = parseFloat(price);
    if (!Number.isFinite(p)) {
      setFormError(tt("al.invalidPrice", "Enter a finite alert price."));
      return;
    }
    const trimmedMessage = message.trim() || undefined;
    const ok = editingId
      ? updateAlert(editingId, {
          price: p,
          condition,
          frequency,
          message: trimmedMessage,
        })
      : addAlert(p, condition, trimmedMessage, undefined, undefined, { frequency }) !== "";
    if (!ok) {
      setFormError(tt("al.saveError", "Could not save this alert."));
      return;
    }
    resetForm();
  };

  const startEdit = (id: string) => {
    const alert = alerts.find((a) => a.id === id);
    if (!alert) return;
    setEditingId(id);
    setPrice(String(alert.price));
    setCondition(alert.condition);
    setFrequency(getAlertFrequency(alert));
    setMessage(alert.message ?? "");
    setFormError("");
  };

  const permissionText =
    notificationPermission === "granted"
      ? tt("al.notificationsOn", "Browser notifications are enabled.")
      : notificationPermission === "denied"
        ? tt(
            "al.notificationsDenied",
            "Browser notifications are blocked. Alerts still use sound and in-app history.",
          )
        : notificationPermission === "unsupported"
          ? tt(
              "al.notificationsUnsupported",
              "Browser notifications are unavailable here. Alerts still use sound and in-app history.",
            )
          : tt(
              "al.notificationsOff",
              "Enable browser notifications for alerts while this tab is in the background.",
            );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("al.title")}</DialogTitle>
          <DialogDescription>
            {t("al.desc")}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex gap-2">
            <Input
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={t("al.pricePh")}
              aria-label={t("al.pricePh")}
              aria-invalid={formError ? true : undefined}
              className="h-8"
            />
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as AlertCondition)}
              aria-label={tt("al.condition", "Alert condition")}
              className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value} className="bg-popover">
                  {t(c.labelKey)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("al.msgPh")}
              aria-label={t("al.msgPh")}
              className="h-8"
            />
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as AlertFrequency)}
              aria-label={tt("al.frequency", "Alert frequency")}
              className="h-8 w-28 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <option value="once" className="bg-popover">{tt("al.once", "Once")}</option>
              <option value="repeating" className="bg-popover">{tt("al.repeating", "Repeating")}</option>
            </select>
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={resetForm}
                aria-label={tt("al.cancelEdit", "Cancel edit")}
              >
                <X className="size-4" />
              </Button>
            )}
            <Button
              size="icon-sm"
              type="submit"
              aria-label={editingId ? tt("al.saveAlert", "Save alert") : tt("al.addAlert", "Add alert")}
            >
              {editingId ? <Check className="size-4" /> : <Plus className="size-4" />}
            </Button>
          </div>
          {formError && (
            <div role="alert" className="text-xs text-destructive">
              {formError}
            </div>
          )}
        </form>

        <div className="flex items-start justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2">
          <p className="text-xs text-muted-foreground">{permissionText}</p>
          {notificationPermission === "default" && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void requestNotificationPermission()}
            >
              {tt("al.enableNotifications", "Enable")}
            </Button>
          )}
        </div>

        <ScrollArea className="max-h-64 rounded-md border border-border">
          {alerts.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              {t("al.empty")}
            </div>
          ) : (
            <ul className="p-1">
              {alerts.map((a) => {
                const status = getAlertStatus(a);
                const enabled = a.enabled !== false;
                const repeat = getAlertFrequency(a) === "repeating";
                const triggerCount = a.triggerCount ?? 0;
                return (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-md px-3 py-2 hover:bg-accent/50"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {status === "disabled" ? (
                        <BellOff className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      ) : status === "triggered" ? (
                        <BellRing className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      ) : (
                        <Bell className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <span className={cn("font-mono tabular-nums", status === "triggered" && "text-primary")}>
                            {formatPrice(a.price)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {t(CONDITIONS.find((c) => c.value === a.condition)?.labelKey ?? "")}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {repeat ? tt("al.repeating", "Repeating") : tt("al.once", "Once")}
                          </span>
                        </div>
                        {a.message && (
                          <div className="truncate text-xs text-muted-foreground" title={a.message}>
                            {a.message}
                          </div>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {status === "disabled"
                            ? tt("al.disabled", "Disabled")
                            : status === "triggered"
                              ? tt("al.triggered", "Triggered")
                              : tt("al.active", "Active")}
                          {triggerCount > 0 && a.lastTriggeredAt != null &&
                            ` · ${tt("al.lastFired", "fired")} ${formatTriggerTime(a.lastTriggeredAt)} · ${triggerCount}×`}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Switch
                        size="sm"
                        checked={enabled}
                        onCheckedChange={(checked) => setAlertEnabled(a.id, checked)}
                        aria-label={tt("al.toggle", "Enable or disable alert")}
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => startEdit(a.id)}
                        aria-label={tt("al.edit", "Edit alert")}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      {a.triggered && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => resetAlert(a.id)}
                          aria-label={tt("al.rearm", "Re-arm alert")}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeAlert(a.id)}
                        aria-label={tt("al.delete", "Delete alert")}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>

        {alerts.length > 0 && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={clearAlerts}>
              {t("common.clear")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
