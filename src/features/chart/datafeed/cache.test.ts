import { describe, expect, it, vi } from "vitest";
import { InFlightCache, UniverseCache } from "./cache";

describe("UniverseCache", () => {
  it("shares one in-flight universe request across callers", async () => {
    const cache = new UniverseCache<string>({ fallback: ["fallback"] });
    const loader = vi.fn(async () => ["BTC"]);
    const [a, b] = await Promise.all([cache.load(loader), cache.load(loader)]);
    expect(a).toEqual(["BTC"]);
    expect(b).toEqual(["BTC"]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("caller cancellation rejects that caller without cancelling the shared load", async () => {
    const cache = new UniverseCache<string>({ fallback: ["fallback"] });
    let finish!: (value: string[]) => void;
    const loader = vi.fn(() => new Promise<string[]>((resolve) => {
      finish = resolve;
    }));

    const controller = new AbortController();
    const cancelled = cache.load(loader, controller.signal);
    const active = cache.load(loader);
    controller.abort();

    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    finish(["BTC"]);
    await expect(active).resolves.toEqual(["BTC"]);
    expect(loader).toHaveBeenCalledTimes(1);
    await expect(cache.load(loader)).resolves.toEqual(["BTC"]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("backs off after failures while serving the fallback", async () => {
    const cache = new UniverseCache<string>({ fallback: ["fallback"] });
    const loader = vi.fn(async () => {
      throw new Error("network down");
    });

    await expect(cache.load(loader)).resolves.toEqual(["fallback"]);
    await expect(cache.load(loader)).resolves.toEqual(["fallback"]);
    expect(loader).toHaveBeenCalledTimes(1);
  });


  it("honors an already-aborted caller even when cached data is available", async () => {
    const cache = new UniverseCache<string>({ fallback: ["fallback"] });
    await cache.load(async () => ["BTC"]);
    const controller = new AbortController();
    controller.abort();

    await expect(cache.load(async () => ["BTC"], controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

});

describe("InFlightCache", () => {
  it("deduplicates identical concurrent requests only while they are pending", async () => {
    const cache = new InFlightCache();
    const factory = vi.fn(async () => 42);
    const [a, b] = await Promise.all([cache.load("k", factory), cache.load("k", factory)]);
    expect([a, b]).toEqual([42, 42]);
    expect(factory).toHaveBeenCalledTimes(1);

    await cache.load("k", factory);
    expect(factory).toHaveBeenCalledTimes(2);
  });
});