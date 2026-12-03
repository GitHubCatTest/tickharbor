# PWA, offline shell and update lifecycle

TickHarbor is installable as a Progressive Web App and keeps working as a
**cached shell** when the network drops. This document describes exactly what
is cached, what is never cached, and how updates are rolled out without
mixing incompatible shell versions.

## Pieces

| File | Role |
| --- | --- |
| `public/manifest.webmanifest` | Installable metadata. All URLs are relative so the manifest is correct under the GitHub Pages subpath (`/<repo>/`). |
| `public/icons/pwa-*.png`, `public/icons/apple-touch-icon.png` | Generated icons (see `scripts/generate-icons.mjs`, no external dependencies). |
| `public/sw-core.js` | Pure decision logic (request classification, fallback key, cache eviction rules). No service-worker APIs, unit-tested in `src/pwa/sw-core.test.ts`. |
| `public/sw.js` | Service worker **template**. Tokens are replaced at build time. |
| `scripts/build-sw.mjs` | Runs after `vite build`; inlines `sw-core.js`, stamps the content-hash version and precache manifest, writes `dist/sw.js`. |
| `src/pwa/registration.ts` | Registration and update-flow wiring (pure parts unit-tested). |
| `src/pwa/PwaStatus.tsx` | Offline banner + update prompt UI. |

## What is cached

Everything the app shell needs, precached atomically at install time: the
content-hashed JS/CSS bundles, `index.html`, fonts, icons, the manifest and
the i18n locale files — essentially all of `dist/` except the worker files
themselves and the unreferenced `preview.jpg` (~3.8 MB total at the time of
writing).

- **Static assets** (`js/css/fonts/locales/...`) are served **cache-first**.
  They are content-hashed or immutable for the lifetime of one shell version,
  so a cache hit can never be a stale incompatible copy.
- **Navigations** are **network-first**: a connected client always receives
  the freshest `index.html`. Only when the network fails does the worker serve
  the precached shell — which is guaranteed consistent with the precached
  assets it references, because old caches are only deleted when the new
  worker activates.

## What is never cached

- **Exchange REST APIs** (Binance, Bitget, Hyperliquid, …) are cross-origin.
  The fetch handler only ever intercepts same-origin GET requests; everything
  else is passed through untouched.
- **WebSocket streams** do not pass through the service worker fetch handler
  at all, by platform design.
- There are **no authenticated/private endpoints** in this app; nothing of the
  sort can be cached.

In other words: no market data is ever served from cache. When the browser is
offline the chart simply stops updating, and the offline banner
(`common:pwa.offline_*`) states explicitly that visible prices are stale and
must not be relied on. If the shell itself is unavailable (first visit
offline, or storage eviction), the worker returns a plain 503 HTML page that
says so — it never imitates a working terminal.

## Update lifecycle

1. The browser detects a byte-different `sw.js` (the content-hash version is
   embedded, so any build difference counts).
2. The new worker installs and precaches the **complete** new shell. If any
   asset fails to cache, installation fails atomically and the previous worker
   keeps serving its consistent old shell. The new worker then **waits** — it
   does not take over automatically.
3. `src/pwa/registration.ts` detects the waiting worker and shows the update
   prompt (`common:pwa.update_*`). The user can:
   - **Reload**: the page posts `SKIP_WAITING`; the new worker activates, is
     automatically re-associated with controlled clients, and every tab
     reloads onto the fully precached new shell via `controllerchange`. No tab
     ever runs old in-memory code against a partially-new shell.
   - **Not now**: nothing happens. The update applies naturally once every tab
     of the old version is closed — equally safe, because activation (and old
     cache deletion) only happens when no old-version clients remain, or when
     the user has just consented to reload.
4. On activation the worker deletes only outdated `th-shell-*` caches — never
   foreign caches.

This deliberately avoids the common `skipWaiting` + `clients.claim()` +
fire-and-forget pattern, which can strand open tabs that lazy-load chunks
(this app lazy-loads several panels) of a shell version whose cache was just
deleted.

## GitHub Pages subpath deployment

- The worker script URL and registration scope are derived from Vite's
  `BASE_URL` (`getServiceWorkerUrl`/`getServiceWorkerScope`), so a `BASE_PATH`
  of `/<repo>/` yields `/<repo>/sw.js` scoped to `/<repo>/`.
- The precache manifest stores scope-relative paths and resolves them against
  `self.registration.scope` at runtime; `index.html` references the manifest
  and icons relatively.

### Known pre-existing limitation (not introduced here)

`src/styles/index.css` references fonts with absolute paths (`/fonts/...`),
which resolve outside the subpath on GitHub Pages. This predates the PWA work
and is unrelated to the service worker; the shell remains functional with
fallback fonts.

## Verifying manually

```bash
pnpm build          # generates dist/sw.js (check the logged version + count)
pnpm preview        # serve dist/
```

Then in the browser:

1. DevTools → Application → Service Workers: worker active, scope correct.
2. Application → Manifest: installability check passes (192/512 icons).
3. Go offline (Network tab → Offline), reload: shell loads, offline banner
   appears, chart does not pretend to be live.
4. `curl -s http://localhost:4173/sw.js | head` — no `__` template tokens.

## Tests

- `src/pwa/registration.test.ts` — URL/scope joining, capability gating,
  update-offer predicate, watcher behaviour.
- `src/pwa/sw-core.test.ts` — runs the real `public/sw-core.js`: request
  classification (including cross-origin exchange APIs never being
  intercepted), navigation fallback resolution, cache eviction rules, offline
  fallback copy.
