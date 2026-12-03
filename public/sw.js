/*
 * TickHarbor service worker — TEMPLATE.
 *
 * This file is the source template. During `pnpm build`, scripts/build-sw.mjs
 * injects the cache version, the precache manifest and the inlined contents of
 * public/sw-core.js, then writes the result to dist/sw.js. Never edit the dist
 * copy. See docs/PWA.md for the full lifecycle and caching contract.
 *
 * Honesty / safety contract:
 *  - Only same-origin GET requests are intercepted. Exchange REST APIs are
 *    cross-origin and are never cached; WebSocket connections do not pass
 *    through the fetch handler at all. No market data is ever served from
 *    cache in a way that could be mistaken for live data.
 *  - Navigations are network-first so a connected client always receives the
 *    newest shell; the cache is only an offline fallback.
 *  - Updates are user-consented: the worker waits until the app posts
 *    SKIP_WAITING (or all clients close) before activating, so an open tab
 *    never silently loses access to the lazy chunks of the shell version it
 *    was loaded from. Once activated, the client reloads onto the fully
 *    precached new shell — no stale/incompatible mixing.
 */
"use strict";

/* The build inlines public/sw-core.js here. The leading semicolon in the
   injected source boundary is load-bearing: without it the IIFE below would
   be parsed as a call of the preceding string literal. */
;
/*__SW_CORE_INLINE__*/

var CACHE_VERSION = "__CACHE_VERSION__"
var PRECACHE_CACHE_NAME = "th-shell-" + CACHE_VERSION

var PRECACHE_ENTRIES = (function () {
  try {
    return JSON.parse('__PRECACHE_MANIFEST_JSON__')
  } catch (_err) {
    // Unprocessed template (dev server). Registering is disabled in dev, but
    // fail safe rather than throwing if someone registers it manually.
    return []
  }
})()

var core = self.TickHarborSWCore
var PRECACHE_KEYS = new Set(core.resolvePrecacheKeys(PRECACHE_ENTRIES, self.registration.scope))
var SCOPE_ORIGIN = new URL(self.registration.scope).origin

// ---------------------------------------------------------------------------
// Install: atomically precache the full app shell. If any asset is missing the
// installation fails and the previous worker keeps serving its consistent old
// shell — a partially cached shell is never activated.
// ---------------------------------------------------------------------------
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(PRECACHE_CACHE_NAME)
      .then(function (cache) {
        return cache.addAll(
          PRECACHE_ENTRIES.map(function (entry) {
            return new URL(entry, self.registration.scope).href
          })
        )
      })
      // Deliberately NO self.skipWaiting() here: activation is either consented
      // to by the user (SKIP_WAITING message) or happens naturally once every
      // tab of the previous version has closed. Both paths are safe.
  )
})

// ---------------------------------------------------------------------------
// Activate: remove outdated versions of OUR shell cache only. Safe in both
// activation paths: either no old-version clients exist (natural activation)
// or they are about to reload onto the new shell (consented update).
// No clients.claim(): first-install pages stay uncontrolled until their next
// navigation (avoiding a pointless reload), while already-controlled clients
// are re-associated automatically and learn about it via controllerchange.
// ---------------------------------------------------------------------------
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(
        names
          .filter(function (name) {
            return core.shouldDeleteCache(name, PRECACHE_CACHE_NAME)
          })
          .map(function (name) {
            return caches.delete(name)
          })
      )
    })
  )
})

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting()
  }
})

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------
self.addEventListener("fetch", function (event) {
  var classification = core.classifyRequest({
    method: event.request.method,
    url: event.request.url,
    mode: event.request.mode,
    scopeOrigin: SCOPE_ORIGIN,
    precacheKeys: PRECACHE_KEYS,
  })

  if (classification.type === "navigation") {
    event.respondWith(handleNavigation(event.request))
  } else if (classification.type === "precache") {
    event.respondWith(handlePrecached(event.request, classification.key))
  }
  // "passthrough": never intercepted — cross-origin market data APIs,
  // non-GET requests, and anything not part of the build shell.
})

// Navigations: network-first so online users always get the freshest shell.
// Offline, fall back to the precached shell of THIS worker's version — which is
// guaranteed consistent with the precached assets it references.
async function handleNavigation(request) {
  try {
    return await fetch(request)
  } catch (networkError) {
    var cache = await caches.open(PRECACHE_CACHE_NAME)
    var shell = await cache.match(core.navigationFallbackKey(self.registration.scope))
    if (shell) return shell
    // The shell itself is unavailable (e.g. storage eviction). Say so plainly
    // instead of serving anything that could pass for a working terminal.
    return new Response(core.buildOfflineFallbackHtml(), {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    })
  }
}

// Precached static assets: cache-first. Everything in the manifest is either
// content-hashed (js/css) or immutable for the lifetime of this shell version,
// so a cached hit can never be a stale incompatible copy. A miss means the
// cache was evicted or corrupted — fall back to the network honestly rather
// than inventing a response.
async function handlePrecached(request, key) {
  var cache = await caches.open(PRECACHE_CACHE_NAME)
  var cached = await cache.match(key)
  if (cached) return cached
  return fetch(request)
}
