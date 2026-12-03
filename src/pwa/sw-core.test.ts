// @ts-nocheck — public/sw-core.js is a plain classic script without types.
import { beforeAll, describe, expect, it } from "vitest"

// sw-core.js is a classic browser script exposing a global; importing it for
// side effects installs the same object the service worker uses at runtime.
let core
let PRECACHE_KEYS

beforeAll(async () => {
  await import("../../public/sw-core.js")
  core = globalThis.TickHarborSWCore
  PRECACHE_KEYS = new Set(
    core.resolvePrecacheKeys(["index.html", "assets/index-a1b2.js", "assets/index-c3d4.css"], SCOPE)
  )
})

const SCOPE = "https://example.github.io/tickharbor/"
const SCOPE_ORIGIN = "https://example.github.io"

function classify(overrides) {
  return core.classifyRequest({
    method: "GET",
    url: "https://example.github.io/tickharbor/",
    mode: "cors",
    scopeOrigin: SCOPE_ORIGIN,
    precacheKeys: PRECACHE_KEYS,
    ...overrides,
  })
}

describe("sw-core module loading", () => {
  it("exposes the pure API as a global", () => {
    expect(core).toBeDefined()
    expect(typeof core.classifyRequest).toBe("function")
  })
})

describe("resolvePrecacheKeys", () => {
  it("resolves entries against the registration scope (subpath-safe)", () => {
    expect(core.resolvePrecacheKeys(["assets/x.js"], SCOPE)).toEqual([
      "https://example.github.io/tickharbor/assets/x.js",
    ])
  })

  it("strips query strings and hashes from keys", () => {
    expect(core.resolvePrecacheKeys(["assets/x.js?v=1#frag"], SCOPE)).toEqual([
      "https://example.github.io/tickharbor/assets/x.js",
    ])
  })
})

describe("classifyRequest", () => {
  it("treats same-origin GET navigations as navigations", () => {
    expect(
      classify({ url: "https://example.github.io/tickharbor/chart?x=1", mode: "navigate" })
    ).toEqual({ type: "navigation" })
  })

  it("serves precached shell assets from cache by normalized key", () => {
    const result = classify({
      url: "https://example.github.io/tickharbor/assets/index-a1b2.js",
      mode: "cors",
    })
    expect(result.type).toBe("precache")
    expect(result.key).toBe("https://example.github.io/tickharbor/assets/index-a1b2.js")
  })

  it("matches precache keys even when the request carries a query string", () => {
    const result = classify({
      url: "https://example.github.io/tickharbor/assets/index-a1b2.js?x=1",
    })
    expect(result.type).toBe("precache")
  })

  it("never intercepts cross-origin requests such as exchange REST APIs", () => {
    for (const url of [
      "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT",
      "https://api.bitget.com/api/v2/spot/market/tickers",
      "https://api.hyperliquid.xyz/info",
    ]) {
      expect(classify({ url }).type).toBe("passthrough")
    }
  })

  it("never intercepts non-GET requests", () => {
    expect(
      classify({
        method: "POST",
        url: "https://example.github.io/tickharbor/assets/index-a1b2.js",
      }).type
    ).toBe("passthrough")
  })

  it("passes through same-origin URLs that are not part of the shell", () => {
    expect(
      classify({ url: "https://example.github.io/tickharbor/assets/unknown.js" }).type
    ).toBe("passthrough")
  })

  it("never mistakes a cross-origin navigation for an app navigation", () => {
    expect(classify({ url: "https://evil.example/", mode: "navigate" }).type).toBe("passthrough")
  })

  it("handles invalid URLs without throwing", () => {
    expect(classify({ url: "not a url" }).type).toBe("passthrough")
  })
})

describe("navigationFallbackKey", () => {
  it("points at the shell document within the registration scope", () => {
    expect(core.navigationFallbackKey(SCOPE)).toBe(
      "https://example.github.io/tickharbor/index.html"
    )
  })

  it("works for root-scope deployments too", () => {
    expect(core.navigationFallbackKey("https://example.com/")).toBe(
      "https://example.com/index.html"
    )
  })
})

describe("shouldDeleteCache", () => {
  it("deletes only outdated versions of this app's shell cache", () => {
    expect(core.shouldDeleteCache("th-shell-old123", "th-shell-new456")).toBe(true)
  })

  it("keeps the current cache", () => {
    expect(core.shouldDeleteCache("th-shell-new456", "th-shell-new456")).toBe(false)
  })

  it("never touches foreign caches", () => {
    expect(core.shouldDeleteCache("other-app-cache", "th-shell-new456")).toBe(false)
    expect(core.shouldDeleteCache("workbox-precache", "th-shell-new456")).toBe(false)
  })
})

describe("buildOfflineFallbackHtml", () => {
  it("is explicit about being offline instead of mimicking the terminal", () => {
    const html = core.buildOfflineFallbackHtml()
    expect(html).toContain("You are offline")
    expect(html).toContain("No market data is being displayed")
    expect(html).not.toContain("price")
  })
})
