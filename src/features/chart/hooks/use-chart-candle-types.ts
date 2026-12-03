import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CANDLE_TYPES,
  TIME_SERIES_CHART_TYPES,
  isTimeSeriesChartTypeKey,
  nativeCandleTypeForChartType,
  useKlinechartsUI,
  useKlinechartsUISettings,
  type CandleTypeItem,
} from "@/core/headless";
import { loadPersisted, savePersisted } from "@/features/chart/hooks/use-persistent-state";
import {
  ADVANCED_CHART_TYPE_KEYS,
  DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
  isAdvancedChartTypeKey,
  normalizeAdvancedChartTypeConfigs,
  validateAdvancedChartTypeConfigs,
  type AdvancedChartTypeConfigs,
  type AdvancedChartTypeKey,
  type ChartTransformRequest,
} from "@/features/chart/lib/chart-types";
import { syncTimeSeriesChartType } from "@/features/chart/lib/chart-types/time-series-controller";

export const HEIKIN_ASHI_KEY = "heikin_ashi";
export const CHART_TYPE_CONFIGS_STORAGE_KEY = "chartTypeConfigs";

const EXTENDED_CANDLE_TYPES: CandleTypeItem[] = [
  ...CANDLE_TYPES,
  ...TIME_SERIES_CHART_TYPES,
  { key: HEIKIN_ASHI_KEY, localeKey: HEIKIN_ASHI_KEY },
  ...ADVANCED_CHART_TYPE_KEYS.map((key) => ({ key, localeKey: key })),
];

const HEIKIN_TRANSFORM: ChartTransformRequest = { kind: "heikin" };

export type ChartTypeKey = (typeof EXTENDED_CANDLE_TYPES)[number]["key"];

interface ChartCandleTypesContextValue {
  candleTypes: CandleTypeItem[];
  selectedType: string;
  heikinEnabled: boolean;
  advancedType: AdvancedChartTypeKey | null;
  transform: ChartTransformRequest;
  chartTypeConfigs: AdvancedChartTypeConfigs;
  setChartType: (key: string) => void;
  updateChartTypeConfig: <K extends AdvancedChartTypeKey>(
    type: K,
    patch: Partial<AdvancedChartTypeConfigs[K]>,
  ) => void;
  resetChartTypeConfigs: () => void;
}

const ChartCandleTypesContext = createContext<ChartCandleTypesContextValue | null>(null);

function isExtendedCandleType(key: unknown): key is string {
  return typeof key === "string" && EXTENDED_CANDLE_TYPES.some((type) => type.key === key);
}

function loadSelectedType(selectionStorageKey: string): string {
  const globalSelection = loadPersisted<string>("candleType", "candle_solid");
  const saved =
    selectionStorageKey === "candleType"
      ? globalSelection
      : loadPersisted<string>(selectionStorageKey, globalSelection);
  return isExtendedCandleType(saved) ? saved : "candle_solid";
}

function proxyNativeCandleTypeFor(key: string): string {
  return key === HEIKIN_ASHI_KEY || isAdvancedChartTypeKey(key)
    ? "candle_solid"
    : nativeCandleTypeForChartType(key);
}

export function ChartCandleTypesProvider({
  children,
  selectionStorageKey = "candleType",
}: {
  children: ReactNode;
  /**
   * Persistence key for the selected display type. The singleton terminal uses
   * the legacy global `candleType` key; compact workspace cells pass stable
   * per-cell keys so simultaneously mounted cells can keep independent types
   * and restore them after layout-driven unmounts.
   */
  selectionStorageKey?: string;
}) {
  const {
    candleType,
    setCandleType,
    candleUpColor,
    candleDownColor,
    compareRule,
  } = useKlinechartsUISettings();
  const { state } = useKlinechartsUI();
  const [selectedType, setSelectedType] = useState(() => loadSelectedType(selectionStorageKey));
  const [chartTypeConfigs, setChartTypeConfigs] = useState<AdvancedChartTypeConfigs>(() =>
    normalizeAdvancedChartTypeConfigs(
      loadPersisted(CHART_TYPE_CONFIGS_STORAGE_KEY, DEFAULT_ADVANCED_CHART_TYPE_CONFIGS),
    ),
  );
  const configsRef = useRef(chartTypeConfigs);
  const restored = useRef(false);

  useEffect(() => {
    configsRef.current = chartTypeConfigs;
  }, [chartTypeConfigs]);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;

    const nativeType = proxyNativeCandleTypeFor(selectedType);
    if (nativeType !== candleType) {
      setCandleType(nativeType);
    }
  }, [candleType, selectedType, setCandleType]);

  const nativeTypeSynchronized = useRef(false);
  useEffect(() => {
    if (
      selectedType === HEIKIN_ASHI_KEY ||
      isAdvancedChartTypeKey(selectedType) ||
      isTimeSeriesChartTypeKey(selectedType)
    ) return;
    if (!CANDLE_TYPES.some((type) => type.key === candleType)) return;
    if (candleType === selectedType) {
      nativeTypeSynchronized.current = true;
      return;
    }
    if (!nativeTypeSynchronized.current) return;

    setSelectedType(candleType);
    savePersisted(selectionStorageKey, candleType);
  }, [candleType, selectedType, selectionStorageKey]);

  // Reassert the custom time-series renderer after every commit. This effect
  // is intentionally registered after useKlinechartsUISettings: that settings
  // hook owns the base native style layer and may rewrite it whenever any UI
  // setting changes, while this layer only hides the proxy series required by
  // the selected display type. The sync helper is idempotent, so ordinary
  // commits do not cause redundant chart redraws.
  useEffect(() => {
    const chart = state.chart;
    if (!chart) return;
    syncTimeSeriesChartType(chart, selectedType, {
      candleUpColor,
      candleDownColor,
      compareRule,
      pricePrecision: state.symbol?.pricePrecision ?? 2,
    });
  });

  const setChartType = useCallback(
    (key: string) => {
      const nextKey = isExtendedCandleType(key) ? key : "candle_solid";
      savePersisted(selectionStorageKey, nextKey);
      setSelectedType(nextKey);
      setCandleType(proxyNativeCandleTypeFor(nextKey));
    },
    [setCandleType, selectionStorageKey],
  );

  const updateChartTypeConfig = useCallback(
    <K extends AdvancedChartTypeKey>(
      type: K,
      patch: Partial<AdvancedChartTypeConfigs[K]>,
    ) => {
      const previous = configsRef.current;
      const next: AdvancedChartTypeConfigs = {
        ...previous,
        [type]: { ...previous[type], ...patch },
      };
      try {
        validateAdvancedChartTypeConfigs(next);
      } catch {
        return;
      }
      configsRef.current = next;
      savePersisted(CHART_TYPE_CONFIGS_STORAGE_KEY, next);
      setChartTypeConfigs(next);
    },
    [],
  );

  const resetChartTypeConfigs = useCallback(() => {
    const next = normalizeAdvancedChartTypeConfigs(DEFAULT_ADVANCED_CHART_TYPE_CONFIGS);
    configsRef.current = next;
    savePersisted(CHART_TYPE_CONFIGS_STORAGE_KEY, next);
    setChartTypeConfigs(next);
  }, []);

  const heikinEnabled = selectedType === HEIKIN_ASHI_KEY;
  const advancedType = isAdvancedChartTypeKey(selectedType)
    ? (selectedType as AdvancedChartTypeKey)
    : null;

  const transform = useMemo<ChartTransformRequest>(() => {
    if (heikinEnabled) return HEIKIN_TRANSFORM;
    if (advancedType) {
      return { kind: "advanced", type: advancedType, configs: chartTypeConfigs };
    }
    return null;
  }, [heikinEnabled, advancedType, chartTypeConfigs]);

  const value = useMemo(
    () => ({
      candleTypes: EXTENDED_CANDLE_TYPES,
      selectedType,
      heikinEnabled,
      advancedType,
      transform,
      chartTypeConfigs,
      setChartType,
      updateChartTypeConfig,
      resetChartTypeConfigs,
    }),
    [
      selectedType,
      heikinEnabled,
      advancedType,
      transform,
      chartTypeConfigs,
      setChartType,
      updateChartTypeConfig,
      resetChartTypeConfigs,
    ],
  );

  return createElement(ChartCandleTypesContext.Provider, { value }, children);
}

export function useChartCandleTypes(): ChartCandleTypesContextValue {
  const ctx = useContext(ChartCandleTypesContext);
  if (!ctx) {
    throw new Error("useChartCandleTypes must be used within ChartCandleTypesProvider");
  }
  return ctx;
}
