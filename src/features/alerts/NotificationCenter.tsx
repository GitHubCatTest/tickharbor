import { useMemo, useState } from "react";
import { BellRing, Check, CheckCheck, Eraser, Search, Trash2, Volume2 } from "lucide-react";
import { useAlertNotifications, useAlerts } from "@/core/headless";
import { getAlertStatus, type AlertStatus } from "@/core/headless/provider/featureTypes";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { testAlertNotification } from "@/features/chart/components/AlertSound";
import { formatAlertTriggerTime } from "./alertPresentation";

function formatCompactValue(value: number): string {
  return Intl.NumberFormat("en-US", {
    notation: Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: Math.abs(value) >= 1 ? 4 : 8,
  }).format(value);
}

type NotificationKindFilter = "all" | "trigger" | "test";
type NotificationReadFilter = "all" | "unread" | "read";
type NotificationAlertStatusFilter = "all" | AlertStatus | "orphaned";

const filterSelectClass =
  "h-7 rounded-md border border-input bg-transparent px-1.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * Aggregated in-app alert notification center. Entries are owned and persisted
 * by the chart provider, so this panel can unmount without losing trigger
 * history and deleting an alert does not erase evidence of its firings.
 */
export function NotificationCenter() {
  const { t } = useChartT();
  const {
    notifications,
    clearNotifications,
    removeNotification,
    setNotificationRead,
    markAllNotificationsRead,
    addTestNotification,
  } = useAlertNotifications();
  const { alerts } = useAlerts();
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<NotificationKindFilter>("all");
  const [readFilter, setReadFilter] = useState<NotificationReadFilter>("all");
  const [alertStatusFilter, setAlertStatusFilter] = useState<NotificationAlertStatusFilter>("all");
  const tt = (key: string, fallback: string, options?: Record<string, unknown>) =>
    t(key, { defaultValue: fallback, ...options });

  const alertStatusById = useMemo(
    () => new Map(alerts.map((alert) => [alert.id, getAlertStatus(alert)] as const)),
    [alerts],
  );
  const filteredNotifications = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return notifications.filter((entry) => {
      if (kindFilter !== "all" && entry.kind !== kindFilter) return false;
      if (readFilter === "read" && entry.readAt === undefined) return false;
      if (readFilter === "unread" && entry.readAt !== undefined) return false;
      if (alertStatusFilter !== "all") {
        // Source-status filtering is meaningful only for real trigger entries.
        // Explicit test entries have no source alert, so they are neither
        // active/paused nor "orphaned" in the alert-lifecycle sense.
        if (entry.kind !== "trigger" || !entry.alertId) return false;
        const status = alertStatusById.get(entry.alertId);
        if (alertStatusFilter === "orphaned") {
          if (status !== undefined) return false;
        } else if (status !== alertStatusFilter) {
          return false;
        }
      }
      if (!normalizedQuery) return true;
      return [
        entry.title,
        entry.message,
        entry.alertId ?? "",
        entry.value !== undefined ? String(entry.value) : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [notifications, query, kindFilter, readFilter, alertStatusFilter, alertStatusById]);
  const unreadCount = notifications.reduce(
    (count, entry) => count + (entry.readAt === undefined ? 1 : 0),
    0,
  );

  const runTest = () => {
    const title = tt("nc.testTitle", "TickHarbor notification test");
    const message = tt("nc.testBody", "In-app alert notifications are working.");
    addTestNotification(title, message);
    // Also exercise the browser notification path when permission already
    // exists. The in-app entry above is the deterministic fallback and is not
    // dependent on a permission prompt or browser support.
    testAlertNotification(title, message);
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-card" aria-label={tt("nc.title", "Notifications")}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <BellRing className="size-3.5 shrink-0 text-primary" />
          <h2 className="truncate text-xs font-medium">{tt("nc.title", "Notifications")}</h2>
          <Badge variant="secondary" className="px-1 py-0 text-[10px]">
            {unreadCount > 0 ? `${unreadCount}/${notifications.length}` : notifications.length}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={markAllNotificationsRead}
            disabled={unreadCount === 0}
            aria-label={tt("nc.markAllRead", "Mark all read")}
          >
            <CheckCheck className="size-3" /> {tt("nc.markAllRead", "Read all")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={runTest}
            aria-label={tt("nc.test", "Test notification")}
          >
            <Volume2 className="size-3" /> {tt("nc.test", "Test")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={clearNotifications}
            disabled={notifications.length === 0}
            aria-label={tt("nc.clear", "Clear notifications")}
          >
            <Eraser className="size-3" /> {tt("nc.clear", "Clear")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-1.5 border-b border-border px-2 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tt("nc.searchPh", "Search notifications…")}
            aria-label={tt("nc.searchPh", "Search notifications…")}
            className="h-7 pl-6 text-[11px]"
          />
        </div>
        <select
          value={kindFilter}
          onChange={(event) => setKindFilter(event.target.value as NotificationKindFilter)}
          aria-label={tt("nc.filterKind", "Filter by type")}
          className={filterSelectClass}
        >
          <option value="all" className="bg-popover">{tt("nc.allKinds", "All types")}</option>
          <option value="trigger" className="bg-popover">{tt("nc.triggerBadge", "alert")}</option>
          <option value="test" className="bg-popover">{tt("nc.testBadge", "test")}</option>
        </select>
        <select
          value={readFilter}
          onChange={(event) => setReadFilter(event.target.value as NotificationReadFilter)}
          aria-label={tt("nc.filterRead", "Filter by read state")}
          className={filterSelectClass}
        >
          <option value="all" className="bg-popover">{tt("nc.allReadStates", "All states")}</option>
          <option value="unread" className="bg-popover">{tt("nc.unread", "Unread")}</option>
          <option value="read" className="bg-popover">{tt("nc.read", "Read")}</option>
        </select>
        <select
          value={alertStatusFilter}
          onChange={(event) => setAlertStatusFilter(event.target.value as NotificationAlertStatusFilter)}
          aria-label={tt("nc.filterAlertStatus", "Filter by alert status")}
          className={filterSelectClass}
        >
          <option value="all" className="bg-popover">{tt("nc.allAlertStatuses", "All alerts")}</option>
          <option value="active" className="bg-popover">{tt("nc.activeAlerts", "Active alerts")}</option>
          <option value="triggered" className="bg-popover">{tt("nc.triggeredAlerts", "Triggered alerts")}</option>
          <option value="disabled" className="bg-popover">{tt("nc.disabledAlerts", "Paused alerts")}</option>
          <option value="expired" className="bg-popover">{tt("nc.expiredAlerts", "Expired alerts")}</option>
          <option value="orphaned" className="bg-popover">{tt("nc.orphanedAlerts", "Deleted alerts")}</option>
        </select>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {notifications.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">
            {tt("nc.empty", "No alert notifications yet.")}
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">
            {tt("nc.noMatches", "No notifications match the current search or filters.")}
          </div>
        ) : (
          <ol
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label={tt("nc.liveLog", "Alert notification log")}
            className="divide-y divide-border/60"
          >
            {filteredNotifications.map((entry) => (
              <li key={entry.id} className={cn("px-2 py-1.5", entry.readAt === undefined && "bg-info/5")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          entry.readAt === undefined ? "bg-info" : "bg-transparent",
                        )}
                        aria-hidden="true"
                      />
                      <span className={cn(
                        "truncate text-xs text-foreground",
                        entry.readAt === undefined ? "font-semibold" : "font-medium text-foreground/85",
                      )}>
                        {entry.title}
                      </span>
                      <Badge
                        variant={entry.kind === "test" ? "outline" : "info"}
                        className="px-1 py-0 text-[9px]"
                      >
                        {entry.kind === "test"
                          ? tt("nc.testBadge", "test")
                          : tt("nc.triggerBadge", "alert")}
                      </Badge>
                    </div>
                    {entry.message ? (
                      <p className="mt-0.5 break-words text-[11px] leading-snug text-foreground/85">
                        {entry.message}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[11px] italic text-muted-foreground">
                        {tt("nc.noMessage", "No message")}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-start gap-0.5">
                    <time
                      dateTime={new Date(entry.timestamp).toISOString()}
                      className="pt-0.5 text-[10px] tabular-nums text-muted-foreground"
                    >
                      {formatAlertTriggerTime(entry.timestamp)}
                    </time>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setNotificationRead(entry.id, entry.readAt === undefined)}
                      aria-label={entry.readAt === undefined
                        ? tt("nc.markRead", "Mark read")
                        : tt("nc.markUnread", "Mark unread")}
                    >
                      <Check className={cn("size-3", entry.readAt !== undefined && "text-primary")} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => removeNotification(entry.id)}
                      aria-label={tt("nc.remove", "Remove notification")}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
                {(entry.value !== undefined || entry.direction || entry.barTimestamp !== undefined) && (
                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-muted-foreground">
                    {entry.value !== undefined && (
                      <span className="font-mono tabular-nums">
                        {tt("nc.value", "value")} {formatCompactValue(entry.value)}
                      </span>
                    )}
                    {entry.direction && <span>{entry.direction}</span>}
                    {entry.barTimestamp !== undefined && (
                      <span>
                        {tt("nc.bar", "bar")} {formatAlertTriggerTime(entry.barTimestamp)}
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </ScrollArea>
    </section>
  );
}
