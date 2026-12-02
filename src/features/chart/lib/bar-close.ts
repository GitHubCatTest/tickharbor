import type { Period } from "@/core/klinechart";

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

const FIXED_UNIT_MS: Partial<Record<Period["type"], number>> = {
  second: SECOND_MS,
  minute: MINUTE_MS,
  hour: HOUR_MS,
  day: DAY_MS,
  week: WEEK_MS,
};

export class PeriodValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeriodValidationError";
  }
}

export function assertValidPeriod(period: Period): void {
  if (!period || typeof period !== "object") {
    throw new PeriodValidationError("period must be an object");
  }
  if (!(period.type in FIXED_UNIT_MS) && period.type !== "month" && period.type !== "year") {
    throw new PeriodValidationError(`unsupported period type: ${String(period.type)}`);
  }
  if (!Number.isSafeInteger(period.span) || period.span <= 0) {
    throw new PeriodValidationError("period span must be a positive integer");
  }
}

function daysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addUtcMonths(timestamp: number, months: number): number {
  const date = new Date(timestamp);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const targetMonthSerial = year * 12 + month + months;
  const targetYear = Math.floor(targetMonthSerial / 12);
  const targetMonth = ((targetMonthSerial % 12) + 12) % 12;
  const targetDay = Math.min(date.getUTCDate(), daysInUtcMonth(targetYear, targetMonth));
  return Date.UTC(
    targetYear,
    targetMonth,
    targetDay,
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
}

function addSignedPeriod(timestamp: number, period: Period, sign: 1 | -1): number {
  assertValidPeriod(period);
  if (!Number.isFinite(timestamp)) {
    throw new PeriodValidationError("timestamp must be finite");
  }
  const fixedUnit = FIXED_UNIT_MS[period.type];
  if (fixedUnit !== undefined) {
    return timestamp + sign * fixedUnit * period.span;
  }
  const months = period.type === "month" ? period.span : period.span * 12;
  return addUtcMonths(timestamp, sign * months);
}

export function addPeriod(timestamp: number, period: Period): number {
  return addSignedPeriod(timestamp, period, 1);
}

export function subtractPeriod(timestamp: number, period: Period): number {
  return addSignedPeriod(timestamp, period, -1);
}

export function getPeriodDurationMs(period: Period, atTimestamp: number): number {
  return addPeriod(atTimestamp, period) - atTimestamp;
}

export function getBarCloseTimestamp(openTimestamp: number, period: Period): number {
  return addPeriod(openTimestamp, period);
}

export function isBarClosedAt(openTimestamp: number, period: Period, now: number): boolean {
  if (!Number.isFinite(now)) {
    throw new PeriodValidationError("now must be finite");
  }
  return getBarCloseTimestamp(openTimestamp, period) <= now;
}

function nextFixedBoundary(period: Period, now: number, intervalMs: number): number {
  return (Math.floor(now / intervalMs) + 1) * intervalMs;
}

function nextWeekBoundary(period: Period, now: number): number {
  const mondayEpoch = Date.UTC(1970, 0, 5);
  const interval = period.span * WEEK_MS;
  return (Math.floor((now - mondayEpoch) / interval) + 1) * interval + mondayEpoch;
}

function nextMonthBoundary(period: Period, now: number): number {
  const date = new Date(now);
  const monthSerial = date.getUTCFullYear() * 12 + date.getUTCMonth();
  const boundarySerial = (Math.floor(monthSerial / period.span) + 1) * period.span;
  const year = Math.floor(boundarySerial / 12);
  const month = ((boundarySerial % 12) + 12) % 12;
  return Date.UTC(year, month, 1);
}

function nextYearBoundary(period: Period, now: number): number {
  const year = new Date(now).getUTCFullYear();
  const boundaryYear = (Math.floor(year / period.span) + 1) * period.span;
  return Date.UTC(boundaryYear, 0, 1);
}

export function getNextPeriodBoundary(period: Period, now: number): number {
  assertValidPeriod(period);
  if (!Number.isFinite(now)) {
    throw new PeriodValidationError("now must be finite");
  }
  const fixedUnit = FIXED_UNIT_MS[period.type];
  if (fixedUnit !== undefined) {
    if (period.type === "week") return nextWeekBoundary(period, now);
    return nextFixedBoundary(period, now, fixedUnit * period.span);
  }
  return period.type === "month"
    ? nextMonthBoundary(period, now)
    : nextYearBoundary(period, now);
}

export interface BarCloseCountdown {
  targetTimestamp: number;
  remainingMs: number;
  intervalMs: number;
}

export function getBarCloseCountdown(period: Period, now: number): BarCloseCountdown {
  const targetTimestamp = getNextPeriodBoundary(period, now);
  return {
    targetTimestamp,
    remainingMs: Math.max(0, targetTimestamp - now),
    intervalMs: targetTimestamp - subtractPeriod(targetTimestamp, period),
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatCountdownDuration(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const hhmmss = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  if (days > 0) return `${days}d ${hhmmss}`;
  if (hours > 0) return hhmmss;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}
