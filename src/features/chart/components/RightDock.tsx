import { Fragment, lazy, Suspense, useRef, useState } from "react";
import { List, BookOpen, Info, ScanSearch, ListTree, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { usePersistentState } from "@/features/chart/hooks/use-persistent-state";
import { useIsChartPhoneLayout } from "@/features/chart/hooks/use-is-chart-phone-layout";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";

const ScreenerPanel = lazy(() =>
  import("@/features/screener/components/ScreenerPanel").then((module) => ({
    default: module.ScreenerPanel,
  })),
);
const WatchlistPanel = lazy(() =>
  import("./WatchlistPanel").then((module) => ({ default: module.WatchlistPanel })),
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

function DeferredSection({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="h-full w-full bg-card" aria-busy="true" />}>
      {children}
    </Suspense>
  );
}

const MIN_WIDTH = 220;
const MAX_WIDTH = 600;
const MIN_SECTION = 110;

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max));

interface SectionDef {
  id: string;
  label: string;
  icon: LucideIcon;
  defaultHeight?: number;
  render: () => React.ReactNode;
}

const SECTIONS: SectionDef[] = [
  {
    id: "screener",
    label: "dock.screener",
    icon: ScanSearch,
    defaultHeight: 320,
    render: () => (
      <DeferredSection>
        <ScreenerPanel />
      </DeferredSection>
    ),
  },
  {
    id: "watchlist",
    label: "dock.watchlist",
    icon: List,
    render: () => (
      <DeferredSection>
        <WatchlistPanel />
      </DeferredSection>
    ),
  },
  {
    id: "objects",
    label: "dock.objects",
    icon: ListTree,
    defaultHeight: 240,
    render: () => (
      <DeferredSection>
        <ChartObjectTreePanel />
      </DeferredSection>
    ),
  },
  {
    id: "info",
    label: "dock.info",
    icon: Info,
    render: () => (
      <DeferredSection>
        <SymbolInfoPanel />
      </DeferredSection>
    ),
  },
  {
    id: "orderbook",
    label: "dock.orderbook",
    icon: BookOpen,
    render: () => (
      <DeferredSection>
        <OrderBookPanel />
      </DeferredSection>
    ),
  },
];

const DEFAULT_DOCK_OPEN: Record<string, boolean> = {
  screener: true,
  watchlist: true,
  objects: true,
  info: true,
  orderbook: true,
};

const PHONE_DOCK_OPEN: Record<string, boolean> = {
  screener: false,
  watchlist: false,
  objects: false,
  info: false,
  orderbook: false,
};

const defaultSectionHeight = (id: string) =>
  SECTIONS.find((s) => s.id === id)?.defaultHeight ?? 260;

/**
 * Right-hand dock: a far-right activity bar toggles sections (screener /
 * watchlist / symbol info / order book) that stack vertically in one panel. The panel
 * width and the split between consecutive sections are drag-resizable and
 * persisted.
 */
export function RightDock() {
  const { t } = useChartT();
  const isPhone = useIsChartPhoneLayout();
  const [desktopOpen, setDesktopOpen] = usePersistentState<Record<string, boolean>>(
    "dock.open.v2",
    DEFAULT_DOCK_OPEN,
  );
  const [phoneOpen, setPhoneOpen] = useState(PHONE_DOCK_OPEN);
  const open = isPhone ? phoneOpen : { ...DEFAULT_DOCK_OPEN, ...desktopOpen };
  const setOpen = isPhone ? setPhoneOpen : setDesktopOpen;
  const [width, setWidth] = usePersistentState("dock.width", 300);
  const [heights, setHeights] = usePersistentState<Record<string, number>>(
    "dock.heights",
    {},
  );
  const colRef = useRef<HTMLDivElement>(null);

  const openList = SECTIONS.filter((s) => open[s.id]);
  const panelOpen = openList.length > 0;

  const setHeight = (id: string, fn: (h: number) => number) =>
    setHeights((hs) => ({ ...hs, [id]: fn(hs[id] ?? defaultSectionHeight(id)) }));

  return (
    <div className="relative flex h-full shrink-0">
      {panelOpen && isPhone && (
        <button
          type="button"
          aria-label={t("dock.closePanels")}
          className="fixed inset-0 z-40 bg-black/40"
          onClick={() => setOpen(PHONE_DOCK_OPEN)}
        />
      )}
      {panelOpen && (
        <>
          {!isPhone && (
            <ResizeHandle
              axis="x"
              onDelta={(d) =>
                setWidth((w) => clamp(w - d, MIN_WIDTH, MAX_WIDTH))
              }
            />
          )}
          <div
            ref={colRef}
            style={isPhone ? undefined : { width }}
            className={cn(
              "flex h-full flex-col overflow-hidden bg-card",
              isPhone &&
                "absolute top-0 right-10 z-50 w-[min(calc(100vw-2.5rem),320px)] border-s border-border shadow-lg",
            )}
          >
            {openList.map((s, i) => {
              const isLast = i === openList.length - 1;
              return (
                <Fragment key={s.id}>
                  <div
                    style={{
                      flexBasis: `${heights[s.id] ?? defaultSectionHeight(s.id)}px`,
                      flexGrow: isLast ? 1 : 0,
                      flexShrink: 1,
                      minHeight: MIN_SECTION,
                    }}
                    className={cn(
                      "overflow-hidden",
                      i > 0 && "border-t border-border",
                    )}
                  >
                    {s.render()}
                  </div>
                  {!isLast && !isPhone && (
                    <ResizeHandle
                      axis="y"
                      onDelta={(d) =>
                        setHeight(s.id, (h) => {
                          const max =
                            (colRef.current?.clientHeight ?? 700) -
                            MIN_SECTION * (openList.length - 1) -
                            (openList.length - 1) * 4;
                          return clamp(h + d, MIN_SECTION, max);
                        })
                      }
                    />
                  )}
                </Fragment>
              );
            })}
          </div>
        </>
      )}

      <div className="relative z-50 flex w-10 shrink-0 flex-col items-center gap-0.5 border-s border-border bg-card py-1">
        {SECTIONS.map((s) => (
          <Tooltip key={s.id} content={t(s.label)} side="left">
            <Button
              variant={open[s.id] ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}
            >
              <s.icon className="size-4" />
            </Button>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}
