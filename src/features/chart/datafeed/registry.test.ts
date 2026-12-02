import { describe, it, expect, vi } from "vitest";
import { DatafeedRegistry } from "./registry";
import type { DataSource, KLineData } from "./types";

function makeSource(id: string, tickers: string[]): DataSource {
  const list = tickers.map((ticker) => ({ ticker }));
  return {
    id,
    label: id.toUpperCase(),
    async listFilteredSymbols() {
      return list;
    },
    async searchSymbols() {
      return list;
    },
    async getHistoryKLineData() {
      return [{ timestamp: 1, open: 1, high: 1, low: 1, close: 1 }] as KLineData[];
    },
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
}

describe("DatafeedRegistry", () => {
  it("tags search results with their source and label", async () => {
    const reg = new DatafeedRegistry([makeSource("a", ["X"]), makeSource("b", ["Y"])]);
    const res = await reg.searchSymbols("");
    expect(res).toEqual([
      { ticker: "X", source: "a", exchange: "A" },
      { ticker: "Y", source: "b", exchange: "B" },
    ]);
  });

  it("restricts search to a single source via scope", async () => {
    const reg = new DatafeedRegistry([makeSource("a", ["X"]), makeSource("b", ["Y"])]);
    reg.setSearchScope("b");
    const res = await reg.searchSymbols("");
    expect(res.map((r) => r.ticker)).toEqual(["Y"]);
    reg.setSearchScope(null);
    expect((await reg.searchSymbols("")).length).toBe(2);
  });

  it("routes subscribe to the source owning the symbol", () => {
    const a = makeSource("a", []);
    const b = makeSource("b", []);
    const reg = new DatafeedRegistry([a, b]);
    const period = { span: 1, type: "minute" as const, label: "1m" };
    reg.subscribe({ ticker: "Y", source: "b" } as never, period, () => {});
    expect(b.subscribe).toHaveBeenCalledOnce();
    expect(a.subscribe).not.toHaveBeenCalled();
  });

  it("falls back to the first source for untagged symbols", () => {
    const a = makeSource("a", []);
    const reg = new DatafeedRegistry([a, makeSource("b", [])]);
    const period = { span: 1, type: "minute" as const, label: "1m" };
    reg.unsubscribe({ ticker: "Z" } as never, period);
    expect(a.unsubscribe).toHaveBeenCalledOnce();
  });

  it("returns symbol pages lazily without loading all sources upfront", async () => {
    const reg = new DatafeedRegistry([
      makeSource("a", Array.from({ length: 25 }, (_, i) => `A${i}`)),
      makeSource("b", Array.from({ length: 10 }, (_, i) => `B${i}`)),
    ]);

    const page1 = await reg.searchSymbolsPage("", 0, 20);
    expect(page1.items).toHaveLength(20);
    expect(page1.items.every((s) => s.source === "a")).toBe(true);
    expect(page1.hasMore).toBe(true);

    const page2 = await reg.searchSymbolsPage("", 20, 20);
    expect(page2.items).toHaveLength(15);
    expect(page2.items.slice(0, 5).every((s) => s.source === "a")).toBe(true);
    expect(page2.items.slice(5).every((s) => s.source === "b")).toBe(true);
    expect(page2.complete).toBe(true);
    expect(page2.hasMore).toBe(false);
    expect(page2.total).toBe(35);
  });


  it("expires lazy browse indexes so listings can refresh", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      const source = makeSource("a", ["X"]);
      const listSpy = vi.spyOn(source, "listFilteredSymbols");
      const reg = new DatafeedRegistry([source]);

      await reg.searchSymbolsPage("", 0, 20);
      await reg.searchSymbolsPage("", 0, 20);
      expect(listSpy).toHaveBeenCalledTimes(1);

      vi.setSystemTime(1_000 + 30 * 60_000 + 1);
      await reg.searchSymbolsPage("", 0, 20);
      expect(listSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });



  it("serializes concurrent first-page indexing for the same query", async () => {
    const source = makeSource("a", Array.from({ length: 25 }, (_, i) => `A${i}`));
    const listSpy = vi.spyOn(source, "listFilteredSymbols");
    const reg = new DatafeedRegistry([source]);

    const [first, second] = await Promise.all([
      reg.searchSymbolsPage("", 0, 20),
      reg.searchSymbolsPage("", 0, 20),
    ]);

    expect(first.items.map((s) => s.ticker)).toEqual(second.items.map((s) => s.ticker));
    expect(first.items).toHaveLength(20);
    expect(listSpy).toHaveBeenCalledTimes(1);
  });



  it("routes depth subscriptions and reports unsupported sources", () => {
    const withDepth = makeSource("a", ["X"]);
    const unsubscribe = vi.fn();
    withDepth.subscribeDepth = vi.fn(() => unsubscribe);
    const withoutDepth = makeSource("b", ["Y"]);
    const reg = new DatafeedRegistry([withDepth, withoutDepth]);

    expect(reg.supportsDepth({ ticker: "X", source: "a" })).toBe(true);
    expect(reg.supportsDepth({ ticker: "Y", source: "b" })).toBe(false);

    const callback = vi.fn();
    const stop = reg.subscribeDepth({ ticker: "X", source: "a" }, callback);
    expect(withDepth.subscribeDepth).toHaveBeenCalledOnce();
    stop();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(typeof reg.subscribeDepth({ ticker: "Y", source: "b" }, callback)).toBe("function");
  });


  it("propagates caller cancellation from fanned-out search", async () => {
    const reg = new DatafeedRegistry([makeSource("a", ["X"])]);
    const controller = new AbortController();
    const pending = reg.searchSymbols("", controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

});
