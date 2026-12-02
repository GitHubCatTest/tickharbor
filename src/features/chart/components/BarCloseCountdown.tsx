import type { Period } from "@/core/klinechart";
import { useBarCloseCountdown } from "@/features/chart/hooks/use-bar-close-countdown";
import { useChartT } from "@/features/chart/hooks/use-chart-t";

interface BarCloseCountdownProps {
  period: Period;
  timeZone?: string;
}

export function BarCloseCountdown({ period, timeZone }: BarCloseCountdownProps) {
  const { t, i18n } = useChartT();
  const countdown = useBarCloseCountdown(period);

  let targetText = new Date(countdown.targetTimestamp).toISOString();
  try {
    targetText = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(countdown.targetTimestamp);
  } catch {
    targetText = new Date(countdown.targetTimestamp).toISOString();
  }

  return (
    <span
      role="timer"
      aria-live="off"
      aria-label={t("countdown.aria", { time: countdown.formatted })}
      title={t("countdown.target", { time: targetText })}
      className="flex shrink-0 items-center gap-1 whitespace-nowrap"
    >
      <span className="text-muted-foreground/80 max-lg:hidden">{t("countdown.label")}</span>
      <span className="font-mono tabular-nums text-foreground">{countdown.formatted}</span>
    </span>
  );
}
