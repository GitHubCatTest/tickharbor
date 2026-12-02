import { useEffect, useMemo, useState } from "react";
import type { Period } from "@/core/klinechart";
import {
  formatCountdownDuration,
  getBarCloseCountdown,
  type BarCloseCountdown,
} from "@/features/chart/lib/bar-close";

export interface UseBarCloseCountdownResult extends BarCloseCountdown {
  formatted: string;
  now: number;
}

export function useBarCloseCountdown(period: Period): UseBarCloseCountdownResult {
  const [now, setNow] = useState(() => Date.now());
  const periodKey = `${period.type}:${period.span}`;

  useEffect(() => {
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [periodKey]);

  return useMemo(() => {
    const countdown = getBarCloseCountdown(period, now);
    return {
      ...countdown,
      formatted: formatCountdownDuration(countdown.remainingMs),
      now,
    };
  }, [period, now]);
}
