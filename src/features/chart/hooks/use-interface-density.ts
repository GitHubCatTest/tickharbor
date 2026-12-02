import { useCallback, useEffect, useSyncExternalStore } from "react"
import {
  loadPersisted,
  savePersisted,
} from "@/features/chart/hooks/use-persistent-state"

export const INTERFACE_DENSITIES = ["compact", "default", "comfortable"] as const
export type InterfaceDensity = (typeof INTERFACE_DENSITIES)[number]
export const DEFAULT_INTERFACE_DENSITY: InterfaceDensity = "default"
export const INTERFACE_DENSITY_STORAGE_KEY = "ui.density"

const INTERFACE_DENSITY_EVENT = "tickharbor:interface-density-change"

export function normalizeInterfaceDensity(value: unknown): InterfaceDensity {
  return INTERFACE_DENSITIES.includes(value as InterfaceDensity)
    ? (value as InterfaceDensity)
    : DEFAULT_INTERFACE_DENSITY
}

function readInterfaceDensity(): InterfaceDensity {
  if (typeof window === "undefined") return DEFAULT_INTERFACE_DENSITY
  return normalizeInterfaceDensity(
    loadPersisted<unknown>(INTERFACE_DENSITY_STORAGE_KEY, DEFAULT_INTERFACE_DENSITY),
  )
}

function getServerInterfaceDensity(): InterfaceDensity {
  return DEFAULT_INTERFACE_DENSITY
}

function applyInterfaceDensity(density: InterfaceDensity) {
  if (typeof document === "undefined") return
  document.documentElement.dataset.thDensity = density
}

function clearInterfaceDensity() {
  if (typeof document === "undefined") return
  document.documentElement.removeAttribute("data-th-density")
}

let interfaceDensityApplications = 0

function notifyInterfaceDensityChange() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(INTERFACE_DENSITY_EVENT))
}

function writeInterfaceDensity(value: InterfaceDensity) {
  const density = normalizeInterfaceDensity(value)
  savePersisted(INTERFACE_DENSITY_STORAGE_KEY, density)
  applyInterfaceDensity(density)
  notifyInterfaceDensityChange()
}

function subscribeInterfaceDensity(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => undefined

  const onStorage = (event: StorageEvent) => {
    if (event.key == null || event.key.endsWith(INTERFACE_DENSITY_STORAGE_KEY)) {
      onStoreChange()
    }
  }

  window.addEventListener(INTERFACE_DENSITY_EVENT, onStoreChange)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(INTERFACE_DENSITY_EVENT, onStoreChange)
    window.removeEventListener("storage", onStorage)
  }
}

export function useInterfaceDensity() {
  const density = useSyncExternalStore(
    subscribeInterfaceDensity,
    readInterfaceDensity,
    getServerInterfaceDensity,
  )

  useEffect(() => {
    interfaceDensityApplications += 1
    return () => {
      interfaceDensityApplications -= 1
      if (interfaceDensityApplications === 0) {
        clearInterfaceDensity()
      }
    }
  }, [])

  useEffect(() => {
    applyInterfaceDensity(density)
  }, [density])

  const setDensity = useCallback((next: InterfaceDensity) => {
    writeInterfaceDensity(next)
  }, [])

  return [density, setDensity] as const
}
