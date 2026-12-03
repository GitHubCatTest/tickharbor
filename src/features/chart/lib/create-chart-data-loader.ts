import { createDataLoader } from "@/core/headless";
import type { Datafeed, KlinechartsUIAction } from "@/core/headless";
import type { DataLoader, KLineData } from "@/core/klinechart";
import {
  ChartTypeTransformSession,
  type ChartTransformRequest,
} from "@/features/chart/lib/chart-types";
import { toHeikinAshiBar } from "./heikin-ashi";

type Dispatch = (action: KlinechartsUIAction) => void;

export interface ChartTransformRequestRef {
  current: ChartTransformRequest;
}

function createHeikinAshiDataLoader(base: DataLoader): DataLoader {
  /** Last completed HA bar (used as prev for the forming bar). */
  let prevCompletedHa: KLineData | null = null;
  /** HA of the currently forming bar. */
  let formingHa: KLineData | null = null;

  return {
    getBars: async (params) => {
      if (params.type === "init") {
        prevCompletedHa = null;
        formingHa = null;
      }

      await base.getBars({
        ...params,
        callback: (data, meta) => {
          if (data.length === 0) {
            params.callback(data, meta);
            return;
          }

          const transformed: KLineData[] = [];
          let chain: KLineData | null = null;
          for (const bar of data) {
            const ha = toHeikinAshiBar(bar, chain);
            transformed.push(ha);
            chain = ha;
          }

          if (params.type === "init") {
            prevCompletedHa = chain;
            formingHa = chain;
          }

          params.callback(transformed, meta);
        },
      });
    },

    subscribeBar: (params) => {
      base.subscribeBar?.({
        ...params,
        callback: (raw) => {
          if (formingHa != null && raw.timestamp > formingHa.timestamp) {
            prevCompletedHa = formingHa;
          }

          const prev = prevCompletedHa;
          const ha = toHeikinAshiBar(raw, prev);
          formingHa = ha;
          params.callback(ha);
        },
      });
    },

    unsubscribeBar: (params) => {
      base.unsubscribeBar?.(params);
    },
  };
}

function createAdvancedDataLoader(
  base: DataLoader,
  transform: Extract<ChartTransformRequest, { kind: "advanced" }>,
): DataLoader {
  let session: ChartTypeTransformSession | null = null;
  let initGeneration = 0;

  return {
    getBars: async (params) => {
      if (params.type === "forward") {
        params.callback([], { forward: false, backward: false });
        return;
      }

      if (params.type !== "init") {
        await base.getBars(params);
        return;
      }

      initGeneration += 1;
      const generation = initGeneration;
      const requestSession = new ChartTypeTransformSession(
        transform.type,
        params.period,
        transform.configs,
      );
      session = requestSession;

      await base.getBars({
        ...params,
        callback: (data) => {
          if (generation !== initGeneration) {
            params.callback([], { forward: false, backward: false });
            return;
          }
          const transformed = requestSession.loadHistory(data, Date.now());
          params.callback(transformed, { forward: false, backward: false });
        },
      });
    },

    subscribeBar: (params) => {
      base.subscribeBar?.({
        ...params,
        callback: (raw) => {
          const activeSession = session;
          if (!activeSession) return;
          const emissions = activeSession.updateLive(raw);
          for (const bar of emissions) {
            params.callback(bar);
          }
        },
      });
    },

    unsubscribeBar: (params) => {
      base.unsubscribeBar?.(params);
    },
  };
}

function transformCacheKey(transform: ChartTransformRequest): string {
  if (!transform) return "native";
  if (transform.kind === "heikin") return "heikin";
  return `advanced:${transform.type}:${JSON.stringify(transform.configs)}`;
}

/**
 * Create ONE stable transforming loader whose active transform is read through
 * a ref. Chart-type changes are therefore applied by `chart.resetData()` rather
 * than by swapping the loader object. Keeping the loader stable matters in
 * multi-chart workspaces: a compact cell can change type without tearing down
 * its chart, while the shared generation-protected base loader can still
 * invalidate requests that were started before the reset.
 *
 * Transform-specific delegate loaders are cached by the exact request key so
 * non-time sessions (Renko/Kagi/etc.) retain their live-bar state for the
 * subscription that belongs to that session. Once a different transform is
 * selected, late live emissions from the old delegate are dropped even if the
 * underlying datafeed unsubscribe completes asynchronously.
 */
export function createDynamicChartDataLoader(
  base: DataLoader,
  transformRef: ChartTransformRequestRef,
): DataLoader {
  let heikinLoader: DataLoader | null = null;
  let advancedLoader: DataLoader | null = null;
  let advancedKey: string | null = null;

  const selectLoader = (): DataLoader => {
    const transform = transformRef.current;
    if (transform?.kind === "heikin") {
      heikinLoader ??= createHeikinAshiDataLoader(base);
      return heikinLoader;
    }
    if (transform?.kind === "advanced") {
      const key = transformCacheKey(transform);
      if (!advancedLoader || advancedKey !== key) {
        advancedKey = key;
        advancedLoader = createAdvancedDataLoader(base, transform);
      }
      return advancedLoader;
    }
    return base;
  };

  return {
    getBars: (params) => selectLoader().getBars(params),

    subscribeBar: (params) => {
      const delegate = selectLoader();
      delegate.subscribeBar?.({
        ...params,
        callback: (bar) => {
          // klinecharts unsubscribes before a type-change reset, but venue
          // implementations are not required to make that cancellation
          // synchronous. Never let an old transform write into the new series.
          if (selectLoader() === delegate) {
            params.callback(bar);
          }
        },
      });
    },

    unsubscribeBar: (params) => {
      base.unsubscribeBar?.(params);
    },
  };
}

/**
 * Wraps the terminal datafeed loader and optionally transforms OHLC into
 * Heikin Ashi or a configured non-time chart type before bars reach the chart.
 */
export function createChartDataLoader(
  datafeed: Datafeed,
  dispatch: Dispatch,
  transform: ChartTransformRequest = null,
): DataLoader {
  const base = createDataLoader(datafeed, dispatch);

  if (transform?.kind === "heikin") {
    return createHeikinAshiDataLoader(base);
  }
  if (transform?.kind === "advanced") {
    return createAdvancedDataLoader(base, transform);
  }
  return base;
}
