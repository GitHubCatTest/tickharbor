import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { useSearchParams } from "react-router-dom"
import { useChartT } from "@/features/chart/hooks/use-chart-t"
import {
  ChartCanvas,
  KlinechartsUIProvider,
  useChartSync,
  useFullscreen,
  useKlinechartsUI,
  useKlinechartsUITheme,
  useKlinechartsUILoading,
} from "@/core/headless"
import { orderLineOverlay } from "@/features/chart/lib/order-line-overlay"
import {
  longPositionOverlay,
  shortPositionOverlay,
} from "@/features/chart/lib/position-overlays"
import { fixedRangeVolumeProfileOverlay } from "@/features/chart/lib/volume-profile/frvp-overlay"
import {
  datafeed as defaultDatafeedRegistry,
  defaultSymbol,
  type DatafeedRegistry,
  type PartialSymbolInfo,
  type TerminalPeriod,
} from "@/features/chart/datafeed"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { chartLocale } from "@/features/chart/utils/chart-locale"
import { ensureChartSymbolSource } from "@/features/chart/utils/chart-symbol-url"
import {
  resolveInitialChartBootstrap,
  syncChartSymbolToUrl,
} from "@/features/chart/utils/chart-url-state"
import {
  loadPersistedIndicators,
  savePersistedIndicatorLists,
} from "@/features/chart/utils/chart-indicator-persistence"
import { useSyncTheme } from "@/features/chart/hooks/use-sync-theme"
import { useChartDocumentTitle } from "@/features/chart/hooks/use-chart-document-title"
import {
  loadPersisted,
  savePersisted,
  usePersistentState,
} from "@/features/chart/hooks/use-persistent-state"
import { useInterfaceDensity } from "@/features/chart/hooks/use-interface-density"
import type { WorkspaceLayoutId } from "@/features/workspace/workspace-layout"
import { useWorkspaceKeyboardTarget } from "@/features/workspace/workspace-keyboard-routing"
import { Toolbar } from "./Toolbar"
import { DrawingSidebar } from "./DrawingSidebar"
import { DrawingPanelToggle } from "./DrawingPanelToggle"
import { ChartView } from "./ChartView"
import { RightDock } from "./RightDock"
import { StatusBar } from "./StatusBar"
import { TerminalBottomDock } from "@/features/terminal-panels/TerminalBottomDock"
import { KeyboardShortcuts } from "./KeyboardShortcuts"
import { ReplayControls } from "./ReplayControls"
import { TerminalActionsProvider } from "./actions"
import { ChartCandleTypesProvider } from "@/features/chart/hooks/use-chart-candle-types"
import { useChartTypeDataLoader } from "@/features/chart/hooks/use-chart-type-data-loader"
import { ensureChartTypeRendererIndicator } from "@/features/chart/lib/chart-types/time-series-controller"
import { ChartInteractionProvider } from "@/features/chart/context/chart-interaction-context"
import { ChartDrawingToolsProvider } from "@/features/chart/context/chart-drawing-tools-context"
import { useSharedDrawingHandoff } from "@/features/share/use-shared-drawing-handoff"

function ChartDocumentTitle({ appName }: { appName?: string }) {
  useChartDocumentTitle(appName)
  return null
}

function WorkspaceChartSyncBridge({ cellId }: { cellId: string }) {
  useChartSync({ cellId })
  return null
}

function CompactChartCanvas({ className }: { className?: string }) {
  const dataLoader = useChartTypeDataLoader()
  return (
    <ChartCanvas
      className={className}
      dataLoader={dataLoader}
      prepareChart={ensureChartTypeRendererIndicator}
    />
  )
}

function TerminalLayout({
  compact = false,
  appName,
  workspaceCellId,
  workspaceLayout,
  onWorkspaceLayoutChange,
}: {
  compact?: boolean
  appName?: string
  workspaceCellId?: string
  workspaceLayout?: WorkspaceLayoutId
  onWorkspaceLayoutChange?: (layout: WorkspaceLayoutId) => void
}) {
  const { i18n } = useChartT()
  const { containerRef } = useFullscreen()
  const { dispatch } = useKlinechartsUI()
  const { theme } = useKlinechartsUITheme()
  const { isLoading } = useKlinechartsUILoading()
  useSharedDrawingHandoff()
  const [showDrawing, setShowDrawing] = usePersistentState(
    "panel.drawing",
    true
  )

  useSyncTheme(theme)

  useEffect(() => {
    dispatch({ type: "SET_LOCALE", locale: chartLocale(i18n.language) })
  }, [i18n.language, dispatch])

  return (
    <div
      ref={containerRef as RefObject<HTMLDivElement>}
      className={cn("flex flex-col bg-background text-foreground", compact ? "h-full min-h-0" : "h-svh")}
    >
      {compact ? (
        <ChartCandleTypesProvider
          selectionStorageKey={
            workspaceCellId ? `workspace.${workspaceCellId}.candleType` : undefined
          }
        >
          <ChartDrawingToolsProvider>
            <ChartInteractionProvider>
              <TerminalActionsProvider workspaceCellId={workspaceCellId}>
                <header className="flex h-[36px] min-w-0 shrink-0 items-center overflow-hidden border-b border-border/80 px-1 bg-card/60">
                  <Toolbar compact />
                </header>

                <div className="relative z-0 min-h-0 flex-1 overflow-hidden">
                  <CompactChartCanvas className="absolute inset-0" />
                  {isLoading && (
                    <span className="pointer-events-none absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-4 border-muted border-t-primary" />
                  )}
                </div>

                <ReplayControls workspaceCellId={workspaceCellId} />
                <KeyboardShortcuts workspaceCellId={workspaceCellId} enableUndoRedo />
              </TerminalActionsProvider>
            </ChartInteractionProvider>
          </ChartDrawingToolsProvider>
        </ChartCandleTypesProvider>
      ) : (
        <ChartCandleTypesProvider>
          <ChartDrawingToolsProvider>
            <ChartInteractionProvider>
              <TerminalActionsProvider>
                <header className="flex h-[38px] min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b border-border/80 px-1.5 bg-card/60">
                  <DrawingPanelToggle
                    showDrawing={showDrawing}
                    onToggleDrawing={() => setShowDrawing((v) => !v)}
                  />
                  <Separator orientation="vertical" className="mx-1 hidden h-4 shrink-0 self-center sm:block" />
                  <Toolbar
                    workspaceLayout={workspaceLayout}
                    onWorkspaceLayoutChange={onWorkspaceLayoutChange}
                  />
                </header>

                <div className="flex flex-1 overflow-hidden">
                  {showDrawing && <DrawingSidebar />}

                  <div className="relative z-0 min-w-0 flex-1">
                    <ChartView className="absolute inset-0" />
                    {isLoading && (
                      <span className="pointer-events-none absolute top-1/2 left-1/2 size-8 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-4 border-muted border-t-primary" />
                    )}
                  </div>

                  <RightDock />
                </div>

                <TerminalBottomDock />
                <ReplayControls />
                <StatusBar />
                <KeyboardShortcuts />
              </TerminalActionsProvider>
            </ChartInteractionProvider>
          </ChartDrawingToolsProvider>
        </ChartCandleTypesProvider>
      )}
      {!compact && <ChartDocumentTitle appName={appName} />}
    </div>
  )
}

export type TradingTerminalProps = {
  className?: string
  initialSymbol?: PartialSymbolInfo
  initialPeriod?: TerminalPeriod
  compact?: boolean
  datafeed?: DatafeedRegistry
  appName?: string
  /** Workspace cell id. When present, this terminal joins the surrounding WorkspaceProvider sync registry. */
  workspaceCellId?: string
  workspaceLayout?: WorkspaceLayoutId
  onWorkspaceLayoutChange?: (layout: WorkspaceLayoutId) => void
}

export function TradingTerminal({
  className,
  initialSymbol,
  initialPeriod,
  compact = false,
  datafeed: customDatafeed,
  appName = "TickHarbor",
  workspaceCellId,
  workspaceLayout,
  onWorkspaceLayoutChange,
}: TradingTerminalProps) {
  const { i18n } = useChartT()
  const [searchParams, setSearchParams] = useSearchParams()
  const trackReady = useRef(false)
  const [bootstrap] = useState(() => {
    const state = resolveInitialChartBootstrap(searchParams)
    const symbol: PartialSymbolInfo = initialSymbol ?? state.symbol
    if (!compact) {
      savePersisted("symbol", symbol)
    }
    return { ...state, symbol, period: initialPeriod ?? state.period }
  })
  const terminalDatafeed = useMemo(
    () => customDatafeed ?? defaultDatafeedRegistry,
    [customDatafeed],
  )
  const initialTheme = loadPersisted<string>("theme", "dark")
  const [interfaceDensity] = useInterfaceDensity()
  // Optional context: standalone terminals are not wrapped by WorkspaceProvider.
  // They leave the provider filter unset so standalone keyboard behavior is unchanged.
  const { isWorkspaceCell, acceptsKeyboardEvent } = useWorkspaceKeyboardTarget(workspaceCellId)

  useEffect(() => {
    if (compact) return
    syncChartSymbolToUrl(setSearchParams, bootstrap.symbol)
    trackReady.current = true
  }, [bootstrap.symbol, compact, setSearchParams])

  return (
    <div className={cn(className)} data-th-density={interfaceDensity}>
      <KlinechartsUIProvider
        datafeed={terminalDatafeed}
        defaultSymbol={bootstrap.symbol}
        defaultPeriod={bootstrap.period}
        defaultTheme={initialTheme}
        defaultLocale={chartLocale(i18n.language)}
        defaultMainIndicators={bootstrap.indicators.main}
        defaultSubIndicators={bootstrap.indicators.sub}
        storage={compact ? undefined : {
          keyPrefix: "tickharbor:chart:",
          namespaces: ["alerts", "notifications", "settings", "compare", "layouts"],
        }}
        keyboardShortcutFilter={isWorkspaceCell ? acceptsKeyboardEvent : undefined}
        overlays={[orderLineOverlay, longPositionOverlay, shortPositionOverlay, fixedRangeVolumeProfileOverlay]}
        onSymbolChange={(s) => {
          const resolved = ensureChartSymbolSource(
            s,
            loadPersisted("symbol", defaultSymbol),
          )
          if (!compact) {
            savePersisted("symbol", resolved)
          }
          if (compact || !trackReady.current) return
          syncChartSymbolToUrl(setSearchParams, resolved)
        }}
        onPeriodChange={(p) => {
          if (!compact) {
            savePersisted("period", p.label)
          }
        }}
        onMainIndicatorsChange={(main) => {
          if (compact) return
          const current = loadPersistedIndicators()
          savePersistedIndicatorLists(main, current.sub)
        }}
        onSubIndicatorsChange={(subMap) => {
          if (compact) return
          const sub = Object.keys(subMap)
          const current = loadPersistedIndicators()
          savePersistedIndicatorLists(current.main, sub)
        }}
        onThemeChange={(t) => {
          if (!compact) {
            savePersisted("theme", t)
          }
        }}
      >
        {workspaceCellId && <WorkspaceChartSyncBridge cellId={workspaceCellId} />}
        <TooltipProvider delayDuration={0}>
          <TerminalLayout
            compact={compact}
            appName={appName}
            workspaceCellId={workspaceCellId}
            workspaceLayout={workspaceLayout}
            onWorkspaceLayoutChange={onWorkspaceLayoutChange}
          />
        </TooltipProvider>
      </KlinechartsUIProvider>
    </div>
  )
}
