import type {
  DataSource,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";

/** Logical group a conformance issue belongs to. */
export type DataSourceConformanceCheck =
  | "source"
  | "symbols"
  | "search"
  | "history"
  | "subscription"
  | "depth";

export interface DataSourceConformanceIssue {
  check: DataSourceConformanceCheck;
  /** Stable machine-readable reason, useful for focused assertions in adapter tests. */
  code: string;
  message: string;
}

export interface DataSourceConformanceObservations {
  symbolTicker?: string;
  listedSymbolCount: number;
  searchResultCount: number;
  initialHistoryCount: number;
  forwardHistoryCount: number;
  rangedHistoryCount: number;
  liveUpdatesBeforeUnsubscribe: number;
  depthSupported: boolean;
  depthSnapshotsBeforeUnsubscribe: number;
}

export interface DataSourceConformanceReport {
  sourceId: string;
  ok: boolean;
  issues: DataSourceConformanceIssue[];
  observations: DataSourceConformanceObservations;
}

export interface DataSourceConformanceOptions {
  /** Period used for every candle probe. Defaults to one minute. */
  period?: TerminalPeriod;
  /** Preferred symbol fixture. When omitted, the first valid listed symbol is used. */
  symbolTicker?: string;
  /**
   * Query passed to searchSymbols. Defaults to the selected symbol's exact
   * ticker. A custom probe is still expected to match that fixture symbol.
   */
  searchProbe?: string;
  /** Upper bound for the initial history request. Defaults to Date.now(). */
  nowMs?: number;
  /**
   * Timestamps below this value are treated as a likely seconds/milliseconds
   * unit error. The default is 1973-03-03 in epoch milliseconds, far above
   * present-day epoch seconds and below all normal crypto-market candle times.
   * Set to 0 to disable this heuristic for adapters with older history.
   */
  minTimestampMs?: number;
  /**
   * Whether the initial history probe must produce at least one candle.
   * Enabled by default because a conformance fixture should choose a liquid,
   * listed symbol; disable it for intentionally sparse fixtures.
   */
  expectNonEmptyHistory?: boolean;
  /**
   * Whether at least one live candle must arrive before unsubscription. Off by
   * default because a quiet real market can legitimately produce no tick during
   * a short observation window. Enable it for deterministic offline adapters.
   */
  requireLiveUpdate?: boolean;
  /** How long to wait for live candle updates before unsubscribing. */
  liveObservationMs?: number;
  /** How long to watch for callbacks after candle/depth unsubscription. */
  postUnsubscribeMs?: number;
  /** How long to wait for the first depth snapshot. */
  depthObservationMs?: number;
  /**
   * Whether an implemented depth feed must produce a snapshot during
   * `depthObservationMs`. Enabled by default because order-book subscriptions
   * are expected to seed their initial snapshot; disable for very slow fixtures.
   */
  requireDepthSnapshot?: boolean;
}

const DEFAULT_PERIOD: TerminalPeriod = { span: 1, type: "minute", label: "1m" };
const DEFAULT_MIN_TIMESTAMP_MS = 100_000_000_000;
const DEFAULT_OBSERVATION_MS = 25;
const MAX_EXAMPLES = 5;

const captureFailed = Symbol("captureFailed");
type CaptureFailed = typeof captureFailed;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function examples(indexes: number[]): string {
  const shown = indexes.slice(0, MAX_EXAMPLES).join(", ");
  return indexes.length > MAX_EXAMPLES
    ? `${shown}, and ${indexes.length - MAX_EXAMPLES} more`
    : shown;
}

function pushIssue(
  issues: DataSourceConformanceIssue[],
  check: DataSourceConformanceCheck,
  code: string,
  message: string,
): void {
  issues.push({ check, code, message });
}

function validPrecision(value: unknown, fallback: number): number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
    ? value
    : fallback;
}

function metadataProblems(
  value: unknown,
  context: string,
  check: DataSourceConformanceCheck,
  issues: DataSourceConformanceIssue[],
): PartialSymbolInfo[] {
  if (!Array.isArray(value)) {
    pushIssue(
      issues,
      check,
      "symbols/not-array",
      `${context} did not return an array`,
    );
    return [];
  }

  const invalidShape: number[] = [];
  const invalidPrecision: number[] = [];
  const invalidText: number[] = [];
  const invalidMetadata: number[] = [];
  const duplicateTickers = new Set<string>();
  const seen = new Set<string>();
  const usable: PartialSymbolInfo[] = [];

  value.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") {
      invalidShape.push(index);
      return;
    }

    const symbol = entry as PartialSymbolInfo;
    if (typeof symbol.ticker !== "string" || symbol.ticker.trim().length === 0) {
      invalidShape.push(index);
    } else {
      if (seen.has(symbol.ticker)) duplicateTickers.add(symbol.ticker);
      seen.add(symbol.ticker);
      usable.push(symbol);
    }

    for (const key of ["pricePrecision", "volumePrecision"] as const) {
      const precision = symbol[key];
      if (
        precision !== undefined &&
        (typeof precision !== "number" ||
          !Number.isFinite(precision) ||
          !Number.isInteger(precision) ||
          precision < 0)
      ) {
        invalidPrecision.push(index);
      }
    }

    for (const key of ["name", "shortName", "exchange"] as const) {
      const text = symbol[key];
      if (text !== undefined && typeof text !== "string") {
        invalidText.push(index);
      }
    }

    // Venue instrument metadata is optional, but when present it must carry
    // finite positive numeric constraints — a NaN/negative tick or step would
    // corrupt order-ticket math downstream.
    const metadata = (symbol as { metadata?: unknown }).metadata;
    if (metadata !== undefined) {
      let valid = !!metadata && typeof metadata === "object" && !Array.isArray(metadata);
      if (valid) {
        const record = metadata as Record<string, unknown>;
        for (const key of ["tickSize", "stepSize", "minQuantity"] as const) {
          const num = record[key];
          if (
            num !== undefined &&
            (typeof num !== "number" || !Number.isFinite(num) || num <= 0)
          ) {
            valid = false;
          }
        }
        const minNotional = record.minNotional;
        if (
          minNotional !== undefined &&
          (typeof minNotional !== "number" || !Number.isFinite(minNotional) || minNotional < 0)
        ) {
          valid = false;
        }
        const listedAt = record.listedAt;
        if (
          listedAt !== undefined &&
          (typeof listedAt !== "number" || !Number.isFinite(listedAt) || listedAt <= 0)
        ) {
          valid = false;
        }
        for (const key of ["baseAsset", "quoteAsset", "marketType", "venueSymbol", "status"] as const) {
          const text = record[key];
          if (text !== undefined && typeof text !== "string") valid = false;
        }
      }
      if (!valid) invalidMetadata.push(index);
    }
  });

  if (invalidShape.length > 0) {
    pushIssue(
      issues,
      check,
      "symbols/invalid-shape",
      `${context} contains entries without a non-empty string ticker at indexes ${examples(invalidShape)}`,
    );
  }
  if (invalidPrecision.length > 0) {
    pushIssue(
      issues,
      check,
      "symbols/invalid-precision",
      `${context} contains invalid pricePrecision/volumePrecision values at indexes ${examples(invalidPrecision)}; precision must be a non-negative integer`,
    );
  }
  if (invalidText.length > 0) {
    pushIssue(
      issues,
      check,
      "symbols/invalid-text-field",
      `${context} contains non-string name/shortName/exchange values at indexes ${examples(invalidText)}`,
    );
  }
  if (invalidMetadata.length > 0) {
    pushIssue(
      issues,
      check,
      "symbols/invalid-metadata",
      `${context} contains malformed venue metadata at indexes ${examples(invalidMetadata)}; tickSize/stepSize/minQuantity must be positive finite numbers and minNotional/listedAt non-negative when present`,
    );
  }
  if (duplicateTickers.size > 0) {
    const tickers = [...duplicateTickers].slice(0, MAX_EXAMPLES).join(", ");
    pushIssue(
      issues,
      check,
      "symbols/duplicate-ticker",
      `${context} contains duplicate tickers: ${tickers}`,
    );
  }

  return usable;
}

interface CandleSeriesValidationOptions {
  context: string;
  check: DataSourceConformanceCheck;
  ordering: "strict" | "non-decreasing" | "none";
  minTimestampMs: number;
  from?: number;
  to?: number;
  requireNonEmpty?: boolean;
}

function validateCandleSeries(
  value: unknown,
  options: CandleSeriesValidationOptions,
  issues: DataSourceConformanceIssue[],
): KLineData[] {
  if (!Array.isArray(value)) {
    pushIssue(
      issues,
      options.check,
      "candles/not-array",
      `${options.context} did not return an array`,
    );
    return [];
  }

  const candles = value as KLineData[];
  if (options.requireNonEmpty && candles.length === 0) {
    pushIssue(
      issues,
      options.check,
      "candles/empty",
      `${options.context} returned no candles for the selected conformance symbol`,
    );
  }

  const invalidTimestamp: number[] = [];
  const unitMismatch: number[] = [];
  const orderingViolation: number[] = [];
  const invalidOhlc: number[] = [];
  const lowerWindowViolation: number[] = [];
  const upperWindowViolation: number[] = [];
  let previousTimestamp: number | undefined;

  candles.forEach((candle, index) => {
    if (!candle || typeof candle !== "object") {
      invalidOhlc.push(index);
      return;
    }

    const timestamp = candle.timestamp;
    const timestampIsValid =
      typeof timestamp === "number" &&
      Number.isFinite(timestamp) &&
      Number.isInteger(timestamp);
    if (!timestampIsValid) {
      invalidTimestamp.push(index);
    } else {
      if (timestamp < options.minTimestampMs) unitMismatch.push(index);
      if (
        previousTimestamp !== undefined &&
        ((options.ordering === "strict" && timestamp <= previousTimestamp) ||
          (options.ordering === "non-decreasing" && timestamp < previousTimestamp))
      ) {
        orderingViolation.push(index);
      }
      previousTimestamp = timestamp;

      if (
        options.from !== undefined &&
        options.from > 0 &&
        timestamp < options.from
      ) {
        lowerWindowViolation.push(index);
      }
      if (options.to !== undefined && timestamp >= options.to) {
        upperWindowViolation.push(index);
      }
    }

    const prices = [candle.open, candle.high, candle.low, candle.close];
    const pricesAreFinite = prices.every(
      (price) => typeof price === "number" && Number.isFinite(price),
    );
    const pricesAreConsistent =
      pricesAreFinite &&
      candle.high >= candle.low &&
      candle.high >= candle.open &&
      candle.high >= candle.close &&
      candle.low <= candle.open &&
      candle.low <= candle.close;
    const volumeIsValid =
      candle.volume === undefined ||
      (typeof candle.volume === "number" &&
        Number.isFinite(candle.volume) &&
        candle.volume >= 0);
    const turnoverIsValid =
      candle.turnover === undefined ||
      (typeof candle.turnover === "number" &&
        Number.isFinite(candle.turnover) &&
        candle.turnover >= 0);

    if (!pricesAreConsistent || !volumeIsValid || !turnoverIsValid) {
      invalidOhlc.push(index);
    }
  });

  if (invalidTimestamp.length > 0) {
    pushIssue(
      issues,
      options.check,
      "candles/timestamp-invalid",
      `${options.context} contains non-finite or non-integer timestamps at indexes ${examples(invalidTimestamp)}`,
    );
  }
  if (unitMismatch.length > 0) {
    pushIssue(
      issues,
      options.check,
      "candles/timestamp-units",
      `${options.context} timestamps at indexes ${examples(unitMismatch)} are below ${options.minTimestampMs}; epoch seconds may have been returned where milliseconds are required`,
    );
  }
  if (orderingViolation.length > 0) {
    const expectation =
      options.ordering === "strict" ? "strictly increasing" : "non-decreasing";
    pushIssue(
      issues,
      options.check,
      "candles/order",
      `${options.context} timestamps are not ${expectation}; violations begin at indexes ${examples(orderingViolation)}`,
    );
  }
  if (invalidOhlc.length > 0) {
    pushIssue(
      issues,
      options.check,
      "candles/ohlc-invalid",
      `${options.context} contains inconsistent/non-finite OHLC values or negative volume/turnover at indexes ${examples(invalidOhlc)}`,
    );
  }
  if (lowerWindowViolation.length > 0 || upperWindowViolation.length > 0) {
    const parts: string[] = [];
    if (lowerWindowViolation.length > 0) {
      parts.push(
        `${lowerWindowViolation.length} before the requested lower bound (indexes ${examples(lowerWindowViolation)})`,
      );
    }
    if (upperWindowViolation.length > 0) {
      parts.push(
        `${upperWindowViolation.length} at or after the exclusive upper bound (indexes ${examples(upperWindowViolation)})`,
      );
    }
    pushIssue(
      issues,
      options.check,
      "history/window-violation",
      `${options.context} returned candles outside the requested window: ${parts.join("; ")}`,
    );
  }

  return candles;
}

type DepthProblemMap = Map<string, { count: number; examples: string[] }>;

function addDepthProblem(
  problems: DepthProblemMap,
  code: string,
  example: string,
): void {
  const entry = problems.get(code) ?? { count: 0, examples: [] };
  entry.count += 1;
  if (entry.examples.length < MAX_EXAMPLES) entry.examples.push(example);
  problems.set(code, entry);
}

function validateDepthSide(
  levels: unknown,
  side: "bids" | "asks",
  snapshotIndex: number,
  problems: DepthProblemMap,
): void {
  if (!Array.isArray(levels)) {
    addDepthProblem(
      problems,
      "depth/invalid-shape",
      `snapshot ${snapshotIndex}: ${side} is not an array`,
    );
    return;
  }

  let previousPrice: number | undefined;
  levels.forEach((level, levelIndex) => {
    const label = `snapshot ${snapshotIndex}, ${side}[${levelIndex}]`;
    if (!Array.isArray(level) || level.length < 2) {
      addDepthProblem(problems, "depth/invalid-shape", `${label} is not a [price, size] pair`);
      return;
    }

    const [price, size] = level as [unknown, unknown];
    const priceIsValid =
      typeof price === "number" && Number.isFinite(price) && price > 0;
    const sizeIsValid =
      typeof size === "number" && Number.isFinite(size) && size > 0;

    if (!priceIsValid) {
      addDepthProblem(problems, "depth/invalid-price", `${label} has a non-positive or non-finite price`);
    }
    if (!sizeIsValid) {
      addDepthProblem(problems, "depth/nonpositive-size", `${label} has a non-positive or non-finite size`);
    }

    if (priceIsValid && previousPrice !== undefined) {
      const misordered =
        side === "bids" ? price >= previousPrice : price <= previousPrice;
      if (misordered) {
        addDepthProblem(
          problems,
          "depth/ordering",
          `${label} breaks ${side === "bids" ? "descending" : "ascending"} price order`,
        );
      }
    }
    if (priceIsValid) previousPrice = price;
  });
}

function validateDepthSnapshots(
  snapshots: DepthSnapshot[],
  issues: DataSourceConformanceIssue[],
): void {
  const problems: DepthProblemMap = new Map();

  snapshots.forEach((snapshot, snapshotIndex) => {
    if (!snapshot || typeof snapshot !== "object") {
      addDepthProblem(
        problems,
        "depth/invalid-shape",
        `snapshot ${snapshotIndex} is not an object`,
      );
      return;
    }
    validateDepthSide(snapshot.bids, "bids", snapshotIndex, problems);
    validateDepthSide(snapshot.asks, "asks", snapshotIndex, problems);
  });

  for (const [code, problem] of problems) {
    pushIssue(
      issues,
      "depth",
      code,
      `Depth conformance problem (${problem.count} occurrence${problem.count === 1 ? "" : "s"}): ${problem.examples.join("; ")}`,
    );
  }
}

/** Format a report's issues for use in an assertion error or test diagnostic. */
export function formatDataSourceConformanceIssues(
  report: Pick<DataSourceConformanceReport, "sourceId" | "issues">,
): string {
  const lines = report.issues.map(
    (issue) => `- [${issue.check}] ${issue.code}: ${issue.message}`,
  );
  return `Data source ${report.sourceId} failed conformance:\n${lines.join("\n")}`;
}

/**
 * Runs runtime conformance probes against a DataSource.
 *
 * The harness intentionally uses only the public DataSource surface. It checks
 * symbol metadata and exact-search behavior, initial/forward/bounded history
 * windows, millisecond candle timestamps, strict history ordering, OHLCV
 * consistency, live-update monotonicity, callback silence after unsubscribe,
 * and optional order-book snapshot shape/order/positive sizes.
 *
 * Limitations:
 * - Live subscriptions and depth are sampled for a short wall-clock window.
 *   A quiet market can produce no live candle even when the adapter is correct;
 *   use `requireLiveUpdate` only with deterministic fixtures or active markets.
 * - In-flight socket messages can race with unsubscribe. `postUnsubscribeMs`
 *   can be increased for real network adapters, but no finite window proves
 *   that an asynchronous implementation will never emit later.
 * - Timestamp-unit detection is a magnitude heuristic controlled by
 *   `minTimestampMs`; adapters supporting pre-1973 history should lower it.
 * - Window probes verify bounds and overlap, not completeness. The harness
 *   cannot know whether a venue truly has older candles beyond the fixture.
 * - Because PartialSymbolInfo precision is optional, missing precision is
 *   tolerated and a benign default is supplied when constructing the history
 *   symbol probe.
 */
export async function runDataSourceConformance(
  source: DataSource,
  options: DataSourceConformanceOptions = {},
): Promise<DataSourceConformanceReport> {
  const issues: DataSourceConformanceIssue[] = [];
  const observations: DataSourceConformanceObservations = {
    listedSymbolCount: 0,
    searchResultCount: 0,
    initialHistoryCount: 0,
    forwardHistoryCount: 0,
    rangedHistoryCount: 0,
    liveUpdatesBeforeUnsubscribe: 0,
    depthSupported: false,
    depthSnapshotsBeforeUnsubscribe: 0,
  };

  async function capture<T>(
    check: DataSourceConformanceCheck,
    code: string,
    action: () => Promise<T>,
  ): Promise<T | CaptureFailed> {
    try {
      return await action();
    } catch (error) {
      pushIssue(issues, check, code, errorText(error));
      return captureFailed;
    }
  }

  if (typeof source.id !== "string" || source.id.trim().length === 0) {
    pushIssue(issues, "source", "source/invalid-id", "DataSource.id must be a non-empty string");
  }
  if (typeof source.label !== "string" || source.label.trim().length === 0) {
    pushIssue(issues, "source", "source/invalid-label", "DataSource.label must be a non-empty string");
  }

  const period = options.period ?? DEFAULT_PERIOD;
  const nowMs =
    typeof options.nowMs === "number" &&
    Number.isFinite(options.nowMs) &&
    options.nowMs > 0
      ? Math.floor(options.nowMs)
      : Date.now();
  const minTimestampMs = options.minTimestampMs ?? DEFAULT_MIN_TIMESTAMP_MS;
  const liveObservationMs = options.liveObservationMs ?? DEFAULT_OBSERVATION_MS;
  const postUnsubscribeMs = options.postUnsubscribeMs ?? DEFAULT_OBSERVATION_MS;
  const depthObservationMs = options.depthObservationMs ?? DEFAULT_OBSERVATION_MS;

  const listedRaw = await capture(
    "symbols",
    "symbols/list-failed",
    () => source.listFilteredSymbols(""),
  );
  const listed =
    listedRaw === captureFailed
      ? []
      : metadataProblems(listedRaw, "listFilteredSymbols('')", "symbols", issues);
  observations.listedSymbolCount = Array.isArray(listedRaw) ? listedRaw.length : 0;
  if (listedRaw !== captureFailed && Array.isArray(listedRaw) && listedRaw.length === 0) {
    pushIssue(
      issues,
      "symbols",
      "symbols/empty",
      "listFilteredSymbols('') returned no symbols, so no conformance fixture can be selected",
    );
  }

  let selected: PartialSymbolInfo | undefined;
  if (options.symbolTicker) {
    selected = listed.find((symbol) => symbol.ticker === options.symbolTicker);
    if (!selected) {
      pushIssue(
        issues,
        "symbols",
        "symbols/fixture-missing",
        `requested fixture symbol ${options.symbolTicker} was not present in listFilteredSymbols('')`,
      );
    }
  }
  selected ??= listed[0];
  if (!selected && options.symbolTicker) {
    // Continue exercising independent history/search paths even when the
    // required fixture was omitted from the empty-query listing.
    selected = { ticker: options.symbolTicker };
  }
  if (!selected) {
    return {
      sourceId: source.id,
      ok: false,
      issues,
      observations,
    };
  }

  observations.symbolTicker = selected.ticker;
  const symbol = {
    ...selected,
    ticker: selected.ticker,
    pricePrecision: validPrecision(selected.pricePrecision, 2),
    volumePrecision: validPrecision(selected.volumePrecision, 0),
  } as SymbolInfo;

  const searchProbe = options.searchProbe ?? selected.ticker;
  const searchRaw = await capture(
    "search",
    "search/failed",
    () => source.searchSymbols(searchProbe),
  );
  if (searchRaw !== captureFailed) {
    const searchResults = metadataProblems(
      searchRaw,
      `searchSymbols(${JSON.stringify(searchProbe)})`,
      "search",
      issues,
    );
    observations.searchResultCount = Array.isArray(searchRaw) ? searchRaw.length : 0;
    if (
      Array.isArray(searchRaw) &&
      !searchResults.some((entry) => entry.ticker === selected.ticker)
    ) {
      pushIssue(
        issues,
        "search",
        "search/exact-ticker-missing",
        `searchSymbols(${JSON.stringify(searchProbe)}) did not include exact ticker ${selected.ticker}`,
      );
    }
  }

  const initialRaw = await capture(
    "history",
    "history/request-failed",
    () => source.getHistoryKLineData(symbol, period, 0, nowMs),
  );
  let initialCandles: KLineData[] = [];
  if (initialRaw !== captureFailed) {
    initialCandles = validateCandleSeries(
      initialRaw,
      {
        context: "initial history",
        check: "history",
        ordering: "strict",
        minTimestampMs,
        from: 0,
        to: nowMs,
        requireNonEmpty: options.expectNonEmptyHistory ?? true,
      },
      issues,
    );
    observations.initialHistoryCount = Array.isArray(initialRaw) ? initialRaw.length : 0;
  }

  const initialTimestamps = initialCandles
    .map((candle) => candle?.timestamp)
    .filter(
      (timestamp): timestamp is number =>
        typeof timestamp === "number" &&
        Number.isFinite(timestamp) &&
        Number.isInteger(timestamp),
    )
    .sort((a, b) => a - b);

  if (initialTimestamps.length > 0) {
    const anchor = initialTimestamps[0];
    const forwardRaw = await capture(
      "history",
      "history/forward-request-failed",
      () => source.getHistoryKLineData(symbol, period, 0, anchor - 1),
    );
    if (forwardRaw !== captureFailed) {
      const forwardCandles = validateCandleSeries(
        forwardRaw,
        {
          context: "forward history",
          check: "history",
          ordering: "strict",
          minTimestampMs,
          from: 0,
          to: anchor - 1,
        },
        issues,
      );
      observations.forwardHistoryCount = Array.isArray(forwardRaw) ? forwardRaw.length : 0;
      const overlap = forwardCandles.filter(
        (candle) =>
          typeof candle?.timestamp === "number" &&
          Number.isFinite(candle.timestamp) &&
          candle.timestamp >= anchor,
      ).length;
      if (overlap > 0) {
        pushIssue(
          issues,
          "history",
          "history/forward-overlap",
          `forward history returned ${overlap} candle(s) at or after the already-loaded anchor ${anchor}; pagination would duplicate chart bars`,
        );
      }
    }

    const lowerBound = initialTimestamps[Math.floor(initialTimestamps.length / 2)];
    if (lowerBound < nowMs) {
      const rangedRaw = await capture(
        "history",
        "history/ranged-request-failed",
        () => source.getHistoryKLineData(symbol, period, lowerBound, nowMs),
      );
      if (rangedRaw !== captureFailed) {
        validateCandleSeries(
          rangedRaw,
          {
            context: "bounded history",
            check: "history",
            ordering: "strict",
            minTimestampMs,
            from: lowerBound,
            to: nowMs,
          },
          issues,
        );
        observations.rangedHistoryCount = Array.isArray(rangedRaw) ? rangedRaw.length : 0;
      }
    }
  }

  const liveUpdates: KLineData[] = [];
  let subscribed = false;
  try {
    source.subscribe(symbol, period, (candle) => {
      liveUpdates.push(candle);
    });
    subscribed = true;
  } catch (error) {
    pushIssue(issues, "subscription", "subscription/subscribe-failed", errorText(error));
  }

  if (subscribed) {
    await sleep(liveObservationMs);
    const beforeUnsubscribe = liveUpdates.length;
    observations.liveUpdatesBeforeUnsubscribe = beforeUnsubscribe;

    try {
      source.unsubscribe(symbol, period);
    } catch (error) {
      pushIssue(issues, "subscription", "subscription/unsubscribe-failed", errorText(error));
    }

    await sleep(postUnsubscribeMs);
    const afterUnsubscribe = liveUpdates.length - beforeUnsubscribe;
    if (afterUnsubscribe > 0) {
      pushIssue(
        issues,
        "subscription",
        "subscription/callback-after-unsubscribe",
        `unsubscribe did not stop live candle callbacks; ${afterUnsubscribe} update(s) arrived afterwards`,
      );
    }
    if ((options.requireLiveUpdate ?? false) && beforeUnsubscribe === 0) {
      pushIssue(
        issues,
        "subscription",
        "subscription/no-live-update",
        "no live candle arrived during the observation window",
      );
    }
    validateCandleSeries(
      liveUpdates,
      {
        context: "live candle updates",
        check: "subscription",
        ordering: "non-decreasing",
        minTimestampMs,
      },
      issues,
    );
  }

  observations.depthSupported = typeof source.subscribeDepth === "function";
  if (typeof source.subscribeDepth === "function") {
    const depthSnapshots: DepthSnapshot[] = [];
    let unsubscribeDepth: unknown;
    let depthSubscribed = false;
    try {
      unsubscribeDepth = source.subscribeDepth(symbol, (snapshot) => {
        depthSnapshots.push(snapshot);
      });
      depthSubscribed = true;
    } catch (error) {
      pushIssue(issues, "depth", "depth/subscribe-failed", errorText(error));
    }

    if (depthSubscribed) {
      if (typeof unsubscribeDepth !== "function") {
        pushIssue(
          issues,
          "depth",
          "depth/invalid-unsubscribe",
          "subscribeDepth did not return an unsubscribe function",
        );
      }

      await sleep(depthObservationMs);
      const beforeUnsubscribe = depthSnapshots.length;
      observations.depthSnapshotsBeforeUnsubscribe = beforeUnsubscribe;
      if ((options.requireDepthSnapshot ?? true) && beforeUnsubscribe === 0) {
        pushIssue(
          issues,
          "depth",
          "depth/no-snapshot",
          "subscribeDepth produced no snapshot during the observation window",
        );
      }

      if (typeof unsubscribeDepth === "function") {
        try {
          unsubscribeDepth();
        } catch (error) {
          pushIssue(issues, "depth", "depth/unsubscribe-failed", errorText(error));
        }
        await sleep(postUnsubscribeMs);
        const afterUnsubscribe = depthSnapshots.length - beforeUnsubscribe;
        if (afterUnsubscribe > 0) {
          pushIssue(
            issues,
            "depth",
            "depth/callback-after-unsubscribe",
            `depth unsubscribe did not stop callbacks; ${afterUnsubscribe} snapshot(s) arrived afterwards`,
          );
        }
      }

      validateDepthSnapshots(depthSnapshots, issues);
    }
  }

  return {
    sourceId: source.id,
    ok: issues.length === 0,
    issues,
    observations,
  };
}

/** Convenience wrapper for adapter test suites that want failure as an exception. */
export async function assertDataSourceConformance(
  source: DataSource,
  options: DataSourceConformanceOptions = {},
): Promise<DataSourceConformanceReport> {
  const report = await runDataSourceConformance(source, options);
  if (!report.ok) {
    throw new Error(formatDataSourceConformanceIssues(report));
  }
  return report;
}
