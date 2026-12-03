import { describe, expect, it } from "vitest";
import {
  pickFixedBase,
  resolvePeriodTarget,
  UnsupportedPeriodError,
} from "./period-plan";
import type { TerminalPeriod } from "./types";

const p = (span: number, type: TerminalPeriod["type"]): TerminalPeriod => ({
  span,
  type,
  label: "",
});

describe("resolvePeriodTarget", () => {
  it("reduces minute/hour/day periods to fixed minute targets", () => {
    expect(resolvePeriodTarget(p(45, "minute"))).toEqual({ kind: "fixed", minutes: 45 });
    expect(resolvePeriodTarget(p(3, "hour"))).toEqual({ kind: "fixed", minutes: 180 });
    expect(resolvePeriodTarget(p(2, "day"))).toEqual({ kind: "fixed", minutes: 2880 });
  });

  it("reduces week/month/year spans to grouped calendar targets", () => {
    expect(resolvePeriodTarget(p(1, "week"))).toEqual({ kind: "week", step: 1 });
    expect(resolvePeriodTarget(p(2, "week"))).toEqual({ kind: "week", step: 2 });
    expect(resolvePeriodTarget(p(1, "month"))).toEqual({ kind: "month", step: 1 });
    expect(resolvePeriodTarget(p(3, "month"))).toEqual({ kind: "month", step: 3 });
    expect(resolvePeriodTarget(p(1, "year"))).toEqual({ kind: "year", step: 1 });
    expect(resolvePeriodTarget(p(2, "year"))).toEqual({ kind: "year", step: 2 });
  });

  it("rejects invalid spans instead of approximating them", () => {
    expect(() => resolvePeriodTarget(p(1.5, "minute"))).toThrow(UnsupportedPeriodError);
    expect(() => resolvePeriodTarget(p(0, "minute"))).toThrow(UnsupportedPeriodError);
    expect(() => resolvePeriodTarget(p(1.5, "week"))).toThrow(UnsupportedPeriodError);
    expect(() => resolvePeriodTarget(p(0, "month"))).toThrow(UnsupportedPeriodError);
  });
});

describe("pickFixedBase", () => {
  const grid = [1, 3, 5, 15, 30, 60, 240, 1440];

  it("uses the target itself when native (factor 1, no aggregation)", () => {
    expect(pickFixedBase(15, grid)).toEqual({ baseMinutes: 15, factor: 1 });
    expect(pickFixedBase(1440, grid)).toEqual({ baseMinutes: 1440, factor: 1 });
  });

  it("picks the largest native interval that evenly divides the target", () => {
    expect(pickFixedBase(10, grid)).toEqual({ baseMinutes: 5, factor: 2 });
    expect(pickFixedBase(45, grid)).toEqual({ baseMinutes: 15, factor: 3 });
    expect(pickFixedBase(480, grid)).toEqual({ baseMinutes: 240, factor: 2 });
    expect(pickFixedBase(2880, grid)).toEqual({ baseMinutes: 1440, factor: 2 });
  });

  it("never picks a base that straddles bucket boundaries", () => {
    // 240 does not divide 360, so a 6h target must fall back to 60 even though
    // 240 is closer: a 4h candle would straddle the 6h boundary.
    expect(pickFixedBase(360, grid)).toEqual({ baseMinutes: 60, factor: 6 });
  });

  it("builds prime/odd targets exactly from the 1-minute base", () => {
    expect(pickFixedBase(7, grid)).toEqual({ baseMinutes: 1, factor: 7 });
  });

  it("rejects non-integer targets rather than approximating them", () => {
    expect(() => pickFixedBase(2.5, grid)).toThrow();
    expect(() => pickFixedBase(0, grid)).toThrow();
  });
});
