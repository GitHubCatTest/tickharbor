import { useEffect, useMemo, useRef } from "react";
import type { DataLoader } from "@/core/klinechart";
import { createDataLoader, useKlinechartsUI } from "@/core/headless";
import { useChartCandleTypes } from "@/features/chart/hooks/use-chart-candle-types";
import { createDynamicChartDataLoader } from "@/features/chart/lib/create-chart-data-loader";

/**
 * Provider-scoped chart data loader with the selected chart-type transform.
 *
 * The loader object stays stable across chart-type changes. That is important
 * for compact workspace cells: changing Renko/Heikin Ashi/native rendering must
 * reset the chart data without recreating the chart instance or invalidating
 * the provider lifecycle. The transform itself is read through a ref at request
 * time, while this hook issues the explicit reset that makes klinecharts reload
 * with the newly selected transform.
 */
export function useChartTypeDataLoader(): DataLoader {
  const {
    state,
    dispatch,
    datafeed,
    replayActiveRef,
    replaySavedDataRef,
    replayIndexRef,
  } = useKlinechartsUI();
  const { transform } = useChartCandleTypes();
  const transformRef = useRef(transform);
  // Shared across loader instances of THIS provider/chart only. It must not be
  // module scoped: adjacent workspace cells have independent in-flight loads.
  const loaderGenRef = useRef(0);

  const dataLoader = useMemo(() => {
    const base = createDataLoader(
      datafeed,
      dispatch,
      {
        active: replayActiveRef,
        savedData: replaySavedDataRef,
        index: replayIndexRef,
      },
      // Passing the ref object is safe; it is dereferenced only by asynchronous
      // loader callbacks after React has committed the loader.
      // eslint-disable-next-line react-hooks/refs
      loaderGenRef,
    );
    return createDynamicChartDataLoader(base, transformRef);
  }, [datafeed, dispatch, replayActiveRef, replaySavedDataRef, replayIndexRef]);

  useEffect(() => {
    const changed = transformRef.current !== transform;
    transformRef.current = transform;
    if (!changed) return;

    // A fresh chart reads the current transform during its initial load. An
    // existing chart needs an explicit reset because the stable loader object
    // intentionally does not trigger KLineChart's setDataLoader effect.
    state.chart?.resetData();
  }, [state.chart, transform]);

  return dataLoader;
}
