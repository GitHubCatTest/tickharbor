import { describe, expect, it } from "vitest";
import {
  getHorizontalOverflowEdges,
  selectQuickPeriods,
} from "./toolbar-model";

describe("getHorizontalOverflowEdges", () => {
  it("hides both overflow affordances when content fits", () => {
    expect(getHorizontalOverflowEdges(0, 320, 320)).toEqual({
      start: false,
      end: false,
    });
    expect(getHorizontalOverflowEdges(0, 320, 319)).toEqual({
      start: false,
      end: false,
    });
  });

  it("shows only the end affordance at the start of overflow content", () => {
    expect(getHorizontalOverflowEdges(0, 320, 640)).toEqual({
      start: false,
      end: true,
    });
  });

  it("shows both affordances in the middle and only start at the end", () => {
    expect(getHorizontalOverflowEdges(120, 320, 640)).toEqual({
      start: true,
      end: true,
    });
    expect(getHorizontalOverflowEdges(320, 320, 640)).toEqual({
      start: true,
      end: false,
    });
  });

  it("tolerates fractional scroll positions", () => {
    expect(getHorizontalOverflowEdges(0.5, 320, 640).start).toBe(false);
    expect(getHorizontalOverflowEdges(319.5, 320, 640).end).toBe(false);
  });
});

describe("selectQuickPeriods", () => {
  const periods = [
    { label: "1m" },
    { label: "5m" },
    { label: "15m" },
    { label: "1H" },
    { label: "2H" },
    { label: "4H" },
    { label: "D" },
    { label: "W" },
  ];

  it("keeps the complete list when it already fits", () => {
    expect(selectQuickPeriods(periods.slice(0, 4))).toEqual(periods.slice(0, 4));
  });

  it("prefers common trading intervals while preserving configured order", () => {
    expect(selectQuickPeriods(periods).map((period) => period.label)).toEqual([
      "1m",
      "5m",
      "15m",
      "1H",
      "4H",
      "D",
    ]);
  });

  it("fills remaining slots with custom periods", () => {
    const custom = [
      { label: "3m" },
      { label: "5m" },
      { label: "30m" },
      { label: "1H" },
      { label: "D" },
      { label: "W" },
      { label: "M" },
    ];
    expect(selectQuickPeriods(custom).map((period) => period.label)).toEqual([
      "3m",
      "5m",
      "30m",
      "1H",
      "D",
      "W",
    ]);
  });

  it("respects smaller and zero limits", () => {
    expect(selectQuickPeriods(periods, 3).map((period) => period.label)).toEqual([
      "1m",
      "5m",
      "15m",
    ]);
    expect(selectQuickPeriods(periods, 0)).toEqual([]);
  });
});
