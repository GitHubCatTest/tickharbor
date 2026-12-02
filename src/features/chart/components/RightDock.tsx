import { lazy, Suspense, useState } from "react";
import {
  BellRing,
  BookOpen,
  Info,
  List,
  ListTree,
  ScanSearch,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { useIsChartPhoneLayout } from "@/features/chart/hooks/use-is-chart-phone-layout";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { cn } from "@/lib/utils";

const ScreenerPanel = lazy(() =>
  import("@/features/screener/components/ScreenerPanel").then((module) => ({
    default: module.ScreenerPanel,
  })),
);
const WatchlistPanel = lazy(() =>
  import("./WatchlistPanel").then((module) => ({ default: module.WatchlistPanel })),
);
const DataWindowPanel = lazy(() =>
  import("./DataWindowPanel").then((module) => ({ default: module.DataWindowPanel })),
);
const ChartObjectTreePanel = lazy(() =>
  import("./object-tree/ChartObjectTreePanel").then((module) => ({
    default: module.ChartObjectTreePanel,
  })),
);
const SymbolInfoPanel = lazy(() =>
  import("./SymbolInfoPanel").then((module) => ({ default: module.SymbolInfoPanel })),
);
const OrderBookPanel = lazy(() =>
  import("./OrderBookPanel").then((module) => ({ default: module.OrderBookPanel })),
);
const NotificationCenter = lazy(() =>
  import("@/features/alerts/NotificationCenter").then((module) => ({
    default: module.NotificationCenter,
  })),
);

function DeferredSection({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="h-full w-full bg-card" aria-busy="true" />}>
      {children}
    </Suspense>
  );
}

const MIN_WIDTH = 220;
const MAX_WIDTH = 600;
const DEFAULT_WIDTH = 320;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

type AnalysisPanelId = "datawindow" | "objects";
type DockPanelId =
  | "screener"
  | "watchlist"
  | AnalysisPanelId
  | "notifications"
  | "info"
  | "orderbook";

interface SectionDef {
  id: DockPanelId;
  label: string;
  icon: LucideIcon;
}

const SECTIONS: readonly SectionDef[] = [
  { id: "screener", label: "dock.screener", icon: ScanSearch },
  { id: "watchlist", label: "dock.watchlist", icon: List },
  { id: "datawindow", label: "dock.datawindow", icon: Table2 },
  { id: "objects", label: "dock.objects", icon: ListTree },
  { id: "notifications", label: "dock.notifications", icon: BellRing },
  { id: "info", label: "dock.info", icon: Info },
  { id: "orderbook", label: "dock.orderbook", icon: BookOpen },
] as const;

const PANEL_IDS = new Set<string>(SECTIONS.map((section) => section.id));

function normalizeActivePanel(value: unknown): DockPanelId | null {
  if (value === null) return null;
  return typeof value === "string" && PANEL_IDS.has(value)
    ? (value as DockPanelId)
    : "watchlist";
}

function normalizeWidth(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, MIN_WIDTH, MAX_WIDTH)
    : DEFAULT_WIDTH;
}

function AnalysisPanel({
  activeTab,
  onTabChange,
}: {
  activeTab: AnalysisPanelId;
  onTabChange: (tab: AnalysisPanelId) => void;
}) {
  const { t } = useChartT();
  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => onTabChange(value as AnalysisPanelId)}
      className="h-full min-h-0 gap-0"
    >
      <div className="shrink-0 border-b border-border px-2 py-1.5">
        <TabsList className="grid h-8 w-full grid-cols-2 rounded-md p-0.5">
          <TabsTrigger value="datawindow" className="h-7 px-2 text-xs">
            {t("dock.datawindow")}
          </TabsTrigger>
          <TabsTrigger value="objects" className="h-7 px-2 text-xs">
            {t("dock.objects")}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="datawindow" className="mt-0 min-h-0 flex-1 overflow-hidden">
        <DeferredSection>
          <DataWindowPanel />
        </DeferredSection>
      </TabsContent>
      <TabsContent value="objects" className="mt-0 min-h-0 flex-1 overflow-hidden">
        <DeferredSection>
          <ChartObjectTreePanel />
        </DeferredSection>
      </TabsContent>
    </Tabs>
  );
}

function DockPanelContent({
  panel,
  onAnalysisTabChange,
}: {
  panel: DockPanelId;
  onAnalysisTabChange: (tab: AnalysisPanelId) => void;
}) {
  if (panel === "datawindow" || panel === "objects") {
    return <AnalysisPanel activeTab={panel} onTabChange={onAnalysisTabChange} />;
  }
  if (panel === "screener") {
    return (
      <DeferredSection>
        <ScreenerPanel />
      </DeferredSection>
    );
  }
  if (panel === "watchlist") {
    return (
      <DeferredSection>
        <WatchlistPanel />
      </DeferredSection>
    );
  }
  if (panel === "notifications") {
    return (
      <DeferredSection>
        <NotificationCenter />
      </DeferredSection>
    );
  }
  if (panel === "info") {
    return (
      <DeferredSection>
        <SymbolInfoPanel />
      </DeferredSection>
    );
  }
  return (
    <DeferredSection>
      <OrderBookPanel />
    </DeferredSection>
  );
}

/**
 * Right-hand activity dock. One coherent panel is active at a time so the
 * chart remains dominant; Data window and Object tree are sibling tabs inside
 * the same analysis surface. The rail remains available on phone layouts and
 * opens the panel as an overlay rather than permanently narrowing the chart.
 */
export function RightDock() {
  const { t } = useChartT();
  const isPhone = useIsChartPhoneLayout();
  const [storedDesktopPanel, setStoredDesktopPanel] = usePersistentState<unknown>(
    "dock.active.v3",
    "watchlist",
  );
  const [phonePanel, setPhonePanel] = useState<DockPanelId | null>(null);
  const desktopPanel = normalizeActivePanel(storedDesktopPanel);
  const activePanel = isPhone ? phonePanel : desktopPanel;
  const activeSection = SECTIONS.find((section) => section.id === activePanel) ?? null;
  const [storedWidth, setStoredWidth] = usePersistentState<unknown>("dock.width", DEFAULT_WIDTH);
  const width = normalizeWidth(storedWidth);

  const selectPanel = (panel: DockPanelId) => {
    const next = activePanel === panel ? null : panel;
    if (isPhone) setPhonePanel(next);
    else setStoredDesktopPanel(next);
  };

  return (
    <div className={cn("relative flex h-full shrink-0", isPhone && "w-0")}>
      {activeSection && isPhone && (
        <button
          type="button"
          aria-label={t("dock.closePanels")}
          className="fixed inset-0 z-40 bg-black/40"
          onClick={() => setPhonePanel(null)}
        />
      )}
      {activeSection && (
        <>
          {!isPhone && (
            <ResizeHandle
              axis="x"
              label={t("dock.resize")}
              valueNow={Math.round(((width - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH)) * 100)}
              valueMin={0}
              valueMax={100}
              valueText={t("dock.widthValue", { width })}
              onDelta={(delta) =>
                setStoredWidth(clamp(width - delta, MIN_WIDTH, MAX_WIDTH))
              }
            />
          )}
          <div
            style={isPhone ? undefined : { width }}
            className={cn(
              "flex h-full min-h-0 flex-col overflow-hidden bg-card",
              !isPhone && "border-s border-border/60",
              isPhone &&
                "absolute top-0 right-10 z-50 w-[min(calc(100vw-2.5rem),320px)] border-s border-border shadow-lg",
            )}
          >
            <DockPanelContent panel={activeSection.id} onAnalysisTabChange={selectPanel} />
          </div>
        </>
      )}

      <div
        role="toolbar"
        aria-label={t("dock.activityBar")}
        aria-orientation="vertical"
        className={cn(
          "relative z-50 flex w-10 shrink-0 flex-col items-center gap-0.5 border-s border-border bg-card py-1",
          isPhone &&
            "absolute right-1 top-24 w-9 rounded-full border bg-card/95 shadow-lg backdrop-blur",
        )}
      >
        {SECTIONS.map((section) => (
          <Tooltip key={section.id} content={t(section.label)} side="left">
            <Button
              type="button"
              variant={activePanel === section.id ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={t(section.label)}
              aria-pressed={activePanel === section.id}
              onClick={() => selectPanel(section.id)}
            >
              <section.icon className="size-4" />
            </Button>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}
