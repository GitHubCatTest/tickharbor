import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { RefreshCw, WifiOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { registerAppServiceWorker, watchForUpdates, type ApplyUpdate } from "./registration"

/**
 * PWA status surfaces, mounted once next to the app root:
 *
 *  1. Offline banner — shown whenever the browser reports it is offline. It
 *     exists so the cached app shell is never mistaken for a live terminal:
 *     market data is not updating while this is visible and any still-visible
 *     prices are stale.
 *  2. Update prompt — shown when a new service worker (i.e. a new app shell)
 *     is installed and waiting. Applying it reloads every controlled tab onto
 *     the fully precached new shell; dismissing it defers the update until all
 *     tabs are closed, which is equally safe.
 */
export function PwaStatus() {
  const { t } = useTranslation("common")
  const [offline, setOffline] = useState(() =>
    typeof navigator === "undefined" ? false : !navigator.onLine
  )
  const [applyUpdate, setApplyUpdate] = useState<ApplyUpdate | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)

  useEffect(() => {
    const handleOnline = () => setOffline(false)
    const handleOffline = () => setOffline(true)
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  useEffect(() => {
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void registerAppServiceWorker().then((registration) => {
      if (!registration || cancelled) return
      unsubscribe = watchForUpdates(
        registration,
        {
          hasController: () => Boolean(navigator.serviceWorker.controller),
          onControllerChange: (listener) => {
            navigator.serviceWorker.addEventListener("controllerchange", listener)
            return () => navigator.serviceWorker.removeEventListener("controllerchange", listener)
          },
        },
        (apply) => setApplyUpdate(() => apply)
      )
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  const showUpdate = applyUpdate !== null && !updateDismissed
  if (!offline && !showUpdate) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4">
      {showUpdate && (
        <div
          role="status"
          className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-md border border-border bg-background/95 p-3 shadow-lg backdrop-blur"
        >
          <RefreshCw className="size-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{t("pwa.update_available_title")}</p>
            <p className="text-muted-foreground">{t("pwa.update_available_body")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" onClick={() => applyUpdate()}>
              {t("pwa.reload")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setUpdateDismissed(true)}>
              {t("pwa.dismiss")}
            </Button>
          </div>
        </div>
      )}
      {offline && (
        <div
          role="alert"
          className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 shadow-lg backdrop-blur"
        >
          <WifiOff className="size-4 shrink-0 text-amber-500" aria-hidden />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-amber-600 dark:text-amber-400">{t("pwa.offline_title")}</p>
            <p className="text-muted-foreground">{t("pwa.offline_body")}</p>
          </div>
        </div>
      )}
    </div>
  )
}
