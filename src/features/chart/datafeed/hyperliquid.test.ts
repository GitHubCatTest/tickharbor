import { afterEach, describe, expect, it, vi } from "vitest";
import { HyperliquidDataSource } from "./hyperliquid";
import type { SymbolInfo, TerminalPeriod } from "./types";

const period: TerminalPeriod = { span: 1, type: "hour", label: "1H" };

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function mockHyperliquidMeta(candleRequests: unknown[]) {
  return vi.fn(async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { type?: string; req?: unknown };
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
    if (body.type === "candleSnapshot") {
      candleRequests.push(body.req);
      return jsonResponse([]);
    }
    throw new Error(`unexpected request type ${body.type}`);
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("HyperliquidDataSource coin resolution", () => {
  it("resolves display spot tickers to @pair-index candles for URLs/watchlists", async () => {
    const candleRequests: unknown[] = [];
    vi.stubGlobal("fetch", mockHyperliquidMeta(candleRequests));
    const source = new HyperliquidDataSource();
    const symbol = {
      ticker: "HFUN/USDC",
      pricePrecision: 4,
      volumePrecision: 2,
    } as SymbolInfo;

    await source.getHistoryKLineData(symbol, period, 0, 1_800_000_000_000);

    expect(candleRequests).toEqual([
      expect.objectContaining({ coin: "@1", interval: "1h" }),
    ]);
  });

  it("uses bare perp names directly without waiting on spot metadata", async () => {
    const candleRequests: unknown[] = [];
    vi.stubGlobal("fetch", mockHyperliquidMeta(candleRequests));
    const source = new HyperliquidDataSource();
    const symbol = {
      ticker: "BTC",
      pricePrecision: 1,
      volumePrecision: 5,
    } as SymbolInfo;

    await source.getHistoryKLineData(symbol, period, 0, 1_800_000_000_000);

    expect(candleRequests).toEqual([
      expect.objectContaining({ coin: "BTC", interval: "1h" }),
    ]);
  });
});
