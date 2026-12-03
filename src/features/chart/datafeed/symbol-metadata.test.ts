import { describe, expect, it } from "vitest";
import {
  decimalsFromStep,
  formatStepValue,
  getSymbolMetadata,
  hasInstrumentMetadata,
  isOnStep,
  lookupSymbolInUniverses,
  mergeSymbolMetadata,
  normalizeSymbolMetadata,
  parseAssetCode,
  parseNonNegativeInt,
  parseNonNegativeNumber,
  parsePositiveNumber,
  parseTimestampMs,
  parseVenueSymbol,
  roundDownToStep,
  validateOrderConstraints,
} from "./symbol-metadata";
import type { PartialSymbolInfo } from "./types";

describe("parsePositiveNumber", () => {
  it("accepts numeric strings and numbers", () => {
    expect(parsePositiveNumber("0.001")).toBe(0.001);
    expect(parsePositiveNumber(0.5)).toBe(0.5);
    expect(parsePositiveNumber("1e-8")).toBe(1e-8);
    expect(parsePositiveNumber(" 2.5 ")).toBe(2.5);
  });

  it("rejects malformed, zero, negative and non-finite input", () => {
    expect(parsePositiveNumber("")).toBeUndefined();
    expect(parsePositiveNumber("   ")).toBeUndefined();
    expect(parsePositiveNumber("abc")).toBeUndefined();
    expect(parsePositiveNumber("0")).toBeUndefined();
    expect(parsePositiveNumber(0)).toBeUndefined();
    expect(parsePositiveNumber("-1")).toBeUndefined();
    expect(parsePositiveNumber(-0.5)).toBeUndefined();
    expect(parsePositiveNumber(Number.NaN)).toBeUndefined();
    expect(parsePositiveNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(parsePositiveNumber("Infinity")).toBeUndefined();
    expect(parsePositiveNumber(null)).toBeUndefined();
    expect(parsePositiveNumber(undefined)).toBeUndefined();
    expect(parsePositiveNumber({})).toBeUndefined();
    expect(parsePositiveNumber(["1"])).toBeUndefined();
    expect(parsePositiveNumber(true)).toBeUndefined();
  });
});

describe("parseNonNegativeNumber", () => {
  it("accepts zero but rejects negatives", () => {
    expect(parseNonNegativeNumber("0")).toBe(0);
    expect(parseNonNegativeNumber(0)).toBe(0);
    expect(parseNonNegativeNumber("-0.5")).toBeUndefined();
  });
});

describe("parseNonNegativeInt", () => {
  it("accepts integer digit counts as strings or numbers", () => {
    expect(parseNonNegativeInt("8")).toBe(8);
    expect(parseNonNegativeInt(0)).toBe(0);
    expect(parseNonNegativeInt("0")).toBe(0);
  });

  it("rejects fractional, negative, huge or malformed input", () => {
    expect(parseNonNegativeInt("1.5")).toBeUndefined();
    expect(parseNonNegativeInt(2.5)).toBeUndefined();
    expect(parseNonNegativeInt("-1")).toBeUndefined();
    expect(parseNonNegativeInt(100)).toBeUndefined();
    expect(parseNonNegativeInt("abc")).toBeUndefined();
    expect(parseNonNegativeInt("")).toBeUndefined();
    expect(parseNonNegativeInt(null)).toBeUndefined();
  });
});

describe("parseTimestampMs", () => {
  it("accepts plausible epoch millisecond values", () => {
    expect(parseTimestampMs("1532454360000")).toBe(1532454360000);
    expect(parseTimestampMs(1548133200000)).toBe(1548133200000);
  });

  it("rejects epoch seconds, ancient/future junk and malformed input", () => {
    // epoch seconds are ten magnitudes too small and must never pass through
    expect(parseTimestampMs(1532454360)).toBeUndefined();
    expect(parseTimestampMs("0")).toBeUndefined();
    expect(parseTimestampMs("abc")).toBeUndefined();
    expect(parseTimestampMs(1.5)).toBeUndefined();
    expect(parseTimestampMs(null)).toBeUndefined();
  });
});

describe("parseAssetCode / parseVenueSymbol", () => {
  it("accepts realistic codes", () => {
    expect(parseAssetCode("BTC")).toBe("BTC");
    expect(parseAssetCode("USDT")).toBe("USDT");
    expect(parseAssetCode("1INCH")).toBe("1INCH");
  });

  it("rejects malformed codes", () => {
    expect(parseAssetCode("")).toBeUndefined();
    expect(parseAssetCode("  ")).toBeUndefined();
    expect(parseAssetCode("BTC/USDT")).toBeUndefined();
    expect(parseAssetCode("a".repeat(64))).toBeUndefined();
    expect(parseAssetCode(42)).toBeUndefined();
    expect(parseAssetCode(null)).toBeUndefined();
  });

  it("accepts slash/at venue symbols but rejects control characters", () => {
    expect(parseVenueSymbol("BTC/USD")).toBe("BTC/USD");
    expect(parseVenueSymbol("@12")).toBe("@12");
    expect(parseVenueSymbol("BTC\nUSD")).toBeUndefined();
    expect(parseVenueSymbol("")).toBeUndefined();
  });
});

describe("normalizeSymbolMetadata", () => {
  it("passes a fully valid snapshot through", () => {
    const meta = normalizeSymbolMetadata({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.01,
      stepSize: 0.00001,
      minQuantity: 0.00001,
      minNotional: 5,
      venueSymbol: "BTCUSDT",
      status: "trading",
      statusText: "TRADING",
      listedAt: 1532454360000,
    });
    expect(meta).toEqual({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.01,
      stepSize: 0.00001,
      minQuantity: 0.00001,
      minNotional: 5,
      venueSymbol: "BTCUSDT",
      status: "trading",
      statusText: "TRADING",
      listedAt: 1532454360000,
    });
  });

  it("drops invalid fields individually instead of failing the whole object", () => {
    const meta = normalizeSymbolMetadata({
      baseAsset: "BTC",
      quoteAsset: 42,
      marketType: "futures-of-the-moon",
      tickSize: -1,
      stepSize: "not-a-number",
      minQuantity: Number.NaN,
      minNotional: -5,
      venueSymbol: "BTCUSDT",
      status: "definitely-not-normalized",
      listedAt: 1532454360, // epoch seconds: must not pass
    });
    expect(meta).toEqual({
      baseAsset: "BTC",
      venueSymbol: "BTCUSDT",
    });
  });

  it("returns undefined for non-objects and content-free objects", () => {
    expect(normalizeSymbolMetadata(null)).toBeUndefined();
    expect(normalizeSymbolMetadata("junk")).toBeUndefined();
    expect(normalizeSymbolMetadata([1, 2])).toBeUndefined();
    expect(normalizeSymbolMetadata({})).toBeUndefined();
    expect(normalizeSymbolMetadata({ tickSize: "junk" })).toBeUndefined();
  });
});

describe("getSymbolMetadata", () => {
  it("extracts nested metadata and tolerates junk", () => {
    expect(getSymbolMetadata(null)).toEqual({});
    expect(getSymbolMetadata({})).toEqual({});
    expect(getSymbolMetadata({ metadata: "garbage" })).toEqual({});
    expect(getSymbolMetadata({ metadata: { baseAsset: "ETH", tickSize: "bad" } })).toEqual({
      baseAsset: "ETH",
    });
  });

  it("drops hostile fields that survived JSON round-trips", () => {
    const roundTripped = JSON.parse(
      JSON.stringify({ metadata: { baseAsset: "BTC", tickSize: 0.01, evil: "__proto__" } }),
    );
    const meta = getSymbolMetadata(roundTripped);
    expect(meta.baseAsset).toBe("BTC");
    expect(meta.tickSize).toBe(0.01);
    expect((meta as Record<string, unknown>).evil).toBeUndefined();
  });
});

describe("hasInstrumentMetadata / mergeSymbolMetadata", () => {
  it("detects empty metadata", () => {
    expect(hasInstrumentMetadata({})).toBe(false);
    expect(hasInstrumentMetadata({ baseAsset: "BTC" })).toBe(true);
  });

  it("prefers defined primary fields and fills gaps from fallback", () => {
    const merged = mergeSymbolMetadata(
      { baseAsset: "BTC", tickSize: 0.1 },
      { baseAsset: "STALE", quoteAsset: "USDT", stepSize: 0.001 },
    );
    expect(merged).toEqual({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      tickSize: 0.1,
      stepSize: 0.001,
    });
  });
});

describe("decimalsFromStep", () => {
  it("derives decimal places from step sizes", () => {
    expect(decimalsFromStep(1)).toBe(0);
    expect(decimalsFromStep(0.01)).toBe(2);
    expect(decimalsFromStep(0.00001)).toBe(5);
    expect(decimalsFromStep(1e-8)).toBe(8);
    expect(decimalsFromStep(0.25)).toBe(2);
  });

  it("rejects invalid steps", () => {
    expect(decimalsFromStep(0)).toBeUndefined();
    expect(decimalsFromStep(-1)).toBeUndefined();
    expect(decimalsFromStep(Number.NaN)).toBeUndefined();
    expect(decimalsFromStep(undefined)).toBeUndefined();
  });
});

describe("roundDownToStep / isOnStep", () => {
  it("rounds quantities down to grid multiples without float noise", () => {
    expect(roundDownToStep(0.123456, 0.001)).toBe(0.123);
    expect(roundDownToStep(1, 0.01)).toBe(1);
    expect(roundDownToStep(0.299999999, 0.1)).toBe(0.2);
  });

  it("detects on-grid values with float tolerance", () => {
    expect(isOnStep(0.3, 0.1)).toBe(true);
    expect(isOnStep(0.00001, 0.00001)).toBe(true);
    expect(isOnStep(0.15, 0.1)).toBe(false);
    expect(isOnStep(2, 0)).toBe(true); // no step configured -> unconstrained
  });
});

describe("validateOrderConstraints", () => {
  const meta = {
    minQuantity: 0.001,
    stepSize: 0.001,
    minNotional: 5,
    tickSize: 0.01,
  };

  it("passes conforming orders", () => {
    expect(
      validateOrderConstraints({ quantity: 0.01, price: 1000 }, meta),
    ).toEqual([]);
  });

  it("flags quantity below the venue minimum", () => {
    // 0.0005 is on the 0.0001 step grid but below the 0.001 minimum.
    const steppedMeta = { ...meta, stepSize: 0.0001 };
    expect(validateOrderConstraints({ quantity: 0.0005, price: 100000 }, steppedMeta)).toEqual([
      { code: "below-min-quantity", limit: 0.001 },
    ]);
    // With step == minimum, an undersized quantity is additionally off-grid.
    expect(validateOrderConstraints({ quantity: 0.0005, price: 1000 }, meta)).toEqual([
      { code: "below-min-quantity", limit: 0.001 },
      { code: "off-quantity-step", limit: 0.001 },
      { code: "below-min-notional", limit: 5 },
    ]);
  });

  it("flags off-step quantities and off-tick prices", () => {
    const issues = validateOrderConstraints({ quantity: 0.0015, price: 100.005 }, meta);
    expect(issues).toContainEqual({ code: "off-quantity-step", limit: 0.001 });
    expect(issues).toContainEqual({ code: "off-price-tick", limit: 0.01 });
  });

  it("flags notional below the venue minimum", () => {
    expect(validateOrderConstraints({ quantity: 0.001, price: 100 }, meta)).toEqual([
      { code: "below-min-notional", limit: 5 },
    ]);
  });

  it("treats absent metadata as unconstrained and ignores junk inputs", () => {
    expect(validateOrderConstraints({ quantity: 0.0000001, price: 0.0001 }, {})).toEqual([]);
    expect(validateOrderConstraints({ quantity: Number.NaN, price: 1 }, meta)).toEqual([]);
    expect(validateOrderConstraints({ quantity: -1, price: 1 }, meta)).toEqual([]);
    expect(validateOrderConstraints({}, meta)).toEqual([]);
  });
});

describe("formatStepValue", () => {
  it("renders exact increments without magnitude rounding", () => {
    expect(formatStepValue(0.01)).toBe("0.01");
    expect(formatStepValue(0.00001)).toBe("0.00001");
    expect(formatStepValue(5)).toBe("5");
    expect(formatStepValue(0.25)).toBe("0.25");
    expect(formatStepValue(1)).toBe("1");
  });

  it("handles edge input", () => {
    expect(formatStepValue(null)).toBe("—");
    expect(formatStepValue(Number.NaN)).toBe("—");
    expect(formatStepValue(0)).toBe("0");
    expect(formatStepValue(1e-8)).toBe("1.00e-8");
  });
});

describe("lookupSymbolInUniverses", () => {
  function fakeSource(id: string, symbols: PartialSymbolInfo[], fail = false) {
    return {
      id,
      listFilteredSymbols: async () => {
        if (fail) throw new Error("offline");
        return symbols;
      },
    };
  }

  it("prefers the owning source and exact ticker matches", async () => {
    const sources = [
      fakeSource("binance", [{ ticker: "BTCUSDT" }]),
      fakeSource("okx", [{ ticker: "BTC-USDT" }]),
    ];
    const hit = await lookupSymbolInUniverses(sources, { ticker: "BTC-USDT", source: "okx" });
    expect(hit?.ticker).toBe("BTC-USDT");
  });

  it("skips failing sources instead of aborting the search", async () => {
    const sources = [
      fakeSource("broken", [], true),
      fakeSource("kraken", [{ ticker: "BTC/USD" }]),
    ];
    const hit = await lookupSymbolInUniverses(sources, { ticker: "BTC/USD", source: "broken" });
    expect(hit?.ticker).toBe("BTC/USD");
  });

  it("returns undefined for unknown or malformed tickers", async () => {
    const sources = [fakeSource("binance", [{ ticker: "BTCUSDT" }])];
    expect(await lookupSymbolInUniverses(sources, { ticker: "NOPE" })).toBeUndefined();
    expect(await lookupSymbolInUniverses(sources, { ticker: "" })).toBeUndefined();
    expect(await lookupSymbolInUniverses(sources, { ticker: 42 })).toBeUndefined();
  });

  it("does not fuzzy-match different tickers", async () => {
    const sources = [fakeSource("binance", [{ ticker: "BTCUSDT" }])];
    expect(await lookupSymbolInUniverses(sources, { ticker: "BTCUSD" })).toBeUndefined();
    expect(await lookupSymbolInUniverses(sources, { ticker: "btcusdt" })).toBeUndefined();
  });
});
