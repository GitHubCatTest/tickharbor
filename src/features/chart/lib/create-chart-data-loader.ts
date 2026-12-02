import { createDataLoader } from "@/core/headless";
import type { Datafeed, KlinechartsUIAction } from "@/core/headless";
import type { DataLoader, KLineData } from "@/core/klinechart";
import {
  ChartTypeTransformSession,
  type ChartTransformRequest,
} from "@/features/chart/lib/chart-types";
import { toHeikinAshiBar } from "./heikin-ashi";

type Dispatch = (action: KlinechartsUIAction) => void;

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
