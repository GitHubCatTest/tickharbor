import { describe, expect, it } from "vitest";
import {
  MAX_TERMINAL_PERIOD_SPAN,
  createTerminalPeriod,
  formatTerminalPeriodLabel,
  normalizeTerminalPeriod,
  parseTerminalPeriodLabel,
} from "./periods";

describe("terminal period utilities", () => {
  it("formats canonical compact labels", () => {
    expect(formatTerminalPeriodLabel(7, "minute")).toBe("7m");
    expect(formatTerminalPeriodLabel(2, "hour")).toBe("2H");
    expect(formatTerminalPeriodLabel(3, "day")).toBe("3D");
    expect(formatTerminalPeriodLabel(2, "week")).toBe("2W");
    expect(formatTerminalPeriodLabel(3, "month")).toBe("3M");
    expect(formatTerminalPeriodLabel(2, "year")).toBe("2Y");
  });

  it("parses standard and custom interval labels without minute/month ambiguity", () => {
    expect(parseTerminalPeriodLabel("15m")).toEqual({ span: 15, type: "minute", label: "15m" });
    expect(parseTerminalPeriodLabel("7m")).toEqual({ span: 7, type: "minute", label: "7m" });
    expect(parseTerminalPeriodLabel("2h")).toEqual({ span: 2, type: "hour", label: "2H" });
    expect(parseTerminalPeriodLabel("2H")).toEqual({ span: 2, type: "hour", label: "2H" });
    expect(parseTerminalPeriodLabel("3d")).toEqual({ span: 3, type: "day", label: "3D" });
    expect(parseTerminalPeriodLabel("2W")).toEqual({ span: 2, type: "week", label: "2W" });
    expect(parseTerminalPeriodLabel("3M")).toEqual({ span: 3, type: "month", label: "3M" });
    expect(parseTerminalPeriodLabel("2Y")).toEqual({ span: 2, type: "year", label: "2Y" });
  });

  it("rejects malformed and unsafe period labels", () => {
    for (const label of ["", "m", "1.5m", "0m", "-1m", "1MS", "1Q", "10000m", null, 15]) {
      expect(parseTerminalPeriodLabel(label), String(label)).toBeNull();
    }
  });

  it("creates and normalizes canonical period objects", () => {
    expect(createTerminalPeriod(5, "minute")).toEqual({ span: 5, type: "minute", label: "5m" });
    expect(createTerminalPeriod(MAX_TERMINAL_PERIOD_SPAN + 1, "minute")).toBeNull();
    expect(normalizeTerminalPeriod({ span: 3, type: "month", label: "corrupt" })).toEqual({
      span: 3,
      type: "month",
      label: "3M",
    });
    expect(normalizeTerminalPeriod({ label: "2W" })).toEqual({ span: 2, type: "week", label: "2W" });
    expect(normalizeTerminalPeriod({ span: 1.5, type: "minute" })).toBeNull();
  });
});
