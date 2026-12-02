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

export const HEIKIN_ASHI_KEY = "heikin_ashi";
export const CHART_TYPE_CONFIGS_STORAGE_KEY = "chartTypeConfigs";

const EXTENDED_CANDLE_TYPES: CandleTypeItem[] = [
  ...CANDLE_TYPES,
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

function loadSelectedType(): string {
  const saved = loadPersisted<string>("candleType", "candle_solid");
  return isExtendedCandleType(saved) ? saved : "candle_solid";
}

function nativeCandleTypeFor(key: string): string {
  return key === HEIKIN_ASHI_KEY || isAdvancedChartTypeKey(key) ? "candle_solid" : key;
}

export function ChartCandleTypesProvider({ children }: { children: ReactNode }) {
  const { candleType, setCandleType } = useKlinechartsUISettings();
  const [selectedType, setSelectedType] = useState(loadSelectedType);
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

    const nativeType = nativeCandleTypeFor(selectedType);
    if (nativeType !== candleType) {
      setCandleType(nativeType);
    }
  }, [candleType, selectedType, setCandleType]);

  const nativeTypeSynchronized = useRef(false);
  useEffect(() => {
    if (selectedType === HEIKIN_ASHI_KEY || isAdvancedChartTypeKey(selectedType)) return;
    if (!CANDLE_TYPES.some((type) => type.key === candleType)) return;
    if (candleType === selectedType) {
      nativeTypeSynchronized.current = true;
      return;
    }
    if (!nativeTypeSynchronized.current) return;

    setSelectedType(candleType);
    savePersisted("candleType", candleType);
  }, [candleType, selectedType]);

  const setChartType = useCallback(
    (key: string) => {
      const nextKey = isExtendedCandleType(key) ? key : "candle_solid";
      savePersisted("candleType", nextKey);
      setSelectedType(nextKey);
      setCandleType(nativeCandleTypeFor(nextKey));
    },
    [setCandleType],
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
