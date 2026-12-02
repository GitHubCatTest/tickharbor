import { describe, expect, it } from "vitest";
import {
  formatCountdownDuration,
  getBarCloseCountdown,
  getBarCloseTimestamp,
  getNextPeriodBoundary,
  getPeriodDurationMs,
  isBarClosedAt,
} from "./bar-close";

describe("bar-close period calculations", () => {
  it("calculates fixed minute boundaries and countdown intervals", () => {
    const period = { span: 5, type: "minute" as const };
    const now = Date.UTC(2026, 0, 2, 10, 7, 30);
    const target = Date.UTC(2026, 0, 2, 10, 10, 0);

    expect(getNextPeriodBoundary(period, now)).toBe(target);
    expect(getBarCloseCountdown(period, now)).toEqual({
      targetTimestamp: target,
      remainingMs: 150_000,
      intervalMs: 300_000,
    });
  });

  it("uses the next exact boundary when now is already on a boundary", () => {
    const period = { span: 1, type: "hour" as const };
    const now = Date.UTC(2026, 0, 2, 10, 0, 0);

    expect(getNextPeriodBoundary(period, now)).toBe(Date.UTC(2026, 0, 2, 11, 0, 0));
  });

  it("calculates weekly boundaries from Monday 00:00 UTC", () => {
    const period = { span: 1, type: "week" as const };
    const wednesday = Date.UTC(2026, 0, 7, 12, 0, 0);

    expect(getNextPeriodBoundary(period, wednesday)).toBe(Date.UTC(2026, 0, 12, 0, 0, 0));
  });

  it("aligns multi-week boundaries to a fixed Monday epoch", () => {
    const period = { span: 2, type: "week" as const };
    const firstWeek = Date.UTC(2026, 0, 7, 12, 0, 0);

    expect(getNextPeriodBoundary(period, firstWeek)).toBe(Date.UTC(2026, 0, 19, 0, 0, 0));
  });

  it("calculates monthly and yearly calendar boundaries", () => {
    expect(getNextPeriodBoundary({ span: 1, type: "month" }, Date.UTC(2026, 0, 15))).toBe(
      Date.UTC(2026, 1, 1),
    );
    expect(getNextPeriodBoundary({ span: 3, type: "month" }, Date.UTC(2026, 4, 15))).toBe(
      Date.UTC(2026, 6, 1),
    );
    expect(getNextPeriodBoundary({ span: 1, type: "year" }, Date.UTC(2026, 6, 1))).toBe(
      Date.UTC(2027, 0, 1),
    );
  });

  it("calculates variable month lengths at an anchor", () => {
    const jan31 = Date.UTC(2026, 0, 31);
    const feb28 = Date.UTC(2026, 1, 28);
    const month = { span: 1, type: "month" as const };

    expect(getBarCloseTimestamp(jan31, month)).toBe(feb28);
    expect(getPeriodDurationMs(month, jan31)).toBe(feb28 - jan31);
  });

  it("determines whether a source bar is closed", () => {
    const period = { span: 1, type: "minute" as const };

    expect(isBarClosedAt(0, period, 59_999)).toBe(false);
    expect(isBarClosedAt(0, period, 60_000)).toBe(true);
  });

  it("formats countdown durations compactly", () => {
    expect(formatCountdownDuration(59_000)).toBe("00:59");
    expect(formatCountdownDuration(61_000)).toBe("01:01");
    expect(formatCountdownDuration(3_723_000)).toBe("01:02:03");
    expect(formatCountdownDuration(2 * 86_400_000 + 3_723_000)).toBe("2d 01:02:03");
    expect(formatCountdownDuration(-1)).toBe("00:00");
  });

  it("rejects invalid periods", () => {
    expect(() => getNextPeriodBoundary({ span: 0, type: "minute" }, 0)).toThrow(/span/);
    expect(() => getNextPeriodBoundary({ span: 1.5, type: "minute" }, 0)).toThrow(/span/);
  });
});
