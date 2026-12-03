import { afterEach, describe, expect, it, vi } from "vitest";
import { mapBinanceExchangeInfoSymbols } from "./binance";
import { mapBybitSpotInstruments } from "./bybit";
import { mapOkxSpotInstruments } from "./okx";
import { mapBitgetSpotSymbols } from "./bitget";
import { mapKrakenAssetPairs } from "./kraken";
import { HyperliquidDataSource } from "./hyperliquid";
import { getSymbolMetadata } from "./symbol-metadata";
import type { VenueSymbolMetadata } from "./symbol-metadata";

/**
 * Canonical + malformed payload conformance for the public instrument
 * metadata every venue exposes without credentials. Fixtures mirror the
 * documented response shapes; malformed variants prove untrusted fields drop
 * individually instead of poisoning the universe.
 */

function metaOf(
  symbols: { ticker: string }[],
  ticker: string,
): VenueSymbolMetadata {
  const hit = symbols.find((s) => s.ticker === ticker);
  expect(hit, `expected ${ticker} to be present`).toBeDefined();
  return getSymbolMetadata(hit);
}

describe("mapBinanceExchangeInfoSymbols", () => {
  const fixture = {
    symbols: [
      {
        symbol: "BTCUSDT",
        status: "TRADING",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        isSpotTradingAllowed: true,
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "0.01000000" },
          { filterType: "LOT_SIZE", minQty: "0.00001000", stepSize: "0.00001000" },
          { filterType: "NOTIONAL", minNotional: "5.00000000" },
        ],
      },
      {
        symbol: "PEPEUSDT",
        status: "TRADING",
        baseAsset: "PEPE",
        quoteAsset: "USDT",
        isSpotTradingAllowed: true,
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "0.00000001" },
          { filterType: "LOT_SIZE", minQty: "1.00000000", stepSize: "1.00000000" },
          { filterType: "MIN_NOTIONAL", minNotional: "1.00000000" },
        ],
      },
      {
        symbol: "DELISTEDUSDT",
        status: "BREAK",
        baseAsset: "DLT",
        quoteAsset: "USDT",
        isSpotTradingAllowed: true,
        filters: [],
      },
    ],
  };

  it("extracts base/quote, precisions and order constraints", () => {
    const out = mapBinanceExchangeInfoSymbols(fixture);
    expect(out.map((s) => s.ticker)).toEqual(["BTCUSDT", "PEPEUSDT"]);

    const btc = metaOf(out, "BTCUSDT");
    expect(btc).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.01,
      stepSize: 0.00001,
      minQuantity: 0.00001,
      minNotional: 5,
      venueSymbol: "BTCUSDT",
      status: "trading",
    });
    const btcSymbol = out.find((s) => s.ticker === "BTCUSDT")!;
    expect(btcSymbol.pricePrecision).toBe(2);
    expect(btcSymbol.volumePrecision).toBe(5);

    // 1e-8 tick must survive the string->number round trip without precision loss.
    const pepeSymbol = out.find((s) => s.ticker === "PEPEUSDT")!;
    expect(pepeSymbol.pricePrecision).toBe(8);
    expect(pepeSymbol.volumePrecision).toBe(0);
    expect(metaOf(out, "PEPEUSDT").tickSize).toBe(1e-8);
  });

  it("drops non-trading and non-spot rows", () => {
    const out = mapBinanceExchangeInfoSymbols(fixture);
    expect(out.some((s) => s.ticker === "DELISTEDUSDT")).toBe(false);
  });

  it("handles malformed payloads without throwing", () => {
    expect(mapBinanceExchangeInfoSymbols(null)).toEqual([]);
    expect(mapBinanceExchangeInfoSymbols({})).toEqual([]);
    expect(mapBinanceExchangeInfoSymbols({ symbols: "junk" })).toEqual([]);
    expect(mapBinanceExchangeInfoSymbols({ symbols: [null, 42, "x"] })).toEqual([]);
  });

  it("drops rows with missing identity but keeps rows with missing filters", () => {
    const out = mapBinanceExchangeInfoSymbols({
      symbols: [
        { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
        { status: "TRADING", baseAsset: "X", quoteAsset: "USDT", isSpotTradingAllowed: true, filters: [] },
        { symbol: "", status: "TRADING", baseAsset: "Y", quoteAsset: "USDT", isSpotTradingAllowed: true, filters: [] },
        { symbol: "NOQUOTESDT", status: "TRADING", baseAsset: "Z", isSpotTradingAllowed: true, filters: [] },
      ],
    });
    expect(out.map((s) => s.ticker)).toEqual(["BTCUSDT"]);
    const meta = metaOf(out, "BTCUSDT");
    // No filters present: constraints absent, but identity metadata survives.
    expect(meta.baseAsset).toBe("BTC");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.minNotional).toBeUndefined();
    const sym = out[0];
    expect(sym.pricePrecision).toBe(2); // documented fallback
  });

  it("drops malformed filter values individually", () => {
    const out = mapBinanceExchangeInfoSymbols({
      symbols: [
        {
          symbol: "BTCUSDT",
          status: "TRADING",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          isSpotTradingAllowed: true,
          filters: [
            { filterType: "PRICE_FILTER", tickSize: "-0.01" },
            { filterType: "LOT_SIZE", minQty: "junk", stepSize: "0" },
            { filterType: "NOTIONAL", minNotional: null },
            null,
            "garbage",
          ],
        },
      ],
    });
    const meta = metaOf(out, "BTCUSDT");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.stepSize).toBeUndefined();
    expect(meta.minQuantity).toBeUndefined();
    expect(meta.minNotional).toBeUndefined();
    expect(meta.baseAsset).toBe("BTC");
  });
});

describe("mapBybitSpotInstruments", () => {
  const fixture = [
    {
      symbol: "BTCUSDT",
      baseCoin: "BTC",
      quoteCoin: "USDT",
      status: "Trading",
      priceFilter: { tickSize: "0.01" },
      lotSizeFilter: {
        basePrecision: "0.000001",
        minOrderQty: "0.000048",
        minOrderAmt: "1",
      },
    },
  ];

  it("extracts precision and constraints", () => {
    const out = mapBybitSpotInstruments(fixture);
    expect(out).toHaveLength(1);
    expect(out[0].pricePrecision).toBe(2);
    expect(out[0].volumePrecision).toBe(6);
    expect(metaOf(out, "BTCUSDT")).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.01,
      stepSize: 0.000001,
      minNotional: 1,
      status: "trading",
    });
    // Bybit documents spot minOrderQty as deprecated/unenforced: it must not
    // surface as a minimum-quantity constraint.
    expect(metaOf(out, "BTCUSDT").minQuantity).toBeUndefined();
  });

  it("drops non-trading rows and malformed entries", () => {
    const out = mapBybitSpotInstruments([
      { symbol: "XUSDT", baseCoin: "X", quoteCoin: "USDT", status: "Closed" },
      null,
      { baseCoin: "BTC" },
    ]);
    expect(out).toEqual([]);
  });

  it("handles malformed payloads without throwing", () => {
    expect(mapBybitSpotInstruments(null)).toEqual([]);
    expect(mapBybitSpotInstruments({})).toEqual([]);
    expect(mapBybitSpotInstruments("junk")).toEqual([]);
  });

  it("tolerates missing filter objects and malformed numbers", () => {
    const out = mapBybitSpotInstruments([
      {
        symbol: "BTCUSDT",
        baseCoin: "BTC",
        quoteCoin: "USDT",
        status: "Trading",
        priceFilter: { tickSize: "Infinity" },
        lotSizeFilter: { basePrecision: "", minOrderQty: -1, minOrderAmt: "junk" },
      },
    ]);
    const meta = metaOf(out, "BTCUSDT");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.stepSize).toBeUndefined();
    expect(meta.minQuantity).toBeUndefined();
    expect(meta.minNotional).toBeUndefined();
    expect(out[0].pricePrecision).toBe(2);
  });
});

describe("mapOkxSpotInstruments", () => {
  const fixture = [
    {
      instId: "BTC-USDT",
      baseCcy: "BTC",
      quoteCcy: "USDT",
      state: "live",
      tickSz: "0.1",
      lotSz: "0.00000001",
      minSz: "0.00001",
      listTime: "1548133200000",
    },
  ];

  it("extracts precision, minimum size and listing time", () => {
    const out = mapOkxSpotInstruments(fixture);
    expect(out).toHaveLength(1);
    expect(out[0].pricePrecision).toBe(1);
    expect(out[0].volumePrecision).toBe(8);
    expect(metaOf(out, "BTC-USDT")).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.1,
      stepSize: 1e-8,
      minQuantity: 0.00001,
      venueSymbol: "BTC-USDT",
      listedAt: 1548133200000,
    });
    // OKX exposes no spot min-notional; it must stay absent rather than invented.
    expect(metaOf(out, "BTC-USDT").minNotional).toBeUndefined();
  });

  it("drops non-live rows", () => {
    const out = mapOkxSpotInstruments([
      { ...fixture[0], instId: "PRE-USDT", state: "preopen" },
      { ...fixture[0], instId: "SUS-USDT", state: "suspend" },
      fixture[0],
    ]);
    expect(out.map((s) => s.ticker)).toEqual(["BTC-USDT"]);
  });

  it("handles malformed payloads without throwing", () => {
    expect(mapOkxSpotInstruments(null)).toEqual([]);
    expect(mapOkxSpotInstruments([null, undefined, 7])).toEqual([]);
    const out = mapOkxSpotInstruments([
      {
        instId: "BTC-USDT",
        baseCcy: "BTC",
        quoteCcy: "USDT",
        state: "live",
        tickSz: [],
        lotSz: {},
        minSz: "NaN",
        listTime: "not-a-timestamp",
      },
    ]);
    const meta = metaOf(out, "BTC-USDT");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.stepSize).toBeUndefined();
    expect(meta.minQuantity).toBeUndefined();
    expect(meta.listedAt).toBeUndefined();
    expect(meta.baseAsset).toBe("BTC");
  });

  it("rejects epoch-seconds listTime values", () => {
    const out = mapOkxSpotInstruments([{ ...fixture[0], listTime: "1548133200" }]);
    expect(metaOf(out, "BTC-USDT").listedAt).toBeUndefined();
  });
});

describe("mapBitgetSpotSymbols", () => {
  const fixture = [
    {
      symbol: "BTCUSDT",
      baseCoin: "BTC",
      quoteCoin: "USDT",
      status: "online",
      pricePrecision: "2",
      quantityPrecision: "6",
      minTradeUSDT: "1",
      openTime: "1532454360000",
    },
    {
      symbol: "BTCUSDC",
      baseCoin: "BTC",
      quoteCoin: "USDC",
      status: "online",
      pricePrecision: "2",
      quantityPrecision: "6",
      minTradeUSDT: "1",
    },
  ];

  it("derives tick/step from digit counts and exposes listing metadata", () => {
    const out = mapBitgetSpotSymbols(fixture);
    const btc = metaOf(out, "BTCUSDT");
    expect(btc).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USDT",
      marketType: "spot",
      tickSize: 0.01,
      stepSize: 0.000001,
      minNotional: 1,
      listedAt: 1532454360000,
    });
    const sym = out.find((s) => s.ticker === "BTCUSDT")!;
    expect(sym.pricePrecision).toBe(2);
    expect(sym.volumePrecision).toBe(6);
  });

  it("drops minTradeUSDT for non-USDT quotes because the unit would be wrong", () => {
    const out = mapBitgetSpotSymbols(fixture);
    expect(metaOf(out, "BTCUSDC").minNotional).toBeUndefined();
  });

  it("drops non-online rows", () => {
    const out = mapBitgetSpotSymbols([
      { ...fixture[0], symbol: "HALTUSDT", status: "halt" },
      { ...fixture[0], symbol: "OFFUSDT", status: "offline" },
      fixture[0],
    ]);
    expect(out.map((s) => s.ticker)).toContain("BTCUSDT");
    expect(out.map((s) => s.ticker)).not.toContain("HALTUSDT");
    expect(out.map((s) => s.ticker)).not.toContain("OFFUSDT");
  });

  it("handles malformed payloads without throwing", () => {
    expect(mapBitgetSpotSymbols(null)).toEqual([]);
    expect(mapBitgetSpotSymbols("x")).toEqual([]);
    const out = mapBitgetSpotSymbols([
      {
        symbol: "BTCUSDT",
        baseCoin: "BTC",
        quoteCoin: "USDT",
        status: "online",
        pricePrecision: "1.5",
        quantityPrecision: "-2",
        minTradeUSDT: "junk",
        openTime: "1532454360", // seconds: must not pass
      },
    ]);
    const meta = metaOf(out, "BTCUSDT");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.stepSize).toBeUndefined();
    expect(meta.minNotional).toBeUndefined();
    expect(meta.listedAt).toBeUndefined();
    expect(out[0].pricePrecision).toBe(2); // fallback
  });
});

describe("mapKrakenAssetPairs", () => {
  const fixture = {
    "BTC/USD": {
      altname: "BTCUSD",
      wsname: "BTC/USD",
      aclass_base: "currency",
      base: "BTC",
      quote: "USD",
      pair_decimals: 1,
      lot_decimals: 8,
      ordermin: "0.0001",
      costmin: "0.5",
      tick_size: "0.1",
      status: "online",
    },
    "ETH/USD": {
      altname: "ETHUSD",
      wsname: "ETH/USD",
      aclass_base: "currency",
      base: "ETH",
      quote: "USD",
      pair_decimals: 2,
      lot_decimals: 8,
      status: "online",
    },
  };

  it("extracts documented order minimums and explicit tick size", () => {
    const out = mapKrakenAssetPairs(fixture);
    const btc = metaOf(out, "BTC/USD");
    expect(btc).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USD",
      marketType: "spot",
      tickSize: 0.1,
      stepSize: 1e-8,
      minQuantity: 0.0001,
      minNotional: 0.5,
      venueSymbol: "BTC/USD",
    });
  });

  it("falls back to digit-derived tick when tick_size is absent", () => {
    const out = mapKrakenAssetPairs(fixture);
    expect(metaOf(out, "ETH/USD").tickSize).toBe(0.01);
    expect(metaOf(out, "ETH/USD").minQuantity).toBeUndefined();
  });

  it("drops non-online and non-currency rows", () => {
    const out = mapKrakenAssetPairs({
      ...fixture,
      "XBT/USDT": { ...fixture["BTC/USD"], status: "offline" },
      "ETH/ETC": { ...fixture["ETH/USD"], aclass_base: "forex" },
    });
    expect(out.map((s) => s.ticker).sort()).toEqual(["BTC/USD", "ETH/USD"]);
  });

  it("handles malformed payloads without throwing", () => {
    expect(mapKrakenAssetPairs(null)).toEqual([]);
    expect(mapKrakenAssetPairs([])).toEqual([]);
    expect(mapKrakenAssetPairs("junk")).toEqual([]);
    const out = mapKrakenAssetPairs({
      "BTC/USD": {
        aclass_base: "currency",
        base: "BTC",
        quote: "USD",
        pair_decimals: "junk",
        lot_decimals: 9000,
        ordermin: -1,
        costmin: "junk",
        tick_size: "0",
        status: "online",
      },
    });
    const meta = metaOf(out, "BTC/USD");
    expect(meta.tickSize).toBeUndefined();
    expect(meta.stepSize).toBeUndefined();
    expect(meta.minQuantity).toBeUndefined();
    expect(meta.minNotional).toBeUndefined();
    expect(out[0].pricePrecision).toBe(2); // fallback
  });
});

describe("Hyperliquid universe metadata", () => {
  afterEach(() => vi.unstubAllGlobals());

  function jsonResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  it("enriches perps and spots with base/quote, market type and quantity step", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { type?: string };
        if (body.type === "meta") {
          return jsonResponse({ universe: [{ name: "BTC", szDecimals: 5 }] });
        }
        if (body.type === "spotMeta") {
          return jsonResponse({
            tokens: [
              { name: "USDC", szDecimals: 8, index: 0 },
              { name: "HFUN", szDecimals: 2, index: 2 },
            ],
            universe: [
              { name: "PURR/USDC", tokens: [1, 0], index: 0, isCanonical: true },
              { name: "@1", tokens: [2, 0], index: 1, isCanonical: false },
            ],
          });
        }
        throw new Error("unexpected");
      }),
    );
    const source = new HyperliquidDataSource();
    const universe = await source.listFilteredSymbols("");

    const perp = universe.find((s) => s.ticker === "BTC");
    expect(perp).toBeDefined();
    expect(getSymbolMetadata(perp)).toMatchObject({
      baseAsset: "BTC",
      quoteAsset: "USDC",
      marketType: "perp",
      venueSymbol: "BTC",
      stepSize: 1e-5,
    });
    // Hyperliquid ticks are significant-figure based: no static tick size.
    expect(getSymbolMetadata(perp).tickSize).toBeUndefined();

    const spot = universe.find((s) => s.ticker === "HFUN/USDC");
    expect(spot).toBeDefined();
    expect(getSymbolMetadata(spot)).toMatchObject({
      baseAsset: "HFUN",
      quoteAsset: "USDC",
      marketType: "spot",
      venueSymbol: "@1",
      stepSize: 0.01,
    });
  });

  it("falls back safely when szDecimals is malformed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { type?: string };
        if (body.type === "meta") {
          return jsonResponse({
            universe: [
              { name: "BTC", szDecimals: "junk" },
              { name: "NEG", szDecimals: -3 },
              { name: "HUGE", szDecimals: 99 },
            ],
          });
        }
        if (body.type === "spotMeta") return jsonResponse({ tokens: [], universe: [] });
        throw new Error("unexpected");
      }),
    );
    const source = new HyperliquidDataSource();
    const universe = await source.listFilteredSymbols("");
    for (const ticker of ["BTC", "NEG", "HUGE"]) {
      const hit = universe.find((s) => s.ticker === ticker);
      expect(hit?.volumePrecision).toBe(4);
      expect(getSymbolMetadata(hit).stepSize).toBe(1e-4);
    }
  });
});

describe("synthetic metadata", () => {
  it("ships normalized static metadata", async () => {
    const { SyntheticDataSource } = await import("./synthetic");
    const source = new SyntheticDataSource();
    const universe = await source.listFilteredSymbols("");
    expect(universe.length).toBeGreaterThan(0);
    for (const sym of universe) {
      const meta = getSymbolMetadata(sym);
      expect(meta.marketType).toBe("spot");
      expect(meta.tickSize).toBeGreaterThan(0);
      expect(meta.stepSize).toBeGreaterThan(0);
    }
  });
});
