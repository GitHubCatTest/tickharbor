import { describe, expect, it } from "vitest";
import { formatStatusClock } from "./status-clock";

const instant = new Date("2026-01-15T12:00:00.000Z");

describe("formatStatusClock", () => {
  it("formats the time in the selected chart timezone", () => {
    const result = formatStatusClock(instant, "Asia/Shanghai", "en-US");
    expect(result.time).toBe("20:00:00");
    expect(result.zone).toMatch(/^(GMT|UTC)\+8(?::00)?$/);
    expect(result.resolvedTimeZone).toBe("Asia/Shanghai");
  });

  it("uses the requested locale rather than a hardcoded clock locale", () => {
    const result = formatStatusClock(instant, "America/New_York", "en-US");
    expect(result.time).toBe("07:00:00");
    expect(result.zone).toBe("EST");
  });

  it("falls back to UTC for invalid timezone names", () => {
    const result = formatStatusClock(instant, "not/a-zone", "en-US");
    expect(result.time).toBe("12:00:00");
    expect(result.zone).toMatch(/^(UTC|GMT)$/);
    expect(result.resolvedTimeZone).toBe("Etc/UTC");
  });
});
