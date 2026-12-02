import { resolveExportTimezone } from "@/core/headless/utils/chartDataExport";

export interface StatusClockParts {
  time: string;
  zone: string;
  resolvedTimeZone: string;
}

/** Format the status-bar clock in the chart timezone using the active UI locale. */
export function formatStatusClock(
  date: Date,
  timeZone: string | undefined,
  locale: string | undefined,
): StatusClockParts {
  const resolvedTimeZone = resolveExportTimezone(timeZone);
  try {
    const time = new Intl.DateTimeFormat(locale || undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZone: resolvedTimeZone,
    }).format(date);
    const zone = new Intl.DateTimeFormat(locale || undefined, {
      year: "numeric",
      timeZone: resolvedTimeZone,
      timeZoneName: "short",
    })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value;
    return { time, zone: zone || resolvedTimeZone, resolvedTimeZone };
  } catch {
    return {
      time: date.toISOString().slice(11, 19),
      zone: "UTC",
      resolvedTimeZone: "Etc/UTC",
    };
  }
}
