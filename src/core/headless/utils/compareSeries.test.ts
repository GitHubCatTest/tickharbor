import { describe, expect, it } from "vitest";
import {
  buildCompareSeriesResults,
  compareDisplayName,
  comparePercentChange,
  compareSeriesKey,
  findCompareAnchor,
  isSelfComparison,
  normalizeCompareSource,
  normalizeCompareTicker,
  parseCompareInput,
  parseCompareSeriesKey,
  projectCompareClose,
} from "./compareSeries";

describe("compare series identity", () => {
  it("normalizes tickers and sources deterministically", () => {
    expect(normalizeCompareTicker("  ethusdt ")).toBe("ETHUSDT");
    expect(normalizeCompareTicker("")).toBe("");
    expect(normalizeCompareTicker(null)).toBe("");
    expect(normalizeCompareSource(" Binance ")).toBe("binance");
    expect(normalizeCompareSource("")).toBeUndefined();
    expect(normalizeCompareSource("   ")).toBeUndefined();
    expect(normalizeCompareSource(undefined)).toBeUndefined();
  });

  it("keeps bare-ticker keys backwards compatible and makes sources distinct", () => {
    expect(compareSeriesKey("ethusdt")).toBe("ETHUSDT");
    expect(compareSeriesKey("ETHUSDT", "binance")).toBe("ETHUSDT@binance");
    expect(compareSeriesKey("ETHUSDT", "bybit")).toBe("ETHUSDT@bybit");
    // Same ticker on different venues must never collide.
    expect(compareSeriesKey("ETHUSDT", "binance")).not.toBe(
      compareSeriesKey("ETHUSDT", "bybit"),
    );
    // …while the same source normalizes to the same key regardless of casing.
    expect(compareSeriesKey(" ethusdt ", " BINANCE ")).toBe("ETHUSDT@binance");
    // Malformed input never produces a usable key.
    expect(compareSeriesKey("")).toBe("");
    expect(compareSeriesKey("  ", "binance")).toBe("");
  });

  it("round-trips keys through the parser", () => {
    expect(parseCompareSeriesKey("ETHUSDT")).toEqual({ ticker: "ETHUSDT" });
    expect(parseCompareSeriesKey("ETHUSDT@binance")).toEqual({
      ticker: "ETHUSDT",
      source: "binance",
    });
  });

  it("parses free-form user input with @source or source: spellings", () => {
    expect(parseCompareInput("ethusdt")).toEqual({ ticker: "ETHUSDT" });
    expect(parseCompareInput("ethusdt@Bybit")).toEqual({
      ticker: "ETHUSDT",
      source: "bybit",
    });
    expect(parseCompareInput("binance:ethusdt")).toEqual({
      ticker: "ETHUSDT",
      source: "binance",
    });
    expect(parseCompareInput("   ")).toEqual({ ticker: "" });
  });

  it("builds display labels with the source tag only when present", () => {
    expect(compareDisplayName("ethusdt")).toBe("ETHUSDT");
    expect(compareDisplayName("ethusdt", "BYBIT")).toBe("ETHUSDT@bybit");
  });
});

describe("self-comparison guard", () => {
  it("rejects comparing the main symbol with itself on the same venue", () => {
    expect(isSelfComparison("BTCUSDT", "binance", "BTCUSDT", "binance")).toBe(true);
    expect(isSelfComparison("btcusdt", " BINANCE ", "BTCUSDT", "binance")).toBe(true);
  });

  it("rejects same-ticker comparisons when either side lacks a source tag", () => {
    // Untagged symbols route to the registry's first source — the same venue.
    expect(isSelfComparison("BTCUSDT", undefined, "BTCUSDT", "binance")).toBe(true);
    expect(isSelfComparison("BTCUSDT", "binance", "BTCUSDT", undefined)).toBe(true);
    expect(isSelfComparison("BTCUSDT", undefined, "BTCUSDT", undefined)).toBe(true);
  });

  it("allows the same ticker across two different venues", () => {
    expect(isSelfComparison("BTCUSDT", "bybit", "BTCUSDT", "binance")).toBe(false);
    expect(isSelfComparison("BTCUSDT", "binance", "BTCUSDT", "bybit")).toBe(false);
  });

  it("never blocks different tickers", () => {
    expect(isSelfComparison("ETHUSDT", "binance", "BTCUSDT", "binance")).toBe(false);
    expect(isSelfComparison("ETHUSDT", undefined, "BTCUSDT", undefined)).toBe(false);
    expect(isSelfComparison("", "binance", "BTCUSDT", "binance")).toBe(false);
  });
});

describe("compare anchor selection", () => {
  const mainBars = [
    { timestamp: 1000, close: 64000 },
    { timestamp: 2000, close: 64100 },
    { timestamp: 3000, close: 64200 },
  ];

  it("anchors at the first bar where both series have a valid close", () => {
    const compareMap = new Map([
      [2000, 3000],
      [3000, 3100],
    ]);
    expect(findCompareAnchor(mainBars, compareMap)).toEqual({
      timestamp: 2000,
      compareBase: 3000,
      mainBase: 64100,
    });
  });

  it("skips malformed compare prints instead of anchoring on them", () => {
    const compareMap = new Map<number, number>([
      [1000, Number.NaN],
      [2000, 0], // zero close cannot be a percent baseline
      [3000, 3000],
    ]);
    expect(findCompareAnchor(mainBars, compareMap)).toEqual({
      timestamp: 3000,
      compareBase: 3000,
      mainBase: 64200,
    });
  });

  it("skips bars whose main close is malformed", () => {
    const compareMap = new Map([
      [1000, 3000],
      [2000, 3010],
    ]);
    const brokenMain = [
      { timestamp: 1000, close: Number.NaN },
      { timestamp: 2000, close: 64100 },
    ];
    expect(findCompareAnchor(brokenMain, compareMap)?.timestamp).toBe(2000);
  });

  it("returns null when no shared valid bar exists", () => {
    expect(findCompareAnchor(mainBars, new Map())).toBeNull();
    expect(
      findCompareAnchor(mainBars, new Map([[9999, 3000]])),
    ).toBeNull();
    expect(findCompareAnchor([], new Map([[1000, 3000]]))).toBeNull();
  });
});

describe("percent conversion and projection", () => {
  it("computes signed percent change against the anchor baseline", () => {
    expect(comparePercentChange(3300, 3000)).toBeCloseTo(10);
    expect(comparePercentChange(2700, 3000)).toBeCloseTo(-10);
    expect(comparePercentChange(3000, 3000)).toBe(0);
  });

  it("rejects malformed percent inputs", () => {
    expect(comparePercentChange(Number.NaN, 3000)).toBeNull();
    expect(comparePercentChange(3300, 0)).toBeNull();
    expect(comparePercentChange(3300, Number.POSITIVE_INFINITY)).toBeNull();
    expect(comparePercentChange(null, 3000)).toBeNull();
    expect(comparePercentChange(undefined, 3000)).toBeNull();
  });

  it("projects compare closes onto the main price scale through the anchor", () => {
    // ETH 3000→3300 (+10%) over a BTC anchor of 64000 draws at 70400.
    expect(projectCompareClose(3300, 3000, 64000)).toBeCloseTo(70400);
    expect(projectCompareClose(3000, 3000, 64000)).toBeCloseTo(64000);
  });

  it("rejects malformed projection inputs", () => {
    expect(projectCompareClose(Number.NaN, 3000, 64000)).toBeNull();
    expect(projectCompareClose(3300, 0, 64000)).toBeNull();
    expect(projectCompareClose(3300, 3000, Number.NaN)).toBeNull();
  });
});

describe("compare series construction", () => {
  const anchor = { timestamp: 1000, compareBase: 3000, mainBase: 64000 };

  it("pins the baseline to the anchor regardless of later data", () => {
    const dataList = [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }];
    const compareMap = new Map([
      [1000, 3000],
      [2000, 3300],
      [3000, 2700],
    ]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    expect(rows.map((r) => r.pct)).toEqual([0, 10, -10].map((v) => expect.closeTo(v)));
    expect(rows[0].close).toBe(3000);
    expect(rows[2].close).toBe(2700);
    // Projected values stay in the main symbol's price domain.
    expect(rows[1].value).toBeCloseTo(70400);
    expect(rows[2].value).toBeCloseTo(57600);
  });

  it("emits nulls before coverage starts instead of fabricating data", () => {
    const dataList = [{ timestamp: 500 }, { timestamp: 1000 }, { timestamp: 2000 }];
    const compareMap = new Map([
      [1000, 3000],
      [2000, 3100],
    ]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    expect(rows[0]).toEqual({ value: null, pct: null, close: null });
    expect(rows[1].close).toBe(3000);
  });

  it("carries the last known values forward over gaps and the realtime edge", () => {
    const dataList = [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }];
    const compareMap = new Map([[1000, 3000]]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    expect(rows[1]).toEqual(rows[0]);
    expect(rows[2]).toEqual(rows[0]);
  });

  it("ignores malformed compare prints (NaN/undefined) without breaking the series", () => {
    const dataList = [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }];
    const compareMap = new Map<number, number>([
      [1000, 3000],
      [2000, Number.NaN],
      [3000, 3300],
    ]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    // NaN is not a print — the previous value carries forward.
    expect(rows[1]).toEqual(rows[0]);
    expect(rows[2].pct).toBeCloseTo(10);
  });

  it("treats bars with malformed timestamps as gaps", () => {
    const dataList = [{ timestamp: 1000 }, { timestamp: Number.NaN }, { timestamp: 2000 }];
    const compareMap = new Map([
      [1000, 3000],
      [2000, 3300],
    ]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    expect(rows[1]).toEqual(rows[0]);
    expect(rows[2].pct).toBeCloseTo(10);
  });

  it("never derives the exported close from the projected drawing price", () => {
    const dataList = [{ timestamp: 1000 }, { timestamp: 2000 }];
    const compareMap = new Map([
      [1000, 3000],
      [2000, 3300],
    ]);
    const rows = buildCompareSeriesResults(dataList, compareMap, anchor);
    // close is the raw market print; value is a synthetic main-scale price.
    expect(rows[1].close).toBe(3300);
    expect(rows[1].value).not.toBe(rows[1].close);
    expect(rows[1].value).toBeCloseTo(64000 * 1.1);
  });
});
