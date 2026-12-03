import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { KLineChart } from "@/core/klinechart";
import type { Chart } from "@/core/klinechart";
import { useKlinechartsUI, validPricePrecision } from "@/core/headless";
import { ensureChartTypeRendererIndicator } from "@/features/chart/lib/chart-types/time-series-controller";
import { useChartTypeDataLoader } from "@/features/chart/hooks/use-chart-type-data-loader";
import {
  BarChart3,
  Bell,
  Camera,
  Settings2,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  chartContextMenuContentClass,
  chartContextMenuIconClass,
  chartContextMenuItemClass,
} from "@/features/chart/components/chart-context-menu";
import { cn } from "@/lib/utils";
import { useTerminalActions } from "./actions";
import { SubIndicatorPaneControls } from "./SubIndicatorPaneControls";
import { MainIndicatorPaneControls } from "./MainIndicatorPaneControls";
import { ChartObjectContextMenu } from "./ChartObjectContextMenu";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import {
  ensurePositionOverlaysRegistered,
  upgradePositionOverlays,
} from "@/features/chart/lib/position-overlays";
import { ensureVpvrIndicatorRegistered } from "@/features/chart/lib/volume-profile/vpvr-indicator";
import { ensureFrvpOverlayRegistered } from "@/features/chart/lib/volume-profile/frvp-overlay";
import { useVpvrVisibleRangeRefresh } from "@/features/chart/hooks/use-vpvr-visible-range-refresh";
import { useChartTradeOverlays } from "@/features/chart/hooks/use-chart-trade-overlays";
import {
  getPersistedIndicatorParams,
  getPersistedIndicatorVisibility,
  savePersistedIndicatorVisibility,
} from "@/features/chart/utils/chart-indicator-persistence";
import { applyChartLegendLayout } from "@/features/chart/utils/chart-pane-legend-layout";
import { useIsChartPhoneLayout } from "@/features/chart/hooks/use-is-chart-phone-layout";

const ChartBuySell = lazy(() =>
  import("./ChartBuySell").then((module) => ({ default: module.ChartBuySell })),
);
const ChartRRTool = lazy(() =>
  import("./ChartRRTool").then((module) => ({ default: module.ChartRRTool })),
);

interface ChartViewProps {
  className?: string;
}

/**
 * Renders the KLineChart canvas wired to the registry datafeed, and restores
 * any active indicators when the chart (re)mounts.
 */
export function ChartView({ className }: ChartViewProps) {
  const { t } = useChartT();
  const { state, dispatch } = useKlinechartsUI();
  const { open, screenshot, tradeMode, rrMode } = useTerminalActions();
  const isPhone = useIsChartPhoneLayout();
  const dataLoader = useChartTypeDataLoader();

  // Read latest indicator lists in onReady without re-creating the callback.
  const mainIndicatorsRef = useRef(state.mainIndicators);
  const subIndicatorsRef = useRef(state.subIndicators);
  useEffect(() => {
    mainIndicatorsRef.current = state.mainIndicators;
    subIndicatorsRef.current = state.subIndicators;
  }, [state.mainIndicators, state.subIndicators]);

  // Theme reload can restore native tooltips — keep layout in sync with viewport.
  useEffect(() => {
    if (state.chart) applyChartLegendLayout(state.chart, isPhone);
  }, [state.chart, state.theme, isPhone]);

  useVpvrVisibleRangeRefresh(state.chart, state.mainIndicators);
  useChartTradeOverlays(tradeMode);

  const handleReady = useCallback(
    (chart: Chart) => {
      ensureVpvrIndicatorRegistered();
      ensureFrvpOverlayRegistered();
      ensurePositionOverlaysRegistered();
      upgradePositionOverlays(chart);
      applyChartLegendLayout(chart, isPhone);
      // Keep the internal chart-type painter below user-created main-pane
      // indicators; it is display plumbing, not an analytical overlay.
      ensureChartTypeRendererIndicator(chart);
      dispatch({ type: "SET_CHART", chart });

      // Hidden-indicator overrides persist browser-locally (share links and
      // backup carry them too). Applied at creation time — klinecharts has no
      // reactive re-read — and mirrored into provider state so every UI
      // checkbox agrees with the chart.
      const persistedVisibility = getPersistedIndicatorVisibility() ?? {};
      const appliedVisibility: Record<string, boolean> = {};
      const visibilityOverride = (id: string) => {
        if (persistedVisibility[id] !== false) return {};
        appliedVisibility[id] = false;
        return { visible: false };
      };

      mainIndicatorsRef.current.forEach((name) => {
        const calcParams = getPersistedIndicatorParams(name);
        const id = `main_${name}`;
        chart.createIndicator(
          {
            name,
            id,
            paneId: "candle_pane",
            ...(calcParams ? { calcParams } : {}),
            ...visibilityOverride(id),
          },
          true,
        );
      });

      const subUpdates: Record<string, string> = {};
      Object.keys(subIndicatorsRef.current).forEach((name) => {
        const id = `sub_${name}`;
        const calcParams = getPersistedIndicatorParams(name);
        chart.createIndicator({
          name,
          id,
          ...(calcParams ? { calcParams } : {}),
          ...visibilityOverride(id),
        });
        const ind = chart.getIndicators({ id })[0];
        if (ind?.paneId) subUpdates[name] = ind.paneId;
      });
      if (Object.keys(subUpdates).length > 0) {
        dispatch({
          type: "SET_SUB_INDICATORS",
          indicators: { ...subIndicatorsRef.current, ...subUpdates },
        });
      }
      if (Object.keys(appliedVisibility).length > 0) {
        dispatch({ type: "SET_INDICATOR_VISIBILITY", visibility: appliedVisibility });
      }
    },
    [dispatch, isPhone],
  );

  // Mirror visibility overrides into browser-local persistence so a reload —
  // or a share link / backup built from this browser — carries the hidden
  // indicators. Guarded on the chart existing: the pre-hydration mount render
  // still carries the empty initial map and must never wipe stored overrides.
  useEffect(() => {
    if (!state.chart) return;
    savePersistedIndicatorVisibility(state.indicatorVisibility);
  }, [state.chart, state.indicatorVisibility]);

  // Price under the last right-click, used to prefill the alert / order-line dialogs.
  const containerRef = useRef<HTMLDivElement>(null);
  const clickPriceRef = useRef<number | null>(null);
  const capturePrice = (e: React.MouseEvent) => {
    const el = containerRef.current;
    const chart = state.chart;
    if (!el || !chart) return;
    const rect = el.getBoundingClientRect();
    const res = chart.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }]);
    const pt = Array.isArray(res) ? res[0] : res;
    if (typeof pt?.value === "number") {
      const prec = validPricePrecision(state.symbol?.pricePrecision) ?? 2;
      clickPriceRef.current = Number(pt.value.toFixed(prec));
    } else {
      clickPriceRef.current = null;
    }
  };
  const priceOpts = () =>
    clickPriceRef.current != null ? { price: clickPriceRef.current } : undefined;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={containerRef}
          onContextMenu={capturePrice}
          className={cn("relative h-full w-full", className)}
        >
          <KLineChart
            className="absolute inset-0"
            dataLoader={dataLoader}
            symbol={state.symbol ?? undefined}
            period={state.period}
            locale={state.locale}
            timezone={state.timezone}
            styles={state.theme}
            onReady={handleReady}
          >
            <SubIndicatorPaneControls />
            <MainIndicatorPaneControls />
          </KLineChart>
          {tradeMode && (
            <Suspense fallback={null}>
              <ChartBuySell />
            </Suspense>
          )}
          {rrMode && (
            <Suspense fallback={null}>
              <ChartRRTool />
            </Suspense>
          )}
          <ChartObjectContextMenu />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className={chartContextMenuContentClass}>
        <ContextMenuItem className={chartContextMenuItemClass} onClick={() => open("indicators")}>
          <span className={chartContextMenuIconClass}>
            <BarChart3 />
          </span>
          {t("toolbar.indicators")}
        </ContextMenuItem>
        <ContextMenuItem className={chartContextMenuItemClass} onClick={() => open("alerts", priceOpts())}>
          <span className={chartContextMenuIconClass}>
            <Bell />
          </span>
          {t("menu.addAlert")}
        </ContextMenuItem>
        <ContextMenuItem className={chartContextMenuItemClass} onClick={() => open("orderLines", priceOpts())}>
          <span className={chartContextMenuIconClass}>
            <TrendingUp />
          </span>
          {t("menu.orderLine")}
        </ContextMenuItem>
        <ContextMenuSeparator className="my-1 bg-border/70" />
        <ContextMenuItem className={chartContextMenuItemClass} onClick={() => open("settings")}>
          <span className={chartContextMenuIconClass}>
            <Settings2 />
          </span>
          {t("toolbar.settings")}
        </ContextMenuItem>
        <ContextMenuItem className={chartContextMenuItemClass} onClick={screenshot}>
          <span className={chartContextMenuIconClass}>
            <Camera />
          </span>
          {t("toolbar.screenshot")}
        </ContextMenuItem>
        <ContextMenuSeparator className="my-1 bg-border/70" />
        <ContextMenuItem
          className={chartContextMenuItemClass}
          onClick={() => state.chart?.scrollToRealTime?.(0)}
        >
          <span className={chartContextMenuIconClass}>
            <Zap />
          </span>
          {t("menu.toRealtime")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
