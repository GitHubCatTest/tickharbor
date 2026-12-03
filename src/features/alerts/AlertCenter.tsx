import { useMemo, useRef, useState } from "react";
import {
  BellRing,
  Download,
  Pause,
  Play,
  Search,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { useAlerts } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  playAlertSound,
  testAlertNotification,
} from "@/features/chart/components/AlertSound";
import {
  useAlertSoundPreferences,
  type AlertSoundPreset,
} from "./alertSoundPreferences";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { AlertEditor } from "./AlertEditor";
import { AlertList } from "./AlertList";
import {
  filterAlerts,
  type AlertStatusFilter,
  type AlertTargetFilter,
} from "./alertPresentation";
import {
  parseAlertsImport,
  sanitizeAlertsFileBaseName,
  serializeAlertDefinitions,
  validateAlertsImportFile,
} from "./alertTransfer";

interface AlertCenterProps {
  initialPrice?: number | null;
}

type Feedback = {
  tone: "info" | "success" | "error";
  text: string;
} | null;

const filterSelectClass =
  "h-8 rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

export function AlertCenter({ initialPrice }: AlertCenterProps) {
  const { t } = useChartT();
  const {
    alerts,
    setAlertEnabled,
    resetAlert,
    removeAlert,
    clearAlerts,
    addAlert,
    notificationPermission,
    requestNotificationPermission,
  } = useAlerts();
  const {
    preferences: soundPreferences,
    updatePreferences: updateSoundPreferences,
  } = useAlertSoundPreferences();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AlertStatusFilter>("all");
  const [targetFilter, setTargetFilter] = useState<AlertTargetFilter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const tt = (key: string, fallback: string, options?: Record<string, unknown>) =>
    t(key, { defaultValue: fallback, ...options });

  const filteredAlerts = useMemo(
    () => filterAlerts(alerts, query, statusFilter, targetFilter),
    [alerts, query, statusFilter, targetFilter],
  );
  const editingAlert = editingId ? alerts.find((alert) => alert.id === editingId) ?? null : null;
  const enabledAlertCount = alerts.filter((alert) => alert.enabled !== false).length;
  const pausedAlertCount = alerts.length - enabledAlertCount;

  const setAllAlertsEnabled = (enabled: boolean) => {
    let changed = 0;
    for (const alert of alerts) {
      if ((alert.enabled !== false) === enabled) continue;
      if (setAlertEnabled(alert.id, enabled)) changed += 1;
    }
    setFeedback({
      tone: "info",
      text: enabled
        ? tt("al.resumedCount", "Resumed {{count}} alerts.", { count: changed })
        : tt("al.pausedCount", "Paused {{count}} alerts.", { count: changed }),
    });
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

  const exportAlerts = () => {
    const result = serializeAlertDefinitions(alerts);
    if (!result.ok) {
      setFeedback({ tone: "error", text: result.errors.join(" ") });
      return;
    }
    const blob = new Blob([result.json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${sanitizeAlertsFileBaseName("tickharbor-alerts")}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setFeedback({
      tone: "success",
      text: tt("al.exported", "Exported {{count}} alert definitions.", { count: alerts.length }),
    });
    if (result.warnings.length > 0) {
      setFeedback({ tone: "info", text: result.warnings.join(" ") });
    }
  };

  const importAlerts = async (file: File) => {
    const fileError = validateAlertsImportFile(file);
    if (fileError) {
      setFeedback({ tone: "error", text: fileError });
      return;
    }
    const parsed = parseAlertsImport(await file.text());
    if (!parsed.ok) {
      setFeedback({ tone: "error", text: parsed.errors.join(" ") });
      return;
    }
    let added = 0;
    let rejected = 0;
    for (const definition of parsed.alerts) {
      const id = addAlert(
        definition.price,
        definition.condition,
        definition.message,
        definition.extendData,
        definition.target,
        {
          frequency: definition.frequency,
          evaluation: definition.evaluation,
          expiresAt: definition.expiresAt,
          enabled: definition.enabled,
          comparison: definition.comparison,
          channel: definition.channel,
        },
      );
      if (id) added += 1;
      else rejected += 1;
    }
    setFeedback({
      tone: rejected > 0 ? "error" : "success",
      text:
        rejected > 0
          ? tt("al.importedPartial", "Imported {{added}} alerts; {{rejected}} were rejected.", { added, rejected })
          : tt("al.imported", "Imported {{count}} alert definitions.", { count: added }),
    });
  };

  const runNotificationTest = async () => {
    let permission = notificationPermission;
    if (permission === "default") permission = await requestNotificationPermission();
    const shown =
      permission === "granted" &&
      testAlertNotification(
        tt("al.testNotificationTitle", "TickHarbor alert test"),
        tt("al.testNotificationBody", "Notifications are working for browser-local alerts."),
      );
    setFeedback({
      tone: shown ? "success" : "error",
      text: shown
        ? tt("al.testNotificationSent", "Test notification sent.")
        : tt("al.testNotificationFailed", "Notification test unavailable; sound and in-app history still work."),
    });
  };

  return (
    <div className="space-y-2">
      <div className="rounded-md border border-info/30 bg-info/10 px-3 py-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{tt("al.localOnlyTitle", "Browser-local alerts")}</span>
        {" — "}
        {tt(
          "al.localOnlyDesc",
          "Definitions are stored locally in this browser and evaluated only while this tab is open. There are no server-side alerts or webhooks without a backend.",
        )}
      </div>

      <AlertEditor
        editingAlert={editingAlert}
        initialPrice={initialPrice}
        onCancelEdit={() => setEditingId(null)}
        onSaved={() => {
          setEditingId(null);
          setFeedback({ tone: "success", text: tt("al.saved", "Alert saved.") });
        }}
      />

      <div className="grid gap-2 rounded-md border border-border bg-muted/20 px-2 py-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto] lg:items-center">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tt("al.searchPh", "Search alerts…")}
            aria-label={tt("al.searchPh", "Search alerts…")}
            className="h-8 pl-7 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as AlertStatusFilter)}
          aria-label={tt("al.filterStatus", "Filter by status")}
          className={filterSelectClass}
        >
          <option value="all" className="bg-popover">{tt("al.allStatuses", "All statuses")}</option>
          <option value="active" className="bg-popover">{tt("al.active", "Active")}</option>
          <option value="triggered" className="bg-popover">{tt("al.triggered", "Triggered")}</option>
          <option value="disabled" className="bg-popover">{tt("al.disabled", "Disabled")}</option>
          <option value="expired" className="bg-popover">{tt("al.expired", "Expired")}</option>
        </select>
        <select
          value={targetFilter}
          onChange={(event) => setTargetFilter(event.target.value as AlertTargetFilter)}
          aria-label={tt("al.filterTarget", "Filter by target")}
          className={filterSelectClass}
        >
          <option value="all" className="bg-popover">{tt("al.allTargets", "All targets")}</option>
          <option value="price" className="bg-popover">{tt("al.targetPrice", "Price")}</option>
          <option value="indicator" className="bg-popover">{tt("al.targetIndicator", "Indicator")}</option>
          <option value="drawing" className="bg-popover">{tt("al.targetDrawing", "Drawing line")}</option>
          <option value="percent_move" className="bg-popover">{tt("al.targetPercentMove", "Candle move %")}</option>
          <option value="volume" className="bg-popover">{tt("al.targetVolume", "Candle volume")}</option>
        </select>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="outline" size="xs" onClick={exportAlerts} disabled={alerts.length === 0}>
            <Download className="size-3" /> {tt("al.export", "Export")}
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => fileInputRef.current?.click()}>
            <Upload className="size-3" /> {tt("al.import", "Import")}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label={tt("al.importFile", "Import alerts JSON file")}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importAlerts(file);
            }}
          />
        </div>
      </div>

      <div className="space-y-2 rounded-md border border-border px-2 py-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">{permissionText}</p>
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" size="xs" onClick={() => void runNotificationTest()}>
              <BellRing className="size-3" /> {tt("al.testNotification", "Test notification")}
            </Button>
            {notificationPermission === "default" && (
              <Button type="button" variant="outline" size="xs" onClick={() => void requestNotificationPermission()}>
                {tt("al.enableNotifications", "Enable")}
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-border/60 pt-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <label className="flex items-center gap-2">
              <Switch
                size="sm"
                checked={soundPreferences.enabled}
                onCheckedChange={(enabled) => updateSoundPreferences({ enabled })}
                aria-label={tt("al.soundEnabled", "Alert sound")}
              />
              {tt("al.soundEnabled", "Alert sound")}
            </label>
            <label className="flex items-center gap-1.5">
              {tt("al.soundPreset", "Sound")}
              <select
                value={soundPreferences.preset}
                onChange={(event) => updateSoundPreferences({ preset: event.target.value as AlertSoundPreset })}
                aria-label={tt("al.soundPreset", "Sound")}
                className={filterSelectClass}
                disabled={!soundPreferences.enabled}
              >
                <option value="beep" className="bg-popover">{tt("al.soundBeep", "Beep")}</option>
                <option value="chime" className="bg-popover">{tt("al.soundChime", "Chime")}</option>
                <option value="pulse" className="bg-popover">{tt("al.soundPulse", "Pulse")}</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              {tt("al.soundVolume", "Volume")}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(soundPreferences.volume * 100)}
                onChange={(event) => updateSoundPreferences({ volume: Number(event.target.value) / 100 })}
                aria-label={tt("al.soundVolume", "Volume")}
                className="h-1.5 w-24 accent-primary disabled:opacity-50"
                disabled={!soundPreferences.enabled}
              />
              <span className="w-8 tabular-nums">{Math.round(soundPreferences.volume * 100)}%</span>
            </label>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              playAlertSound(soundPreferences);
              setFeedback({
                tone: "info",
                text: soundPreferences.enabled
                  ? tt("al.testSoundPlayed", "Test sound requested.")
                  : tt("al.testSoundMuted", "Alert sound is currently muted; no sound was played."),
              });
            }}
          >
            <Volume2 className="size-3" /> {tt("al.testSound", "Test sound")}
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start justify-between gap-2 rounded-md border px-2 py-1.5 text-xs",
            feedback.tone === "error" && "border-destructive/40 bg-destructive/10 text-destructive",
            feedback.tone === "success" && "border-bull/30 bg-bull/10 text-foreground",
            feedback.tone === "info" && "border-border bg-muted/30 text-muted-foreground",
          )}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            onClick={() => setFeedback(null)}
            aria-label={tt("al.dismiss", "Dismiss")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {tt("al.countSummary", "{{shown}} of {{total}} alerts", {
            shown: filteredAlerts.length,
            total: alerts.length,
          })}
        </span>
        {alerts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setAllAlertsEnabled(false)}
              disabled={enabledAlertCount === 0}
            >
              <Pause className="size-3" /> {tt("al.pauseAll", "Pause all")}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setAllAlertsEnabled(true)}
              disabled={pausedAlertCount === 0}
            >
              <Play className="size-3" /> {tt("al.resumeAll", "Resume all")}
            </Button>
            <Button variant="ghost" size="xs" onClick={clearAlerts}>
              {tt("al.clearAll", "Clear all")}
            </Button>
          </div>
        )}
      </div>

      <ScrollArea className="max-h-[52vh] rounded-md border border-border">
        {alerts.length === 0 ? (
          <div className="px-3 py-10 text-center text-sm text-muted-foreground">
            {tt("al.empty", "No alerts")}
          </div>
        ) : filteredAlerts.length === 0 ? (
          <div className="px-3 py-10 text-center text-sm text-muted-foreground">
            {tt("al.noMatches", "No alerts match the current search or filters.")}
          </div>
        ) : (
          <AlertList
            alerts={filteredAlerts}
            onEdit={setEditingId}
            onToggle={setAlertEnabled}
            onReset={resetAlert}
            onDelete={removeAlert}
          />
        )}
      </ScrollArea>
    </div>
  );
}
