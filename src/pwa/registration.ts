/**
 * Service worker registration and update-flow logic.
 *
 * The pure functions in this file (URL joining, capability checks, update
 * detection predicates) are unit-tested in registration.test.ts. The impure
 * registration wiring is thin and side-effect-only. See docs/PWA.md.
 */

export interface ServiceWorkerSupport {
  hasServiceWorker: boolean
  isSecureContext: boolean
  isProduction: boolean
}

/**
 * The worker is only registered in production builds on secure contexts.
 * Registering in development would cache dev-server artifacts and fight HMR.
 */
export function canRegisterServiceWorker(support: ServiceWorkerSupport): boolean {
  return support.hasServiceWorker && support.isSecureContext && support.isProduction
}

/** Join a base URL ("/" or "/repo/") with a path, normalizing slashes. */
export function joinBaseUrl(baseUrl: string, path: string): string {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`
  return base + path.replace(/^\/+/, "")
}

/** Absolute path of the service worker script for a given Vite base URL. */
export function getServiceWorkerUrl(baseUrl: string): string {
  return joinBaseUrl(baseUrl, "sw.js")
}

/**
 * Registration scope for a given base URL. Explicitly derived from the base
 * rather than relying on the script-location default so a misconfiguration
 * fails loudly instead of silently scoping outside the deployment subpath.
 */
export function getServiceWorkerScope(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`
}

/**
 * An update should only be offered when there is both a waiting worker AND an
 * existing controller. Without a controller this is a first install, and the
 * waiting worker would activate on its own once tabs close — there is nothing
 * to "update" from the user's point of view.
 */
export function shouldOfferUpdate(hasController: boolean, hasWaitingWorker: boolean): boolean {
  return hasController && hasWaitingWorker
}

export type ApplyUpdate = () => void

/**
 * Watch a registration for updated workers. Calls `onUpdateAvailable` with an
 * idempotent apply function once a new worker is fully installed and waiting.
 * Applying posts SKIP_WAITING; the actual reload happens in `onControllerChange`
 * so the page never runs against a shell version mix. Returns an unsubscribe.
 */
export function watchForUpdates(
  registration: Pick<
    ServiceWorkerRegistration,
    "waiting" | "installing" | "addEventListener" | "removeEventListener"
  >,
  controller: {
    hasController: () => boolean
    onControllerChange: (listener: () => void) => () => void
  },
  onUpdateAvailable: (applyUpdate: ApplyUpdate) => void
): () => void {
  let notified = false

  const maybeNotify = () => {
    if (notified) return
    if (shouldOfferUpdate(controller.hasController(), Boolean(registration.waiting))) {
      notified = true
      let applied = false
      onUpdateAvailable(() => {
        if (applied) return
        applied = true
        registration.waiting?.postMessage({ type: "SKIP_WAITING" })
      })
    }
  }

  const onUpdateFound = () => {
    const installing = registration.installing
    if (!installing) return
    installing.addEventListener("statechange", () => {
      if (installing.state === "installed") {
        maybeNotify()
      }
    })
  }

  registration.addEventListener("updatefound", onUpdateFound)
  // An update may already be waiting from before this page load.
  maybeNotify()

  // Once the new worker takes control, every controlled tab must reload onto
  // it: the old in-memory page can reference lazy chunks that only exist in
  // the new shell. Reloading immediately is what makes mixing impossible.
  let reloading = false
  const removeControllerListener = controller.onControllerChange(() => {
    if (reloading) return
    reloading = true
    if (typeof window !== "undefined") window.location.reload()
  })

  return () => {
    registration.removeEventListener("updatefound", onUpdateFound)
    removeControllerListener()
  }
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null

/**
 * Register the app service worker (idempotent). No-op outside production,
 * insecure contexts, or browsers without service worker support.
 */
export function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!registrationPromise) {
    registrationPromise = (async () => {
      if (
        typeof navigator === "undefined" ||
        typeof window === "undefined" ||
        !canRegisterServiceWorker({
          hasServiceWorker: "serviceWorker" in navigator,
          isSecureContext: window.isSecureContext,
          isProduction: import.meta.env.PROD,
        })
      ) {
        return null
      }
      const baseUrl = import.meta.env.BASE_URL || "/"
      return navigator.serviceWorker.register(getServiceWorkerUrl(baseUrl), {
        scope: getServiceWorkerScope(baseUrl),
      })
    })().catch((error) => {
      // Registration failure must never break the app itself.
      console.warn("Service worker registration failed", error)
      return null
    })
  }
  return registrationPromise
}
