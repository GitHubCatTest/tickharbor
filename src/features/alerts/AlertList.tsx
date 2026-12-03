import { useState } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  ChevronDown,
  ChevronRight,
  Clock,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { Alert, AlertCondition } from "@/core/headless/provider/featureTypes";
import {
  getAlertFrequency,
  getAlertStatus,
  getAlertTargetKind,
} from "@/core/headless/provider/featureTypes";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  formatAlertObservedValue,
  formatAlertThreshold,
  formatAlertTriggerTime,
} from "./alertPresentation";

interface AlertListProps {
  alerts: Alert[];
  onEdit: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onReset: (id: string) => void;
  onDelete: (id: string) => void;
}

function conditionLabelKey(condition: AlertCondition): string {
  switch (condition) {
    case "crossing_up": return "al.crossingUp";
    case "crossing_down": return "al.crossingDown";
    case "crossing": return "al.crossing";
    case "greater_than": return "al.greaterThan";
    case "less_than": return "al.lessThan";
    case "entering_channel": return "al.enteringChannel";
    case "leaving_channel": return "al.leavingChannel";
  }
}

function StatusIcon({ status }: { status: ReturnType<typeof getAlertStatus> }) {
  if (status === "expired") return <Clock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />;
  if (status === "disabled") return <BellOff className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />;
  if (status === "triggered") return <BellRing className="mt-0.5 size-3.5 shrink-0 text-primary" />;
  return <Bell className="mt-0.5 size-3.5 shrink-0 text-info" />;
}

export function AlertList({ alerts, onEdit, onToggle, onReset, onDelete }: AlertListProps) {
  const { t } = useChartT();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  const targetLabel = (alert: Alert): string => {
    const target = alert.target;
    if (target?.type === "indicator") return `${target.indicatorId} · ${target.figureKey}`;
    if (target?.type === "drawing") {
      return `${tt("al.targetDrawing", "Drawing line")} · ${target.overlayId.slice(-6)}`;
    }
    if (target?.type === "candle") {
      const source = target.source === "completed"
        ? tt("al.completedCandle", "Latest completed")
        : tt("al.liveCandle", "Live / forming");
      const metric = target.metric === "volume"
        ? tt("al.targetVolume", "Candle volume")
        : tt("al.targetPercentMove", "Candle move %");
      const lookback = target.metric === "percent_move" ? ` · ${target.lookbackBars ?? 1}${tt("al.barsShort", " bars")}` : "";
      return `${source} · ${metric}${lookback}`;
    }
    return tt("al.targetPrice", "Price");
  };

  const statusLabel = (status: ReturnType<typeof getAlertStatus>) =>
    status === "expired"
      ? tt("al.expired", "Expired")
      : status === "disabled"
        ? tt("al.disabled", "Disabled")
        : status === "triggered"
          ? tt("al.triggered", "Triggered")
          : tt("al.active", "Active");

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <ul className="divide-y divide-border/70" role="list">
      {alerts.map((alert) => {
        const status = getAlertStatus(alert);
        const enabled = alert.enabled !== false;
        const frequency = getAlertFrequency(alert);
        const triggerCount = alert.triggerCount ?? 0;
        const history = alert.triggerHistory ?? [];
        const isExpanded = expanded.has(alert.id);
        const targetKind = getAlertTargetKind(alert);
        return (
          <li key={alert.id} className="bg-background/40">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 px-2 py-1.5 hover:bg-accent/35">
              <div className="flex items-start pt-0.5">
                <Switch
                  size="sm"
                  checked={enabled}
                  onCheckedChange={(checked) => onToggle(alert.id, checked)}
                  aria-label={tt("al.toggle", "Enable or disable alert")}
                />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <StatusIcon status={status} />
                  <span className={cn("text-xs font-medium", status === "triggered" && "text-primary")}>
                    {tt(conditionLabelKey(alert.condition), alert.condition)}{" "}
                    <span className="font-mono tabular-nums">{formatAlertThreshold(alert)}</span>
                  </span>
                  <Badge variant={status === "active" ? "info" : status === "triggered" ? "bull" : "muted"} className="px-1.5 py-0 text-[10px]">
                    {statusLabel(status)}
                  </Badge>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    {frequency === "repeating"
                      ? tt("al.repeating", "Repeating")
                      : frequency === "once_per_bar"
                        ? tt("al.oncePerBar", "Once per bar")
                        : tt("al.once", "Once")}
                  </Badge>
                  {alert.evaluation === "bar_close" && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {tt("al.barCloseShort", "Bar close")}
                    </Badge>
                  )}
                  {alert.expiresAt != null && (
                    <Badge variant={status === "expired" ? "muted" : "outline"} className="px-1.5 py-0 text-[10px]">
                      {status === "expired" ? tt("al.expired", "Expired") : tt("al.expires", "Expires")} {formatAlertTriggerTime(alert.expiresAt)}
                    </Badge>
                  )}
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {targetKind === "price"
                      ? tt("al.targetPrice", "Price")
                      : targetKind === "indicator"
                        ? tt("al.targetIndicator", "Indicator")
                        : targetKind === "drawing"
                          ? tt("al.targetDrawing", "Drawing line")
                          : targetKind === "volume"
                          ? tt("al.volumeShort", "Volume")
                          : tt("al.percentShort", "Move %")}
                  </Badge>
                </div>

                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  <span className="truncate" title={targetLabel(alert)}>{targetLabel(alert)}</span>
                  {alert.comparison && (
                    <span className="truncate font-mono text-[10px]" title={`${alert.comparison.indicatorId}.${alert.comparison.figureKey}`}>
                      ↔ {alert.comparison.indicatorId}.{alert.comparison.figureKey}
                    </span>
                  )}
                  {alert.message && (
                    <span className="truncate text-foreground/80" title={alert.message}>
                      “{alert.message}”
                    </span>
                  )}
                </div>

                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {alert.lastTriggeredAt != null ? (
                    <>
                      {tt("al.lastFired", "fired")} {formatAlertTriggerTime(alert.lastTriggeredAt)}
                      {" · "}{triggerCount}×
                      {alert.lastTriggerValue !== undefined && (
                        <>
                          {" · "}{tt("al.value", "value")} {formatAlertObservedValue(alert, alert.lastTriggerValue)}
                        </>
                      )}
                    </>
                  ) : (
                    tt("al.neverFired", "Never fired")
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => toggleExpanded(alert.id)}
                  aria-expanded={isExpanded}
                  aria-label={tt("al.history", "Trigger history")}
                >
                  {isExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onEdit(alert.id)}
                  aria-label={tt("al.edit", "Edit alert")}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onReset(alert.id)}
                  aria-label={tt("al.rearm", "Reset and re-arm alert")}
                >
                  <RotateCcw className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onDelete(alert.id)}
                  aria-label={tt("al.delete", "Delete alert")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>

            {isExpanded && (
              <div className="border-t border-border/60 bg-muted/20 px-8 py-2">
                {history.length === 0 ? (
                  <div className="text-[11px] text-muted-foreground">
                    {tt("al.noHistory", "No trigger events recorded yet.")}
                  </div>
                ) : (
                  <ol className="space-y-1" aria-label={tt("al.history", "Trigger history")}>
                    {[...history].reverse().map((trigger, index) => (
                      <li key={`${trigger.timestamp}-${index}`} className="grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-[10rem_5rem_5rem_1fr]">
                        <span className="tabular-nums text-foreground/90">{formatAlertTriggerTime(trigger.timestamp)}</span>
                        <span className="font-mono tabular-nums">{formatAlertObservedValue(alert, trigger.value)}</span>
                        <span className="text-muted-foreground">{trigger.direction ?? "—"}</span>
                        <span className="text-muted-foreground">
                          {trigger.barTimestamp != null
                            ? `${tt("al.bar", "bar")} ${formatAlertTriggerTime(trigger.barTimestamp)}`
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
