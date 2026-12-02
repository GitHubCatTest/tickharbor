import { BellRing, Eraser, Volume2 } from "lucide-react";
import { useAlertNotifications } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { testAlertNotification } from "@/features/chart/components/AlertSound";
import { formatAlertTriggerTime } from "./alertPresentation";

function formatCompactValue(value: number): string {
  return Intl.NumberFormat("en-US", {
    notation: Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: Math.abs(value) >= 1 ? 4 : 8,
  }).format(value);
}

/**
 * Aggregated in-app alert notification center. Entries are owned and persisted
 * by the chart provider, so this panel can unmount without losing trigger
 * history and deleting an alert does not erase evidence of its firings.
 */
export function NotificationCenter() {
  const { t } = useChartT();
  const { notifications, clearNotifications, addTestNotification } = useAlertNotifications();
  const tt = (key: string, fallback: string, options?: Record<string, unknown>) =>
    t(key, { defaultValue: fallback, ...options });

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
            {notifications.length}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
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

      <ScrollArea className="min-h-0 flex-1">
        {notifications.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">
            {tt("nc.empty", "No alert notifications yet.")}
          </div>
        ) : (
          <ol
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label={tt("nc.liveLog", "Alert notification log")}
            className="divide-y divide-border/60"
          >
            {notifications.map((entry) => (
              <li key={entry.id} className="px-2 py-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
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
                  <time
                    dateTime={new Date(entry.timestamp).toISOString()}
                    className="shrink-0 text-[10px] tabular-nums text-muted-foreground"
                  >
                    {formatAlertTriggerTime(entry.timestamp)}
                  </time>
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
