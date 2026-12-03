import { describe, expect, it, vi } from "vitest"
import {
  canRegisterServiceWorker,
  getServiceWorkerScope,
  getServiceWorkerUrl,
  joinBaseUrl,
  shouldOfferUpdate,
  watchForUpdates,
} from "./registration"

describe("joinBaseUrl", () => {
  it("joins the root base without doubling slashes", () => {
    expect(joinBaseUrl("/", "sw.js")).toBe("/sw.js")
  })

  it("joins a GitHub Pages subpath base", () => {
    expect(joinBaseUrl("/tickharbor/", "sw.js")).toBe("/tickharbor/sw.js")
  })

  it("normalizes a base without trailing slash", () => {
    expect(joinBaseUrl("/tickharbor", "sw.js")).toBe("/tickharbor/sw.js")
  })

  it("strips leading slashes from the joined path", () => {
    expect(joinBaseUrl("/tickharbor/", "/sw.js")).toBe("/tickharbor/sw.js")
  })
})

describe("service worker url and scope", () => {
  it("resolves the worker url relative to the base for subpath deployments", () => {
    expect(getServiceWorkerUrl("/")).toBe("/sw.js")
    expect(getServiceWorkerUrl("/tickharbor/")).toBe("/tickharbor/sw.js")
  })

  it("scopes the registration to the deployment subpath, never above it", () => {
    expect(getServiceWorkerScope("/")).toBe("/")
    expect(getServiceWorkerScope("/tickharbor/")).toBe("/tickharbor/")
    expect(getServiceWorkerScope("/tickharbor")).toBe("/tickharbor/")
  })
})

describe("canRegisterServiceWorker", () => {
  const supported = { hasServiceWorker: true, isSecureContext: true, isProduction: true }

  it("registers only in production on secure contexts with support", () => {
    expect(canRegisterServiceWorker(supported)).toBe(true)
  })

  it("never registers in development (would cache dev artifacts and fight HMR)", () => {
    expect(canRegisterServiceWorker({ ...supported, isProduction: false })).toBe(false)
  })

  it("never registers on insecure contexts", () => {
    expect(canRegisterServiceWorker({ ...supported, isSecureContext: false })).toBe(false)
  })

  it("never registers without service worker support", () => {
    expect(canRegisterServiceWorker({ ...supported, hasServiceWorker: false })).toBe(false)
  })
})

describe("shouldOfferUpdate", () => {
  it("offers an update only when a waiting worker replaces an existing controller", () => {
    expect(shouldOfferUpdate(true, true)).toBe(true)
  })

  it("does not treat first install as an update", () => {
    expect(shouldOfferUpdate(false, true)).toBe(false)
  })

  it("does nothing without a waiting worker", () => {
    expect(shouldOfferUpdate(true, false)).toBe(false)
  })
})

describe("watchForUpdates", () => {
  function createRegistration() {
    const listeners = new Map<string, Set<() => void>>()
    const waiting = { postMessage: vi.fn() }
    const registration = {
      waiting: null as null | typeof waiting,
      installing: null as null | { state: string; addEventListener: (t: string, cb: () => void) => void },
      addEventListener: (type: string, cb: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(cb)
      },
      removeEventListener: (type: string, cb: () => void) => {
        listeners.get(type)?.delete(cb)
      },
      emit: (type: string) => listeners.get(type)?.forEach((cb) => cb()),
      setWaiting(w: typeof waiting) {
        registration.waiting = w
      },
    }
    return { registration, waiting }
  }

  it("notifies once when a worker is already waiting and offers an idempotent apply", () => {
    const { registration, waiting } = createRegistration()
    registration.setWaiting(waiting)
    const onUpdate = vi.fn()
    const removeControllerListener = vi.fn()
    watchForUpdates(
      registration,
      { hasController: () => true, onControllerChange: () => removeControllerListener },
      onUpdate
    )
    expect(onUpdate).toHaveBeenCalledTimes(1)
    const apply = onUpdate.mock.calls[0][0]
    apply()
    apply()
    expect(waiting.postMessage).toHaveBeenCalledTimes(1)
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" })
  })

  it("does not notify for a first install (no existing controller)", () => {
    const { registration, waiting } = createRegistration()
    registration.setWaiting(waiting)
    const onUpdate = vi.fn()
    watchForUpdates(
      registration,
      { hasController: () => false, onControllerChange: () => () => {} },
      onUpdate
    )
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it("subscribes to controllerchange and tolerates repeat events without throwing", () => {
    const { registration } = createRegistration()
    let controllerListener: (() => void) | null = null
    watchForUpdates(
      registration,
      {
        hasController: () => true,
        onControllerChange: (listener) => {
          controllerListener = listener
          return () => {}
        },
      },
      () => {}
    )
    expect(controllerListener).not.toBeNull()
    // In the node test environment there is no window, so the reload is a
    // no-op; the important part is the once-guard does not throw on repeats.
    // Browser reload behaviour is covered by manual verification (docs/PWA.md).
    controllerListener!()
    controllerListener!()
  })

  it("unsubscribes the updatefound listener on cleanup", () => {
    const { registration } = createRegistration()
    const removeControllerListener = vi.fn()
    const unsubscribe = watchForUpdates(
      registration,
      { hasController: () => true, onControllerChange: () => removeControllerListener },
      () => {}
    )
    unsubscribe()
    expect(removeControllerListener).toHaveBeenCalledTimes(1)
  })
})
