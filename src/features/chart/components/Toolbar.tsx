import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  usePeriods,
  useKlinechartsUI,
  useKlinechartsUITheme,
  useFullscreen,
  useSymbolSearch,
  useUndoRedo,
  useDataExport,
  useReplay,
  useMeasure,
  useIndicators,
  useAlerts,
  isAlertEnabled,
  type TerminalPeriod,
} from "@/core/headless";
import {
  Sun,
  Moon,
  Maximize,
  Minimize,
  Camera,
  Settings,
  BarChart3,
  Globe,
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  Clock,
  Check,
  TrendingUp,
  Bell,
  BellPlus,
  GitCompareArrows,
  Ruler,
  Play,
  Code2,
  Save,
  Download,
  StickyNote,
  Command as CommandIcon,
  CircleDollarSign,
  Zap,
  Target,
  Wrench,
  MoreHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { SimpleTooltip as Tooltip } from "@/features/chart/components/ui/simple-tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { useTerminalActions } from "./actions";
import { LANGUAGE_OPTIONS } from "./ChartLanguageSwitcher";
import { useChartCandleTypes } from "@/features/chart/hooks/use-chart-candle-types";
import { CandleTypeIcon } from "./chart-candle-type-icons";
import type { RoutedSymbolInfo } from "@/features/chart/datafeed";
import { useLanguage } from "@/hooks/use-language";
import { WorkspaceLayoutMenu } from "@/features/workspace/WorkspaceLayoutMenu";
import type { WorkspaceLayoutId } from "@/features/workspace/workspace-layout";
import {
  getHorizontalOverflowEdges,
  selectQuickPeriods,
} from "./toolbar-model";
import { CustomIntervalDialog } from "./CustomIntervalDialog";

const SymbolSearchDialog = lazy(() =>
  import("./SymbolSearchDialog").then((m) => ({ default: m.SymbolSearchDialog })),
);

// Quick-access indicators list: [name, is_main_indicator]
const QUICK_INDICATORS: { name: string; label: string; isMain: boolean }[] = [
  { name: "MA",   label: "MA",   isMain: true },
  { name: "EMA",  label: "EMA",  isMain: true },
  { name: "BOLL", label: "BOLL", isMain: true },
  { name: "SAR",  label: "SAR",  isMain: true },
  { name: "VPVR", label: "VP",   isMain: true },
  { name: "RSI",  label: "RSI",  isMain: false },
  { name: "MACD", label: "MACD", isMain: false },
  { name: "KDJ",  label: "KDJ",  isMain: false },
  { name: "VOL",  label: "VOL",  isMain: false },
  { name: "OBV",  label: "OBV",  isMain: false },
  { name: "CCI",  label: "CCI",  isMain: false },
  { name: "ATR",  label: "ATR",  isMain: false },
  { name: "AVL",  label: "AVL",  isMain: false },
];

const toolbarSeparatorClass = "mx-1 h-4 shrink-0 self-center bg-border/80";
const menuButtonClass =
  "h-7 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground max-2xl:w-7 max-2xl:px-0";
const iconButtonClass =
  "size-7 shrink-0 text-muted-foreground hover:text-foreground";
const menuSectionLabelClass =
  "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

export interface ToolbarProps {
  compact?: boolean;
  workspaceLayout?: WorkspaceLayoutId;
  onWorkspaceLayoutChange?: (layout: WorkspaceLayoutId) => void;
}

function useHorizontalOverflow() {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const update = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const next = getHorizontalOverflowEdges(
      element.scrollLeft,
      element.clientWidth,
      element.scrollWidth,
    );
    setEdges((previous) =>
      previous.start === next.start && previous.end === next.end ? previous : next,
    );
  }, []);

  const scrollByDirection = useCallback((direction: -1 | 1) => {
    const element = scrollRef.current;
    if (!element) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollBy({
      left: direction * Math.max(160, element.clientWidth * 0.75),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return undefined;

    const frame = window.requestAnimationFrame(update);
    element.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(element);
      Array.from(element.children).forEach((child) => resizeObserver?.observe(child));
    }

    return () => {
      window.cancelAnimationFrame(frame);
      element.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resizeObserver?.disconnect();
    };
  }, [update]);

  return { scrollRef, edges, scrollByDirection };
}

function TimeframeMenuItems({
  periods,
  activePeriod,
  onSelect,
  onCustom,
}: {
  periods: readonly TerminalPeriod[];
  activePeriod: TerminalPeriod;
  onSelect: (period: TerminalPeriod) => void;
  onCustom: () => void;
}) {
  const { t } = useChartT();
  const activeIsListed = periods.some(
    (period) => period.span === activePeriod.span && period.type === activePeriod.type,
  );

  return (
    <>
      <DropdownMenuLabel>{t("toolbar.timeframe")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={activePeriod.label}
        onValueChange={(label) => {
          if (label === activePeriod.label && !activeIsListed) return;
          const period = periods.find((candidate) => candidate.label === label);
          if (period) onSelect(period);
        }}
      >
        {!activeIsListed && (
          <DropdownMenuRadioItem value={activePeriod.label}>
            {activePeriod.label}
          </DropdownMenuRadioItem>
        )}
        {periods.map((period) => (
          <DropdownMenuRadioItem key={period.label} value={period.label}>
            {period.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onCustom}>
        {t("toolbar.customInterval")}
      </DropdownMenuItem>
    </>
  );
}

function CompactToolbar() {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { periods, activePeriod, setPeriod } = usePeriods();
  const { activeSymbol } = useSymbolSearch();
  const { selectedType, candleTypes, setChartType } = useChartCandleTypes();
  const [symbolOpen, setSymbolOpen] = useState(false);
  const [customIntervalOpen, setCustomIntervalOpen] = useState(false);

  const source =
    (state.symbol as RoutedSymbolInfo | null)?.source ??
    (activeSymbol as RoutedSymbolInfo | undefined)?.source;
  const ticker = String(activeSymbol?.ticker ?? state.symbol?.ticker ?? t("toolbar.symbol"));

  return (
    <>
      <div
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
        role="toolbar"
        aria-label={t("toolbar.chartActions")}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setSymbolOpen(true)}
          aria-label={`${t("toolbar.symbol")}: ${ticker}`}
          title={t("toolbar.symbol")}
          className="h-7 max-w-[8.5rem] shrink-0 gap-1 px-2 font-semibold max-md:max-w-[6rem] max-md:px-1.5"
        >
          <Search className="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />
          <span className="truncate">{ticker}</span>
          {source && (
            <Badge variant="secondary" className="hidden px-1 text-[10px] font-normal sm:inline-flex">
              {source}
            </Badge>
          )}
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        </Button>

        <Separator orientation="vertical" className={toolbarSeparatorClass} />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`${t("toolbar.timeframe")}: ${activePeriod.label}`}
              className="h-7 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
            >
              <Clock className="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />
              <span className="text-foreground">{activePeriod.label}</span>
              <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <TimeframeMenuItems
              periods={periods}
              activePeriod={activePeriod}
              onSelect={setPeriod}
              onCustom={() => setCustomIntervalOpen(true)}
            />
          </DropdownMenuContent>
        </DropdownMenu>

        <Separator orientation="vertical" className={toolbarSeparatorClass} />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`${t("toolbar.chartType")}: ${t(`candle.${selectedType}`)}`}
              title={t("toolbar.chartType")}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <CandleTypeIcon type={selectedType} className="size-3.5 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-52">
            <DropdownMenuLabel>{t("toolbar.chartType")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={selectedType} onValueChange={setChartType}>
              {candleTypes.map((type) => (
                <DropdownMenuRadioItem key={type.key} value={type.key} className="gap-2">
                  <CandleTypeIcon type={type.key} />
                  <span className="whitespace-nowrap">{t(`candle.${type.key}`)}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Suspense fallback={null}>
        {symbolOpen && <SymbolSearchDialog open={symbolOpen} onOpenChange={setSymbolOpen} />}
      </Suspense>
      <CustomIntervalDialog
        open={customIntervalOpen}
        onOpenChange={setCustomIntervalOpen}
        activePeriod={activePeriod}
        onApply={setPeriod}
      />
    </>
  );
}

function FullToolbar({ workspaceLayout, onWorkspaceLayoutChange }: Omit<ToolbarProps, "compact">) {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { periods, activePeriod, setPeriod } = usePeriods();
  const { theme, toggleTheme } = useKlinechartsUITheme();
  const { selectedType, candleTypes, setChartType } = useChartCandleTypes();
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreen();
  const { activeSymbol } = useSymbolSearch();
  const [customIntervalOpen, setCustomIntervalOpen] = useState(false);
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const { isReplaying, startReplay, stopReplay } = useReplay();
  const { isActive: measuring, startMeasure } = useMeasure();
  const { exportAll, exportVisible } = useDataExport();
  const { open, screenshot, tradeMode, toggleTrade, rrMode, toggleRR } = useTerminalActions();
  const { alerts } = useAlerts();
  const ind = useIndicators();
  const { currentLanguage, changeLanguage } = useLanguage();
  const { scrollRef, edges, scrollByDirection } = useHorizontalOverflow();

  const source =
    (state.symbol as RoutedSymbolInfo | null)?.source ??
    (activeSymbol as RoutedSymbolInfo | undefined)?.source;
  const quickPeriods = selectQuickPeriods(periods);
  const enabledAlertCount = alerts.filter(isAlertEnabled).length;

  const isActivePeriod = (p: (typeof periods)[number]) =>
    activePeriod.span === p.span && activePeriod.type === p.type;

  const isIndicatorActive = (name: string, isMain: boolean) =>
    isMain
      ? ind.activeMainIndicators.includes(name)
      : Object.keys(ind.activeSubIndicators).includes(name);

  const toggleQuickIndicator = (name: string, isMain: boolean) => {
    if (isMain) {
      ind.toggleMainIndicator(name);
    } else {
      ind.toggleSubIndicator(name);
    }
  };

  const toggleReplay = () => {
    if (isReplaying) {
      stopReplay();
    } else {
      startReplay();
    }
  };

  const renderLanguageItems = () => (
    <>
      <DropdownMenuLabel>{t("settings.language")}</DropdownMenuLabel>
      {LANGUAGE_OPTIONS.map((lang) => (
        <DropdownMenuItem
          key={lang.value}
          onClick={() => changeLanguage(lang.value)}
          className={currentLanguage === lang.value ? "font-medium text-primary" : ""}
        >
          <span className="mr-2" aria-hidden="true">{lang.flag}</span>
          {lang.label}
          {currentLanguage === lang.value && <Check className="ml-auto size-3.5" />}
        </DropdownMenuItem>
      ))}
    </>
  );

  const utilityOverflowMenu = (
    <DropdownMenu>
      <Tooltip content={t("toolbar.more")} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("toolbar.more")}
            className={iconButtonClass}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onClick={screenshot}>
          <Camera className="size-4" /> {t("toolbar.screenshot")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggleTheme} aria-keyshortcuts="T">
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          {t("toolbar.theme")}
          <DropdownMenuShortcut>T</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggleFullscreen} aria-keyshortcuts="F">
          {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          {t("toolbar.fullscreen")}
          <DropdownMenuShortcut>F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {renderLanguageItems()}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const mobileMoreMenu = (
    <DropdownMenu>
      <Tooltip content={t("toolbar.more")} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("toolbar.more")}
            className={iconButtonClass}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel className={menuSectionLabelClass}>
          {t("toolbar.chartActions")}
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={() => open("alerts")} aria-keyshortcuts="A">
          <Bell className="size-4" /> {t("tools.alerts")}
          <DropdownMenuShortcut>A</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => open("compare")} aria-keyshortcuts="C">
          <GitCompareArrows className="size-4" /> {t("tools.compare")}
          <DropdownMenuShortcut>C</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggleReplay} aria-keyshortcuts="R">
          <Play className="size-4" /> {t("tools.replay")}
          <DropdownMenuShortcut>R</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={startMeasure} aria-keyshortcuts="M">
          <Ruler className="size-4" /> {t("tools.measure")}
          <DropdownMenuShortcut>M</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={undo} disabled={!canUndo} aria-keyshortcuts="Control+Z">
          <Undo2 className="size-4" /> {t("toolbar.undo")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={redo} disabled={!canRedo} aria-keyshortcuts="Control+Y">
          <Redo2 className="size-4" /> {t("toolbar.redo")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => open("command")} aria-keyshortcuts="Control+K Meta+K">
          <CommandIcon className="size-4" /> {t("toolbar.commandPalette")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => open("settings")}>
          <Settings className="size-4" /> {t("toolbar.settings")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={screenshot}>
          <Camera className="size-4" /> {t("toolbar.screenshot")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggleTheme} aria-keyshortcuts="T">
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          {t("toolbar.theme")}
          <DropdownMenuShortcut>T</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggleFullscreen} aria-keyshortcuts="F">
          {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          {t("toolbar.fullscreen")}
          <DropdownMenuShortcut>F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {renderLanguageItems()}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const rrButton = (
    <Tooltip content="R/R Tool" side="bottom">
      <Button
        type="button"
        variant={rrMode ? "default" : "ghost"}
        size="sm"
        onClick={toggleRR}
        aria-label="R/R Tool"
        aria-pressed={rrMode}
        className={cn(
          "h-7 shrink-0 gap-1.5 px-2 max-xl:w-7 max-xl:px-0",
          !rrMode && "text-muted-foreground hover:text-foreground",
        )}
      >
        <Target className="size-4" />
        <span className="hidden xl:inline">R/R</span>
      </Button>
    </Tooltip>
  );

  const tradeButton = (
    <Tooltip content={t("toolbar.tradeMode")} side="bottom">
      <Button
        type="button"
        variant={tradeMode ? "default" : "ghost"}
        size="sm"
        onClick={toggleTrade}
        aria-label={t("toolbar.tradeMode")}
        aria-pressed={tradeMode}
        className={cn(
          "h-7 shrink-0 gap-1.5 px-2 max-xl:w-7 max-xl:px-0",
          !tradeMode && "text-muted-foreground hover:text-foreground",
        )}
      >
        <CircleDollarSign className="size-4" />
        <span className="hidden xl:inline">{t("toolbar.trade")}</span>
      </Button>
    </Tooltip>
  );

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-1"
      role="toolbar"
      aria-label={t("toolbar.chartActions")}
    >
      <div className="relative min-w-0 flex-1">
        <div
          ref={scrollRef}
          role="group"
          aria-label={t("toolbar.chartActions")}
          className="flex min-w-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain px-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {workspaceLayout && onWorkspaceLayoutChange ? (
            <WorkspaceLayoutMenu
              value={workspaceLayout}
              onValueChange={onWorkspaceLayoutChange}
              triggerClassName="h-7 px-2 text-muted-foreground hover:text-foreground"
            />
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => open("symbol")}
            aria-label={t("toolbar.symbol")}
            aria-keyshortcuts="/"
            className="h-7 max-w-[10.5rem] shrink-0 gap-1 px-2 font-semibold max-md:max-w-[5.5rem] max-md:px-1.5"
          >
            <Search className="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />
            <span className="truncate">
              {String(activeSymbol?.ticker ?? state.symbol?.ticker ?? t("toolbar.symbol"))}
            </span>
            {source && (
              <Badge variant="secondary" className="hidden px-1 text-[10px] font-normal sm:inline-flex">
                {source}
              </Badge>
            )}
            <ChevronDown className="size-3 shrink-0 text-muted-foreground max-md:hidden" />
          </Button>

          <Separator orientation="vertical" className={toolbarSeparatorClass} />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${t("toolbar.timeframe")}: ${activePeriod.label}`}
                className="h-7 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
              >
                <Clock className="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />
                <span className="text-foreground">{activePeriod.label}</span>
                <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <TimeframeMenuItems
                periods={periods}
                activePeriod={activePeriod}
                onSelect={setPeriod}
                onCustom={() => setCustomIntervalOpen(true)}
              />
            </DropdownMenuContent>
          </DropdownMenu>

          <div
            className="hidden shrink-0 items-center gap-0.5 xl:flex"
            role="group"
            aria-label={t("toolbar.quickPeriods")}
          >
            {quickPeriods.map((period) => (
              <Button
                key={period.label}
                type="button"
                variant={isActivePeriod(period) ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setPeriod(period)}
                aria-pressed={isActivePeriod(period)}
                className={cn(
                  "h-7 min-w-7 px-1.5",
                  !isActivePeriod(period) && "text-muted-foreground hover:text-foreground",
                )}
              >
                {period.label}
              </Button>
            ))}
          </div>

          <Separator orientation="vertical" className={toolbarSeparatorClass} />

          <DropdownMenu>
            <Tooltip content={t("toolbar.chartType")} side="bottom">
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("toolbar.chartType")}
                  className={menuButtonClass}
                >
                  <CandleTypeIcon type={selectedType} className="size-4 shrink-0" />
                  <ChevronDown className="hidden size-3 shrink-0 text-muted-foreground 2xl:inline" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="start" className="min-w-52">
              <DropdownMenuLabel>{t("toolbar.chartType")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={selectedType} onValueChange={setChartType}>
                {candleTypes.map((c) => (
                  <DropdownMenuRadioItem key={c.key} value={c.key} className="gap-2">
                    <CandleTypeIcon type={c.key} />
                    <span className="whitespace-nowrap">{t(`candle.${c.key}`)}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <Tooltip content={t("toolbar.indicators")} side="bottom">
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("toolbar.indicators")}
                  className={menuButtonClass}
                >
                  <BarChart3 className="size-4 shrink-0" />
                  <span className="hidden whitespace-nowrap 2xl:inline">{t("toolbar.indicators")}</span>
                  <ChevronDown className="hidden size-3 shrink-0 text-muted-foreground 2xl:inline" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="start" className="min-w-44">
              <DropdownMenuLabel className={menuSectionLabelClass}>
                {t("toolbar.indicatorsOnChart")}
              </DropdownMenuLabel>
              {QUICK_INDICATORS.filter((i) => i.isMain).map((i) => (
                <DropdownMenuItem key={i.name} onClick={() => toggleQuickIndicator(i.name, true)} className="gap-2">
                  {isIndicatorActive(i.name, true)
                    ? <Check className="size-3.5 text-primary" />
                    : <span className="size-3.5" />}
                  <span>{i.label}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={menuSectionLabelClass}>
                {t("toolbar.indicatorsInPanes")}
              </DropdownMenuLabel>
              {QUICK_INDICATORS.filter((i) => !i.isMain).map((i) => (
                <DropdownMenuItem key={i.name} onClick={() => toggleQuickIndicator(i.name, false)} className="gap-2">
                  {isIndicatorActive(i.name, false)
                    ? <Check className="size-3.5 text-primary" />
                    : <span className="size-3.5" />}
                  <span>{i.label}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => open("indicators")} aria-keyshortcuts="I">
                <Zap className="size-3.5" /> {t("toolbar.allIndicators")}
                <DropdownMenuShortcut>I</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Separator orientation="vertical" className={toolbarSeparatorClass} />

          <Tooltip content={t("toolbar.alerts")} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => open("alerts")}
              aria-label={t("tools.alerts")}
              aria-keyshortcuts="A"
              className={cn(menuButtonClass, "relative")}
            >
              <BellPlus className="size-4 shrink-0" />
              <span className="hidden whitespace-nowrap 2xl:inline">{t("tools.alerts")}</span>
              {enabledAlertCount > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 grid min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-[9px] font-semibold leading-3.5 text-primary-foreground 2xl:hidden"
                  >
                    {enabledAlertCount > 99 ? "99+" : enabledAlertCount}
                  </span>
                  <span aria-hidden="true" className="hidden text-xs font-medium text-primary 2xl:inline">
                    {enabledAlertCount > 99 ? "99+" : enabledAlertCount}
                  </span>
                </>
              )}
            </Button>
          </Tooltip>

          <Tooltip content={t("toolbar.compare")} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => open("compare")}
              aria-label={t("tools.compare")}
              aria-keyshortcuts="C"
              className={menuButtonClass}
            >
              <GitCompareArrows className="size-4 shrink-0" />
              <span className="hidden whitespace-nowrap 2xl:inline">{t("tools.compare")}</span>
            </Button>
          </Tooltip>

          <Tooltip content={t("toolbar.replay")} side="bottom">
            <Button
              type="button"
              variant={isReplaying ? "secondary" : "ghost"}
              size="sm"
              onClick={toggleReplay}
              aria-label={t("tools.replay")}
              aria-keyshortcuts="R"
              aria-pressed={isReplaying}
              className={cn(
                menuButtonClass,
                isReplaying && "text-foreground",
              )}
            >
              <Play className="size-4 shrink-0" />
              <span className="hidden whitespace-nowrap 2xl:inline">{t("tools.replay")}</span>
            </Button>
          </Tooltip>

          <DropdownMenu>
            <Tooltip content={t("toolbar.tools")} side="bottom">
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("toolbar.tools")}
                  className={menuButtonClass}
                >
                  <Wrench className="size-4 shrink-0" />
                  <span className="hidden whitespace-nowrap 2xl:inline">{t("toolbar.tools")}</span>
                  <ChevronDown className="hidden size-3 shrink-0 text-muted-foreground 2xl:inline" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="start" className="min-w-56">
              <DropdownMenuLabel className={menuSectionLabelClass}>
                {t("toolbar.chartActions")}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => open("alerts")} aria-keyshortcuts="A">
                <Bell className="size-4" /> {t("tools.alerts")}
                <DropdownMenuShortcut>A</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("compare")} aria-keyshortcuts="C">
                <GitCompareArrows className="size-4" /> {t("tools.compare")}
                <DropdownMenuShortcut>C</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={startMeasure} aria-keyshortcuts="M">
                <Ruler className="size-4" /> {t("tools.measure")}
                {measuring && <Check className="ml-auto size-3.5 text-primary" />}
                {!measuring && <DropdownMenuShortcut>M</DropdownMenuShortcut>}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={toggleReplay} aria-keyshortcuts="R">
                <Play className="size-4" /> {t("tools.replay")}
                {isReplaying && <Check className="ml-auto size-3.5 text-primary" />}
                {!isReplaying && <DropdownMenuShortcut>R</DropdownMenuShortcut>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={menuSectionLabelClass}>
                {t("toolbar.tools")}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => open("orderLines")} aria-keyshortcuts="O">
                <TrendingUp className="size-4" /> {t("tools.orderLines")}
                <DropdownMenuShortcut>O</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("annotations")} aria-keyshortcuts="N">
                <StickyNote className="size-4" /> {t("tools.annotations")}
                <DropdownMenuShortcut>N</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("script")} aria-keyshortcuts="E">
                <Code2 className="size-4" /> {t("tools.script")}
                <DropdownMenuShortcut>E</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("layouts")} aria-keyshortcuts="L">
                <Save className="size-4" /> {t("tools.layouts")}
                <DropdownMenuShortcut>L</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("timezone")} aria-keyshortcuts="Z">
                <Globe className="size-4" /> {t("tools.timezone")}
                <DropdownMenuShortcut>Z</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={menuSectionLabelClass}>
                {t("toolbar.export")}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => exportAll("csv")}>
                <Download className="size-4" /> {t("tools.exportCsv")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportAll("tsv")}>
                <Download className="size-4" /> {t("tools.exportTsv")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportAll("json")}>
                <Download className="size-4" /> {t("tools.exportJson")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => exportVisible("csv")}>
                <Download className="size-4" /> {t("tools.exportVisibleCsv")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportVisible("tsv")}>
                <Download className="size-4" /> {t("tools.exportVisibleTsv")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportVisible("json")}>
                <Download className="size-4" /> {t("tools.exportVisibleJson")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {edges.start && (
          <button
            type="button"
            aria-label={t("toolbar.scrollActionsBackward")}
            onClick={() => scrollByDirection(-1)}
            className="absolute inset-y-0 left-0 z-10 flex w-7 items-center justify-start bg-gradient-to-r from-card via-card/90 to-transparent text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ChevronLeft className="size-3.5" />
          </button>
        )}
        {edges.end && (
          <button
            type="button"
            aria-label={t("toolbar.scrollActionsForward")}
            onClick={() => scrollByDirection(1)}
            className="absolute inset-y-0 right-0 z-10 flex w-7 items-center justify-end bg-gradient-to-l from-card via-card/90 to-transparent text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ChevronRight className="size-3.5" />
          </button>
        )}
      </div>

      <div
        className="hidden shrink-0 items-center gap-0.5 md:flex"
        role="group"
        aria-label={t("toolbar.utilityActions")}
      >
        <Tooltip content={t("toolbar.undo")} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={undo}
            disabled={!canUndo}
            aria-label={t("toolbar.undo")}
            aria-keyshortcuts="Control+Z"
            className={iconButtonClass}
          >
            <Undo2 className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content={t("toolbar.redo")} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={redo}
            disabled={!canRedo}
            aria-label={t("toolbar.redo")}
            aria-keyshortcuts="Control+Y"
            className={iconButtonClass}
          >
            <Redo2 className="size-4" />
          </Button>
        </Tooltip>

        <Separator orientation="vertical" className={toolbarSeparatorClass} />

        <Tooltip content={t("toolbar.commandPalette")} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => open("command")}
            aria-label={t("toolbar.commandPalette")}
            aria-keyshortcuts="Control+K Meta+K"
            className={iconButtonClass}
          >
            <CommandIcon className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content={t("toolbar.settings")} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => open("settings")}
            aria-label={t("toolbar.settings")}
            aria-keyshortcuts="G"
            className={iconButtonClass}
          >
            <Settings className="size-4" />
          </Button>
        </Tooltip>
        {utilityOverflowMenu}

        <Separator orientation="vertical" className={toolbarSeparatorClass} />

        {rrButton}
        {tradeButton}
      </div>

      <div
        className="flex shrink-0 items-center gap-0.5 border-l border-border/80 pl-1 md:hidden"
        role="group"
        aria-label={t("toolbar.utilityActions")}
      >
        {rrButton}
        {tradeButton}
        {mobileMoreMenu}
      </div>
      <CustomIntervalDialog
        open={customIntervalOpen}
        onOpenChange={setCustomIntervalOpen}
        activePeriod={activePeriod}
        onApply={setPeriod}
      />
    </div>
  );
}

export function Toolbar({ compact = false, workspaceLayout, onWorkspaceLayoutChange }: ToolbarProps) {
  if (compact) return <CompactToolbar />;
  return (
    <FullToolbar
      workspaceLayout={workspaceLayout}
      onWorkspaceLayoutChange={onWorkspaceLayoutChange}
    />
  );
}
