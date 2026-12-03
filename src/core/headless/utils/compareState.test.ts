import { describe, expect, it } from "vitest";
import {
  compareSeriesEntriesFromSymbols,
  compareSeriesSnapshotMatches,
  createCompareSeriesSnapshot,
  normalizeCompareSeriesEntries,
  normalizeCompareSeriesSnapshot,
} from "./compareState";
import { DEFAULT_PERIODS } from "../data/periods";

const period = DEFAULT_PERIODS.find((entry) => entry.label === "15m")!;
const snapshotInput = {
  version: 1,
  symbol: { ticker: "btcusdt", source: "BINANCE" },
  period: { span: 15, type: "minute", label: "15m" },
  series: [
    { ticker: "ethusdt", source: "BINANCE", color: "#fff", visible: true },
    { ticker: "solusdt", color: "#000", visible: false },
  ],
};

describe("compare series durable state", () => {
  it("canonicalizes source-aware entries while preserving order and visibility", () => {
    expect(normalizeCompareSeriesEntries(snapshotInput.series)).toEqual([
      { ticker: "ETHUSDT", source: "binance", color: "#fff", visible: true },
      { ticker: "SOLUSDT", color: "#000", visible: false },
    ]);
  });

  it("rejects malformed entries, unknown keys and duplicate source-aware keys wholesale", () => {
    expect(normalizeCompareSeriesEntries([{ ticker: "ETH", color: "#fff", visible: true, anchor: 1 }])).toBeNull();
    expect(normalizeCompareSeriesEntries([{ ticker: "", color: "#fff", visible: true }])).toBeNull();
    expect(
      normalizeCompareSeriesEntries([
        { ticker: "ETH", source: "binance", color: "#fff", visible: true },
        { ticker: "eth", source: "BINANCE", color: "#000", visible: false },
      ]),
    ).toBeNull();
  });

  it("distinguishes the same ticker pinned to different sources", () => {
    expect(
      normalizeCompareSeriesEntries([
        { ticker: "ETH", source: "binance", color: "#fff", visible: true },
        { ticker: "ETH", source: "bybit", color: "#000", visible: true },
      ]),
    ).toHaveLength(2);
  });

  it("validates context-bound snapshots and matches exact symbol/period context", () => {
    const snapshot = normalizeCompareSeriesSnapshot(snapshotInput);
    expect(snapshot?.symbol).toEqual({ ticker: "BTCUSDT", source: "binance" });
    expect(snapshot?.series[0]).toEqual({
      ticker: "ETHUSDT",
      source: "binance",
      color: "#fff",
      visible: true,
    });
    expect(snapshot && compareSeriesSnapshotMatches(snapshot, { ticker: "BTCUSDT", source: "binance" }, period)).toBe(true);
    expect(snapshot && compareSeriesSnapshotMatches(snapshot, { ticker: "BTCUSDT", source: "bybit" }, period)).toBe(false);
    expect(snapshot && compareSeriesSnapshotMatches(snapshot, { ticker: "BTCUSDT", source: "binance" }, DEFAULT_PERIODS[0])).toBe(false);
  });

  it("rejects snapshots carrying runtime plumbing", () => {
    expect(normalizeCompareSeriesSnapshot({ ...snapshotInput, anchors: {} })).toBeNull();
    expect(
      normalizeCompareSeriesEntries([
        { ticker: "ETH", color: "#fff", visible: true, value: 123, close: 100 },
      ]),
    ).toBeNull();
  });

  it("creates canonical snapshots from declarative symbol state only", () => {
    const entries = compareSeriesEntriesFromSymbols([
      { key: "ETH@binance", ticker: "ETH", source: "binance", basePrice: 10, color: "#fff", visible: true },
    ]);
    const snapshot = createCompareSeriesSnapshot({ ticker: "btc", source: "BINANCE" }, period, entries);
    expect(snapshot).toEqual({
      version: 1,
      symbol: { ticker: "BTC", source: "binance" },
      period: { span: 15, type: "minute", label: "15m" },
      series: [{ ticker: "ETH", source: "binance", color: "#fff", visible: true }],
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/basePrice|anchor|compareMap|subscription|value/);
  });
});
