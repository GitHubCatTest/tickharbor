import type { Dispatch, MutableRefObject } from "react";
import type { DataLoader, KLineData } from "klinecharts";
import type { Datafeed, KlinechartsUIAction, PartialSymbolInfo } from "../provider/types";
import {
  detectPricePrecision,
  preferVenuePricePrecision,
  readVenuePricePrecision,
  validPricePrecision,
  type VenuePricePrecisionDecision,
} from "./pricePrecision";

/**
 * Replay context. While `active` is true, the loader serves the saved buffer
 * truncated to `[0, index)` instead of hitting the live datafeed, so calling
 * `chart.resetData()` re-renders the chart with exactly the replayed prefix.
 * klinecharts v10 removed the imperative `updateData` / `clearData` API, so
 * replay drives the chart purely through the DataLoader. All fields are refs so
 * a single loader instance (created once per chart) always reads the current
 * replay state without being recreated.
 */
export interface ReplayDataLoaderContext {
  active: MutableRefObject<boolean>;
  savedData: MutableRefObject<KLineData[]>;
  index: MutableRefObject<number>;
}

function normalizedSource(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Resolve venue-authoritative price precision without letting metadata lookup
 * failure affect candle loading. Embedded metadata covers symbols picked from
 * search; `Datafeed.resolveSymbol` covers reduced URL/storage symbols. A
 * resolved top-level precision counts as venue metadata, while the loader's
 * own top-level precision deliberately does not: klinecharts merges its
 * procedural default into the object passed here, so treating it as venue
 * truth would mask the heuristic fallback.
 */
async function resolveVenuePricePrecision(
  datafeed: Datafeed,
  symbol: PartialSymbolInfo,
): Promise<VenuePricePrecisionDecision | null> {
  const embedded = readVenuePricePrecision(symbol);
  if (typeof datafeed.resolveSymbol !== "function") return embedded;

  try {
    const match = await datafeed.resolveSymbol(symbol);
    if (!match || match.ticker !== symbol.ticker) return embedded;

    const requestedSource = normalizedSource(symbol.source);
    const matchedSource = normalizedSource(match.source);
    if (requestedSource && matchedSource && requestedSource !== matchedSource) {
      return embedded;
    }

    const resolved = readVenuePricePrecision(match, {
      includeSymbolPricePrecision: true,
    });
    return preferVenuePricePrecision(embedded, resolved);
  } catch {
    return embedded;
  }
}

/**
 * Creates a klinecharts DataLoader from a Datafeed instance.
 * This bridges the react-klinecharts-ui Datafeed interface to the
 * klinecharts native DataLoader format used by KLineChart component.
 *
 * In klinecharts terminology:
 * - "init" = initial data load
 * - "forward" = load older data (user scrolled left into history)
 * - "backward" = load newer data (user scrolled right)
 *
 * When a `replay` context is provided, `getBars`/`subscribeBar` short-circuit
 * during an active replay session to serve the saved buffer (see
 * {@link ReplayDataLoaderContext}). The replay intercept is scoped to this
 * loader only — direct `datafeed` consumers (e.g. `useCompare`) are unaffected.
 *
 * `genRef` optionally shares the init-generation counter across loader
 * instances of the SAME chart (ChartCanvas passes one ref per chart, kept
 * across datafeed swaps). Without it, an init still in flight on an OLD loader
 * (e.g. the datafeed was swapped mid-load) passes its per-closure generation
 * check and delivers stale bars onto the freshly reset chart. Never share one
 * ref between different charts — every new init would wrongly invalidate the
 * other chart's in-flight requests.
 */
export function createDataLoader(
  datafeed: Datafeed,
  dispatch: Dispatch<KlinechartsUIAction>,
  replay?: ReplayDataLoaderContext,
  genRef?: MutableRefObject<number>,
): DataLoader {
  let oldestTimestamp: number | null = null;
  // Incremented on every "init" request. Forward requests capture the value at
  // their start and bail out if a newer init has begun while they were
  // in-flight. Falls back to a per-loader counter when no shared ref is given.
  const genCounter = genRef ?? { current: 0 };
  // Concurrent init+forward requests share a single boolean in provider state;
  // a naive finally-dispatch(false) lets whichever request settles first clear
  // the flag while the other is still loading. Count in-flight requests and
  // clear the flag only when the last one settles.
  let pendingRequests = 0;
  const setLoading = (isLoading: boolean) => {
    pendingRequests = Math.max(0, pendingRequests + (isLoading ? 1 : -1));
    dispatch({ type: "SET_LOADING", isLoading: pendingRequests > 0 });
  };

  const isReplaying = () => replay?.active.current === true;

  return {
    getBars: async (params) => {
      // Generation captured by the init/forward branches; read by every settle
      // path so a STALE request never invokes its callback after a newer init
      // reset the chart. Even an empty init callback would mutate the freshly
      // loaded chart, while an empty forward callback would disable pagination.
      let gen: number | null = null;
      try {
        setLoading(true);

        // Replay short-circuit: serve the saved buffer truncated to the replay
        // index, regardless of the requested type. Only the "init" type is
        // expected during a session (chart.resetData triggers an init), but we
        // handle every type uniformly so a forward/backward request can never
        // escape into the live datafeed mid-replay.
        if (isReplaying() && replay) {
          // Bump the generation so a LIVE request still in flight when the
          // replay started is discarded when it settles: startReplay flips
          // the flag before resetData(), so this replayed init would
          // otherwise leave the counter untouched and the late live init
          // would pass the staleness check and wipe the replayed prefix.
          gen = ++genCounter.current;
          const slice = replay.savedData.current.slice(
            0,
            replay.index.current,
          );
          params.callback(slice, { forward: false, backward: false });
          return;
        }

        if (params.type === "init") {
          oldestTimestamp = null;
          gen = ++genCounter.current;
          const symbol = params.symbol as PartialSymbolInfo;
          const [rawData, venuePrecision] = await Promise.all([
            datafeed.getHistoryKLineData(
              params.symbol,
              { ...params.period, label: "" },
              0,
              Date.now(),
            ),
            resolveVenuePricePrecision(datafeed, symbol),
          ]);
          if (gen !== genCounter.current) {
            // A newer init has already reset the chart. Do not acknowledge the
            // obsolete request at all: even an empty init callback mutates the
            // freshly reset store, and transforming decorators cannot tell that
            // synthetic empty batch apart from a legitimate empty feed response.
            return;
          }
          const data = [...rawData].sort((a, b) => a.timestamp - b.timestamp);
          if (data.length > 0) {
            oldestTimestamp = data[0].timestamp;
          }
          // Deterministic display-precision chain: exact venue tick/precision
          // metadata first, a valid explicit pricePrecision second, and only
          // then the movement heuristic. No candle value is rounded or mutated;
          // the dispatch only updates SymbolInfo display metadata, which
          // klinecharts uses for its axis/crosshair/overlay formatters.
          const precisionIdentity = {
            ticker: params.symbol.ticker,
            ...(typeof symbol.source === "string" ? { source: symbol.source } : {}),
          };
          if (venuePrecision) {
            dispatch({
              type: "ENSURE_PRICE_PRECISION",
              ...precisionIdentity,
              pricePrecision: venuePrecision.precision,
              authority: "venue",
            });
          } else if (validPricePrecision(symbol.pricePrecision) === undefined) {
            // Sub-cent instruments (e.g. PEPE) squash into a flat line under
            // the default pricePrecision=2. The heuristic intentionally runs
            // only when neither venue metadata nor a valid explicit precision
            // exists; the reducer repeats that guard against the current
            // provider symbol so a stale/default renderer object cannot make
            // heuristic output authoritative.
            const detectedPrecision = detectPricePrecision(data as KLineData[]);
            if (detectedPrecision !== null) {
              dispatch({
                type: "ENSURE_PRICE_PRECISION",
                ...precisionIdentity,
                pricePrecision: detectedPrecision,
                authority: "heuristic",
              });
            }
          }
          params.callback(data as KLineData[], {
            forward: data.length > 0,
            backward: false,
          });
        } else if (params.type === "forward") {
          const anchor = params.timestamp ?? oldestTimestamp;
          if (anchor === null) {
            // Klinecharts fired forward before any data loaded — acknowledge without disabling forward
            params.callback([], { forward: true, backward: false });
            return;
          }
          gen = genCounter.current;
          const rawData = await datafeed.getHistoryKLineData(
            params.symbol,
            { ...params.period, label: "" },
            0,
            anchor - 1,
          );
          if (gen !== genCounter.current) {
            // The forward request belongs to a data list that has since been
            // reset. Its callback is obsolete rather than merely empty.
            return;
          }
          const sorted = [...rawData].sort((a, b) => a.timestamp - b.timestamp);
          // Drop anything not strictly older than the anchor to prevent duplicate keys
          const older = sorted.filter((b) => b.timestamp < anchor);
          if (older.length > 0) {
            oldestTimestamp = older[0].timestamp;
          }
          params.callback(older, {
            forward: older.length > 0,
            backward: false,
          });
        } else if (params.type === "backward") {
          // Backward pagination (loading data newer than what we have) is generally
          // not needed in typical terminal usage because we subscribe via ws for real-time.
          params.callback([], { forward: true, backward: false });
        } else {
          params.callback([], { forward: true, backward: false });
        }
      } catch (error) {
        if (gen !== null && gen !== genCounter.current) {
          return;
        }
        console.error("Failed to load chart data:", error);
        params.callback([], { forward: true, backward: false });
      } finally {
        setLoading(false);
      }
    },
    subscribeBar: (params) => {
      // No realtime during a replay session — the chart replays history only.
      if (isReplaying()) return;
      datafeed.subscribe(
        params.symbol,
        { ...params.period, label: "" },
        (klineData) => params.callback(klineData as KLineData),
      );
    },
    unsubscribeBar: (params) => {
      // Always forwarded — even during replay. startReplay flips the replay
      // flag BEFORE chart.resetData(), and resetData() routes the teardown of
      // the live subscription through here; swallowing it kept the live
      // datafeed subscription alive for the whole replay session (live ticks
      // streaming into the replayed prefix) and leaked the old symbol's
      // channel on a mid-replay symbol change. Only getBars/subscribeBar are
      // replay-gated.
      datafeed.unsubscribe(params.symbol, { ...params.period, label: "" });
    },
  };
}
