import {
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { Chart, FormatExtendText, Period, YAxisOverride } from "klinecharts";
import { useKlinechartsUI, useKlinechartsUIDispatch } from "../provider/ChartTerminalContext";
import type { SharedState } from "../provider/types";
import {
  CANDLE_TYPES,
  PRICE_AXIS_TYPES,
  YAXIS_POSITIONS,
  COMPARE_RULES,
  TOOLTIP_SHOW_RULES,
  type PriceAxisType,
  type YAxisPosition,
  type CompareRule,
  type TooltipShowRule,
} from "../data/candle-types";
import {
  CHART_ZOOM_ANCHORS,
  DEFAULT_KLINECHARTS_UI_SETTINGS,
  buildChartInteractionBehavior,
  buildKlinechartsSettingsStyles,
  buildPriceAxisOverride,
  createBarCountdownFormatter,
  extendedSettingsStorageKey,
  normalizeKlinechartsUISettings,
  splitKlinechartsUISettingsForPersistence,
  type ChartZoomAnchor,
  type KlinechartsUISettingsState,
} from "./klinechartsUISettingsModel";

export type {
  ChartZoomAnchor,
  ExtendedKlinechartsUISettings,
  KlinechartsUISettingsState,
  LegacyKlinechartsUISettings,
} from "./klinechartsUISettingsModel";

export interface CandleTypeItem {
  key: string;
  localeKey: string;
}

export interface UseKlinechartsUISettingsReturn extends KlinechartsUISettingsState {
  candleTypes: CandleTypeItem[];
  priceAxisTypes: { key: PriceAxisType; localeKey: string }[];
  yAxisPositions: { key: YAxisPosition; localeKey: string }[];
  compareRules: { key: CompareRule; localeKey: string }[];
  tooltipShowRules: { key: TooltipShowRule; localeKey: string }[];
  zoomAnchors: { key: ChartZoomAnchor; localeKey: string }[];
  setCandleType: (type: string) => void;
  setCandleUpColor: (color: string) => void;
  setCandleDownColor: (color: string) => void;
  setCompareRule: (rule: CompareRule) => void;
  setShowLastPrice: (show: boolean) => void;
  setShowLastPriceLine: (show: boolean) => void;
  setShowHighPrice: (show: boolean) => void;
  setShowLowPrice: (show: boolean) => void;
  setShowIndicatorLastValue: (show: boolean) => void;
  setPriceAxisType: (type: PriceAxisType) => void;
  setYAxisPosition: (position: YAxisPosition) => void;
  setYAxisInside: (inside: boolean) => void;
  setReverseCoordinate: (reverse: boolean) => void;
  setShowTimeAxis: (show: boolean) => void;
  setShowGrid: (show: boolean) => void;
  setShowCrosshair: (show: boolean) => void;
  setShowCandleTooltip: (show: boolean) => void;
  setShowIndicatorTooltip: (show: boolean) => void;
  setTooltipShowRule: (rule: TooltipShowRule) => void;
  setShowPriceAxisLabels: (show: boolean) => void;
  setShowTimeAxisLabels: (show: boolean) => void;
  setShowHorizontalGrid: (show: boolean) => void;
  setShowVerticalGrid: (show: boolean) => void;
  setShowCrosshairHorizontalLine: (show: boolean) => void;
  setShowCrosshairVerticalLine: (show: boolean) => void;
  setShowCrosshairPriceLabel: (show: boolean) => void;
  setShowCrosshairTimeLabel: (show: boolean) => void;
  setShowBarCountdown: (show: boolean) => void;
  setScrollEnabled: (enabled: boolean) => void;
  setZoomEnabled: (enabled: boolean) => void;
  setZoomAnchor: (anchor: ChartZoomAnchor) => void;
  resetToDefaults: () => void;
}

const defaultSettings = DEFAULT_KLINECHARTS_UI_SETTINGS;

function parseStoredJson(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

type CountdownFormatterEntry = {
  original: FormatExtendText;
  wrapped: FormatExtendText;
};

/**
 * Host-provided formatters captured before the countdown wrapper is installed.
 * The entry is removed again when the feature is disabled, so a chart whose
 * countdown has never been enabled keeps its formatter untouched.
 */
const countdownFormatterByChart = new WeakMap<Chart, CountdownFormatterEntry>();

function applyBarCountdownFormatter(
  chart: Chart,
  enabled: boolean,
  period: Period,
): void {
  if (!enabled) {
    const entry = countdownFormatterByChart.get(chart);
    if (!entry) return;
    // If a host replaced the formatter while the countdown was active, do not
    // clobber that newer formatter while cleaning up.
    if (chart.getFormatter().formatExtendText === entry.wrapped) {
      chart.setFormatter({ formatExtendText: entry.original });
    }
    countdownFormatterByChart.delete(chart);
    return;
  }

  let entry = countdownFormatterByChart.get(chart);
  if (!entry) {
    const original = chart.getFormatter().formatExtendText;
    entry = { original, wrapped: original };
    countdownFormatterByChart.set(chart, entry);
  }
  const wrapped = createBarCountdownFormatter({
    enabled,
    period,
    fallback: entry.original,
  });
  entry.wrapped = wrapped;
  chart.setFormatter({ formatExtendText: wrapped });
}

export function useKlinechartsUISettings(): UseKlinechartsUISettingsReturn {
  const { state, onSettingsChange } = useKlinechartsUI();
  const { storage, settingsStore } = useKlinechartsUIDispatch();

  // Settings live in a provider-owned store, NOT in this hook's useState: two
  // components calling the hook used to get two independent copies, each
  // writing the whole slice to the same storage key, so a change made in one
  // panel was invisible to (and eventually overwritten by) the other.
  const store = settingsStore as unknown as SharedState<
    KlinechartsUISettingsState | null
  >;
  const stored = useSyncExternalStore(store.subscribe, store.get, store.get);
  const settings = stored ?? defaultSettings;

  const setSettings = useCallback(
    (updater: (prev: KlinechartsUISettingsState) => KlinechartsUISettingsState) => {
      store.set((prev) => updater(prev ?? defaultSettings));
    },
    [store],
  );

  // Hydrate the shared store once per provider (first instance wins). The
  // legacy key remains exactly backup-compatible. Additive settings hydrate
  // from a sidecar; if an early/in-progress build ever wrote them into the
  // legacy object, normalization lifts them into memory and the first persist
  // pass migrates them out of that strict legacy record.
  const hydratedRef = useRef(false);
  const lastNotifiedRef = useRef<string | null>(null);
  const lastPersistedLegacyRef = useRef<string | null>(null);
  const lastPersistedExtendedRef = useRef<string | null>(null);
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (store.get() !== null) return;
    let initial = defaultSettings;
    if (storage && storage.persists("settings")) {
      const legacyKey = storage.key("settings");
      initial = normalizeKlinechartsUISettings(
        parseStoredJson(storage.adapter.getItem(legacyKey)),
        initial,
      );
      initial = normalizeKlinechartsUISettings(
        parseStoredJson(storage.adapter.getItem(extendedSettingsStorageKey(legacyKey))),
        initial,
      );
    }
    store.set(initial);
  }, [store, storage]);

  // Consumer notification. The callback is read through a ref so an inline
  // (unstable) `onSettingsChange` prop does not re-fire on every render — the
  // old version had the callback in its dep array and spammed the consumer.
  const onSettingsChangeRef = useRef(onSettingsChange);
  useEffect(() => {
    onSettingsChangeRef.current = onSettingsChange;
  });
  useEffect(() => {
    // Skip the pre-hydration commit: the hydration effect above runs in the
    // same commit, but this closure still sees the PRE-hydration defaults —
    // seeding the baseline with them fired a phantom onSettingsChange on
    // mount whenever the persisted settings differed from the defaults.
    if (stored === null) return;
    const json = JSON.stringify(settings);
    if (lastNotifiedRef.current === null) {
      // First hydrated snapshot is not a user change.
      lastNotifiedRef.current = json;
      return;
    }
    if (lastNotifiedRef.current === json) return;
    lastNotifiedRef.current = json;
    onSettingsChangeRef.current?.({ ...settings });
  }, [stored, settings]);

  // Persist through the configured adapter whenever settings change. The
  // legacy object is deliberately stripped to the original backup schema;
  // additive interaction settings use `${key}.interaction` instead. Writing
  // canonical normalized JSON is also the migration step that removes unknown
  // or misplaced keys from an older/corrupt legacy record.
  useEffect(() => {
    if (!storage || !storage.persists("settings")) return;
    if (stored === null) return;
    const { legacy, extended } = splitKlinechartsUISettingsForPersistence(settings);
    const legacyKey = storage.key("settings");
    const legacyJson = JSON.stringify(legacy);
    const extendedJson = JSON.stringify(extended);
    if (lastPersistedLegacyRef.current !== legacyJson) {
      try {
        storage.adapter.setItem(legacyKey, legacyJson);
        lastPersistedLegacyRef.current = legacyJson;
      } catch {
        // adapter failure is non-fatal; retry on the next settings change
      }
    }
    if (lastPersistedExtendedRef.current !== extendedJson) {
      try {
        storage.adapter.setItem(extendedSettingsStorageKey(legacyKey), extendedJson);
        lastPersistedExtendedRef.current = extendedJson;
      } catch {
        // adapter failure is non-fatal; retry on the next settings change
      }
    }
  }, [stored, settings, storage]);

  const candleTypes = useMemo(
    () =>
      CANDLE_TYPES.map((ct) => ({
        key: ct.key,
        localeKey: ct.localeKey,
      })),
    []
  );

  const priceAxisTypes = useMemo(
    () => PRICE_AXIS_TYPES.map((pat) => ({ key: pat, localeKey: pat })),
    []
  );

  const yAxisPositions = useMemo(
    () => YAXIS_POSITIONS.map((p) => ({ key: p, localeKey: p })),
    []
  );

  const compareRules = useMemo(
    () => COMPARE_RULES.map((r) => ({ key: r, localeKey: r })),
    []
  );

  const tooltipShowRules = useMemo(
    () => TOOLTIP_SHOW_RULES.map((r) => ({ key: r, localeKey: r })),
    []
  );

  const zoomAnchors = useMemo(
    () => CHART_ZOOM_ANCHORS.map((anchor) => ({ key: anchor, localeKey: anchor })),
    []
  );

  const applyPaneAxis = useCallback(
    (axis: YAxisOverride) => {
      // klinecharts v10: axis configuration moved off setPaneOptions to
      // overrideYAxis. The runtime parameter is a YAxisOverride (the 10.1.0
      // typings merely misname the parameter variable `xAxis`).
      state.chart?.overrideYAxis?.(axis);
    },
    [state.chart]
  );

  const applyAxisPatch = useCallback(
    (patch: Partial<Pick<KlinechartsUISettingsState,
      "priceAxisType" | "yAxisPosition" | "yAxisInside" | "reverseCoordinate"
    >>) => {
      const current = store.get() ?? defaultSettings;
      applyPaneAxis(buildPriceAxisOverride({ ...current, ...patch }));
    },
    [applyPaneAxis, store]
  );

  // Single owner of the chart's style and interaction state. Re-applies
  // whenever the chart instance, theme, settings OR countdown period changes:
  // theme preset rebasing can clobber custom styles, a fresh chart starts with
  // library defaults, and the bar countdown formatter closes over the active
  // period.
  const settingsJson = JSON.stringify(settings);
  const periodKey = `${state.period.type}:${state.period.span}`;
  const lastAppliedRef = useRef<{
    chart: unknown;
    theme: string;
    json: string;
    periodKey: string;
  } | null>(null);
  useEffect(() => {
    const chart = state.chart;
    if (!chart) return;
    const prev = lastAppliedRef.current;
    const themeChanged = !prev || prev.chart !== chart || prev.theme !== state.theme;
    const behaviorChanged =
      !prev || prev.json !== settingsJson || prev.periodKey !== periodKey;
    if (!themeChanged && !behaviorChanged) return;
    lastAppliedRef.current = { chart, theme: state.theme, json: settingsJson, periodKey };

    // Rebase the preset only on theme change / fresh chart: re-applying the
    // theme on every settings change would clobber unrelated `styles`-prop
    // customizations the provider applies on its own effect.
    if (themeChanged) {
      chart.setStyles(state.theme);
    }
    chart.setStyles(buildKlinechartsSettingsStyles(settings));
    applyPaneAxis(buildPriceAxisOverride(settings));

    const behavior = buildChartInteractionBehavior(settings);
    chart.setScrollEnabled(behavior.scrollEnabled);
    chart.setZoomEnabled(behavior.zoomEnabled);
    chart.setZoomAnchor(behavior.zoomAnchor);
    const dom = chart.getDom();
    if (dom) dom.style.cursor = behavior.cursor;

    applyBarCountdownFormatter(chart, settings.showBarCountdown, state.period);
    // settingsJson covers `settings`; state.period is represented by periodKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.chart, state.theme, settingsJson, periodKey, applyPaneAxis]);

  const applyStyle = useCallback(
    (path: string, value: unknown) => {
      const parts = path.split(".");
      const styleObj: Record<string, unknown> = {};
      let current: Record<string, unknown> = styleObj;
      for (let i = 0; i < parts.length - 1; i++) {
        current[parts[i]] = {};
        current = current[parts[i]] as Record<string, unknown>;
      }
      current[parts[parts.length - 1]] = value;
      state.chart?.setStyles(styleObj);
    },
    [state.chart]
  );

  const setCandleType = useCallback(
    (type: string) => {
      applyStyle("candle.type", type);
      setSettings((s) => ({ ...s, candleType: type }));
    },
    [applyStyle, setSettings]
  );

  const setCandleUpColor = useCallback(
    (color: string) => {
      state.chart?.setStyles({
        candle: {
          bar: { upColor: color, upBorderColor: color, upWickColor: color },
        },
      });
      setSettings((s) => ({ ...s, candleUpColor: color }));
    },
    [state.chart, setSettings]
  );

  const setCandleDownColor = useCallback(
    (color: string) => {
      state.chart?.setStyles({
        candle: {
          bar: { downColor: color, downBorderColor: color, downWickColor: color },
        },
      });
      setSettings((s) => ({ ...s, candleDownColor: color }));
    },
    [state.chart, setSettings]
  );

  const setCompareRule = useCallback(
    (rule: CompareRule) => {
      applyStyle("candle.bar.compareRule", rule);
      setSettings((s) => ({ ...s, compareRule: rule }));
    },
    [applyStyle, setSettings]
  );

  const setShowLastPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.last.show", show);
      setSettings((s) => ({ ...s, showLastPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowLastPriceLine = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.last.line.show", show);
      setSettings((s) => ({ ...s, showLastPriceLine: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowHighPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.high.show", show);
      setSettings((s) => ({ ...s, showHighPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowLowPrice = useCallback(
    (show: boolean) => {
      applyStyle("candle.priceMark.low.show", show);
      setSettings((s) => ({ ...s, showLowPrice: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowIndicatorLastValue = useCallback(
    (show: boolean) => {
      applyStyle("indicator.lastValueMark.show", show);
      setSettings((s) => ({ ...s, showIndicatorLastValue: show }));
    },
    [applyStyle, setSettings]
  );

  const setPriceAxisType = useCallback(
    (type: PriceAxisType) => {
      applyAxisPatch({ priceAxisType: type });
      setSettings((s) => ({ ...s, priceAxisType: type }));
    },
    [applyAxisPatch, setSettings]
  );

  const setYAxisPosition = useCallback(
    (position: YAxisPosition) => {
      applyAxisPatch({ yAxisPosition: position });
      setSettings((s) => ({ ...s, yAxisPosition: position }));
    },
    [applyAxisPatch, setSettings]
  );

  const setYAxisInside = useCallback(
    (inside: boolean) => {
      applyAxisPatch({ yAxisInside: inside });
      setSettings((s) => ({ ...s, yAxisInside: inside }));
    },
    [applyAxisPatch, setSettings]
  );

  const setReverseCoordinate = useCallback(
    (reverse: boolean) => {
      applyAxisPatch({ reverseCoordinate: reverse });
      setSettings((s) => ({ ...s, reverseCoordinate: reverse }));
    },
    [applyAxisPatch, setSettings]
  );

  const setShowGrid = useCallback(
    (show: boolean) => {
      applyStyle("grid.show", show);
      setSettings((s) => ({ ...s, showGrid: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowTimeAxis = useCallback(
    (show: boolean) => {
      applyStyle("xAxis.show", show);
      setSettings((s) => ({ ...s, showTimeAxis: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowCrosshair = useCallback(
    (show: boolean) => {
      applyStyle("crosshair.show", show);
      const dom = state.chart?.getDom();
      if (dom) dom.style.cursor = show ? "crosshair" : "default";
      setSettings((s) => ({ ...s, showCrosshair: show }));
    },
    [applyStyle, state.chart, setSettings]
  );

  const setShowCandleTooltip = useCallback(
    (show: boolean) => {
      applyStyle("candle.tooltip.show", show);
      setSettings((s) => ({ ...s, showCandleTooltip: show }));
    },
    [applyStyle, setSettings]
  );

  const setShowIndicatorTooltip = useCallback(
    (show: boolean) => {
      applyStyle("indicator.tooltip.show", show);
      setSettings((s) => ({ ...s, showIndicatorTooltip: show }));
    },
    [applyStyle, setSettings]
  );

  const setTooltipShowRule = useCallback(
    (rule: TooltipShowRule) => {
      state.chart?.setStyles({
        candle: { tooltip: { showRule: rule } },
        indicator: { tooltip: { showRule: rule } },
      });
      setSettings((s) => ({ ...s, tooltipShowRule: rule }));
    },
    [state.chart, setSettings]
  );

  const setShowPriceAxisLabels = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showPriceAxisLabels: show })),
    [setSettings]
  );
  const setShowTimeAxisLabels = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showTimeAxisLabels: show })),
    [setSettings]
  );
  const setShowHorizontalGrid = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showHorizontalGrid: show })),
    [setSettings]
  );
  const setShowVerticalGrid = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showVerticalGrid: show })),
    [setSettings]
  );
  const setShowCrosshairHorizontalLine = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showCrosshairHorizontalLine: show })),
    [setSettings]
  );
  const setShowCrosshairVerticalLine = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showCrosshairVerticalLine: show })),
    [setSettings]
  );
  const setShowCrosshairPriceLabel = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showCrosshairPriceLabel: show })),
    [setSettings]
  );
  const setShowCrosshairTimeLabel = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showCrosshairTimeLabel: show })),
    [setSettings]
  );
  const setShowBarCountdown = useCallback(
    (show: boolean) => setSettings((s) => ({ ...s, showBarCountdown: show })),
    [setSettings]
  );
  const setScrollEnabled = useCallback(
    (enabled: boolean) => setSettings((s) => ({ ...s, scrollEnabled: enabled })),
    [setSettings]
  );
  const setZoomEnabled = useCallback(
    (enabled: boolean) => setSettings((s) => ({ ...s, zoomEnabled: enabled })),
    [setSettings]
  );
  const setZoomAnchor = useCallback(
    (anchor: ChartZoomAnchor) => setSettings((s) => ({ ...s, zoomAnchor: anchor })),
    [setSettings]
  );

  const resetToDefaults = useCallback(() => {
    setSettings(() => ({ ...defaultSettings }));
    state.chart?.setStyles(state.theme);
    state.chart?.setStyles(buildKlinechartsSettingsStyles(defaultSettings));
    applyPaneAxis(buildPriceAxisOverride(defaultSettings));
    if (state.chart) {
      const behavior = buildChartInteractionBehavior(defaultSettings);
      state.chart.setScrollEnabled(behavior.scrollEnabled);
      state.chart.setZoomEnabled(behavior.zoomEnabled);
      state.chart.setZoomAnchor(behavior.zoomAnchor);
      const dom = state.chart.getDom();
      if (dom) dom.style.cursor = behavior.cursor;
      applyBarCountdownFormatter(state.chart, defaultSettings.showBarCountdown, state.period);
    }
  }, [state.chart, state.theme, state.period, applyPaneAxis, setSettings]);

  return {
    ...settings,
    candleTypes,
    priceAxisTypes,
    yAxisPositions,
    compareRules,
    tooltipShowRules,
    zoomAnchors,
    setCandleType,
    setCandleUpColor,
    setCandleDownColor,
    setCompareRule,
    setShowLastPrice,
    setShowLastPriceLine,
    setShowHighPrice,
    setShowLowPrice,
    setShowIndicatorLastValue,
    setPriceAxisType,
    setYAxisPosition,
    setYAxisInside,
    setReverseCoordinate,
    setShowTimeAxis,
    setShowGrid,
    setShowCrosshair,
    setShowCandleTooltip,
    setShowIndicatorTooltip,
    setTooltipShowRule,
    setShowPriceAxisLabels,
    setShowTimeAxisLabels,
    setShowHorizontalGrid,
    setShowVerticalGrid,
    setShowCrosshairHorizontalLine,
    setShowCrosshairVerticalLine,
    setShowCrosshairPriceLabel,
    setShowCrosshairTimeLabel,
    setShowBarCountdown,
    setScrollEnabled,
    setZoomEnabled,
    setZoomAnchor,
    resetToDefaults,
  };
}
