/*
 * Pure decision logic for the TickHarbor service worker.
 *
 * This file deliberately has NO dependency on service-worker APIs so it can be
 * unit-tested in Node (see src/pwa/sw-core.test.ts). It is not served as a
 * standalone runtime artifact: scripts/build-sw.mjs inlines it into the
 * generated dist/sw.js. It must stay dependency-free, ES5-ish browser JavaScript
 * and must not use `import`/`export` (classic script, shared with the worker).
 *
 * Design contract enforced here (see docs/PWA.md):
 *  - Only same-origin GET requests are ever considered for caching.
 *  - Cross-origin requests (exchange REST APIs) are always passed through
 *    untouched; WebSocket traffic never reaches the fetch handler at all.
 *  - Market data is therefore never cached or replayed in a way that could be
 *    mistaken for live data.
 */
(function (global) {
  "use strict"

  var CACHE_PREFIX = "th-shell-"

  /**
   * Stable cache key for a URL: origin + pathname, no query string or hash.
   * Static assets in dist/ are content-hashed or immutable paths, so ignoring
   * the query string is safe and avoids cache misses from harmless parameters.
   */
  function normalizeUrlKey(urlString) {
    var url = new URL(urlString)
    return url.origin + url.pathname
  }

  /**
   * Resolve scope-relative precache entries (e.g. "assets/index-a1b2.js") into
   * absolute URL strings keyed to the service worker registration scope. This
   * keeps the worker correct under GitHub Pages subpath deployment, where the
   * scope is "/<repo>/" instead of "/".
   */
  function resolvePrecacheKeys(entries, scope) {
    return entries.map(function (entry) {
      return normalizeUrlKey(new URL(entry, scope).href)
    })
  }

  /**
   * Classify an incoming fetch event request.
   *
   * @param {object} input
   * @param {string} input.method        request method (e.g. "GET")
   * @param {string} input.url           absolute request URL
   * @param {string} input.mode          request mode (e.g. "navigate", "no-cors")
   * @param {string} input.scopeOrigin   origin of the service worker scope
   * @param {Set<string>} input.precacheKeys  set of normalized precache keys
   * @returns {{type: string, key?: string}} one of:
   *   - { type: "navigation" }           same-origin GET navigation request
   *   - { type: "precache", key }        same-origin GET for a precached asset
   *   - { type: "passthrough" }          anything else — never intercepted:
   *       cross-origin (exchange REST APIs, CDNs), non-GET, or unknown paths
   */
  function classifyRequest(input) {
    if (input.method !== "GET") return { type: "passthrough" }
    var url
    try {
      url = new URL(input.url)
    } catch (_err) {
      return { type: "passthrough" }
    }
    if (url.origin !== input.scopeOrigin) return { type: "passthrough" }
    if (input.mode === "navigate") return { type: "navigation" }
    var key = normalizeUrlKey(input.url)
    if (input.precacheKeys && input.precacheKeys.has(key)) {
      return { type: "precache", key: key }
    }
    return { type: "passthrough" }
  }

  /**
   * Cache key of the offline navigation fallback document (the app shell),
   * resolved against the registration scope so subpath deployments work.
   */
  function navigationFallbackKey(scope) {
    return normalizeUrlKey(new URL("index.html", scope).href)
  }

  /**
   * Whether a Cache Storage entry may be deleted during activation.
   * Only caches belonging to this app (th-shell-*) other than the current one
   * are removed; anything else is left untouched.
   */
  function shouldDeleteCache(cacheName, currentCacheName) {
    return cacheName.indexOf(CACHE_PREFIX) === 0 && cacheName !== currentCacheName
  }

  /**
   * Offline fallback HTML used when the browser is offline AND the app shell
   * is not available in the cache (for example after storage eviction). It is
   * intentionally explicit about the situation instead of mimicking the app:
   * the user must never be led to believe they are looking at live market data.
   */
  function buildOfflineFallbackHtml() {
    return (
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />" +
      "<title>TickHarbor — offline</title>" +
      "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
      "background:#0b1220;color:#e2e8f0;font-family:system-ui,sans-serif}" +
      "main{max-width:34rem;padding:2rem;text-align:center}h1{font-size:1.25rem}" +
      "p{color:#94a3b8;line-height:1.5}</style></head><body><main>" +
      "<h1>You are offline</h1>" +
      "<p>TickHarbor could not be loaded because the app shell is not available in " +
      "this browser&rsquo;s cache yet, and the network is unreachable.</p>" +
      "<p>No market data is being displayed or updated. Reconnect to the internet " +
      "and reload the page.</p>" +
      "</main></body></html>"
    )
  }

  var api = {
    CACHE_PREFIX: CACHE_PREFIX,
    normalizeUrlKey: normalizeUrlKey,
    resolvePrecacheKeys: resolvePrecacheKeys,
    classifyRequest: classifyRequest,
    navigationFallbackKey: navigationFallbackKey,
    shouldDeleteCache: shouldDeleteCache,
    buildOfflineFallbackHtml: buildOfflineFallbackHtml,
  }

  global.TickHarborSWCore = api
})(typeof self !== "undefined" ? self : globalThis)
