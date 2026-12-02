import { afterEach, describe, expect, it, vi } from "vitest";
import { SyntheticDataSource } from "./synthetic";
import type { SymbolInfo, TerminalPeriod } from "./types";

const period: TerminalPeriod = { span: 1, type: "hour", label: "1H" };
const symbol: SymbolInfo = {
  ticker: "SIM:TREND",
  pricePrecision: 2,
  volumePrecision: 2,
} as SymbolInfo;

afterEach(() => {
  vi.useRealTimers();
});

describe("SyntheticDataSource", () => {
  it("honors the inclusive-from/exclusive-to history window", async () => {
    const source = new SyntheticDataSource();
    const to = 1_800_000_000_000;
    const all = await source.getHistoryKLineData(symbol, period, 0, to);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((bar) => bar.timestamp < to)).toBe(true);
    expect([...all].sort((a, b) => a.timestamp - b.timestamp)).toEqual(all);

    const from = all[Math.floor(all.length / 2)].timestamp;
    const ranged = await source.getHistoryKLineData(symbol, period, from, to);
    expect(ranged.length).toBe(all.length - Math.floor(all.length / 2));
    expect(ranged[0].timestamp).toBe(from);
  });

  it("shares duplicate live streams and removes one listener per unsubscribe", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const source = new SyntheticDataSource();
    await source.getHistoryKLineData(symbol, period, 0, Date.now());

    const first = vi.fn();
    const second = vi.fn();
    source.subscribe(symbol, period, first);
    source.subscribe(symbol, period, second);

    vi.advanceTimersByTime(1_000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    // The contract cannot identify callbacks, so the LIFO consumer is removed.
    source.unsubscribe(symbol, period);
    vi.advanceTimersByTime(1_000);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(1);

    source.unsubscribe(symbol, period);
    vi.advanceTimersByTime(1_000);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
