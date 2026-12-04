import {
  fetchYahooProxiedJson,
  YAHOO_MACRO_TICKERS,
  yahooUrl,
} from "@/features/chart/datafeed/yahoo";
import type { ScreenerSnapshot, ScreenerSourceId, ScreenerTicker } from "./types";

const FETCH_TIMEOUT_MS = 9_000;

export const LIVE_SOURCE_META: ReadonlyArray<{
  id: Exclude<ScreenerSourceId, "synthetic">;
  label: string;
}> = [
  { id: "binance", label: "Binance" },
  { id: "bybit", label: "Bybit" },
  { id: "okx", label: "OKX" },
  { id: "bitget", label: "Bitget" },
  { id: "yahoo", label: "Yahoo Finance" },
];

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(n) ? n : Number.NaN;
}

function validRow(row: ScreenerTicker): boolean {
  const validCore =
    row.ticker.length > 0 &&
    Number.isFinite(row.price) &&
    row.price > 0 &&
    Number.isFinite(row.changePercent);
  if (!validCore) return false;

  // Crypto venue rows are expected to provide complete 24h volume/range data.
  // Yahoo indexes, futures and currencies often legitimately omit one or more
  // of those fields; retain them and render missing metrics as em dashes.
  if (row.source !== "yahoo") {
    return (
      Number.isFinite(row.volume) &&
      row.volume >= 0 &&
      Number.isFinite(row.high) &&
      row.high > 0 &&
      Number.isFinite(row.low) &&
      row.low > 0
    );
  }
  return (
    (Number.isNaN(row.volume) || (Number.isFinite(row.volume) && row.volume >= 0)) &&
    (Number.isNaN(row.high) || (Number.isFinite(row.high) && row.high > 0)) &&
    (Number.isNaN(row.low) || (Number.isFinite(row.low) && row.low > 0))
  );
}

function makeRow(input: Omit<ScreenerTicker, "id">): ScreenerTicker {
  return { ...input, id: `${input.source}:${input.ticker}` };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}


interface BinanceTickerRaw {
  symbol?: string;
  lastPrice?: string;
  priceChangePercent?: string;
  volume?: string;
  quoteVolume?: string;
  highPrice?: string;
  lowPrice?: string;
}

async function fetchBinance(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  // Binance documents data-api.binance.vision as its market-data-only host;
  // unlike api.binance.com it is browser-CORS-enabled and does not expose
  // account/trading routes: https://developers.binance.com/en/docs/products/spot/faqs/market_data_only
  const data = await fetchJson<BinanceTickerRaw[]>(
    "https://data-api.binance.vision/api/v3/ticker/24hr",
    signal,
  );
  const now = Date.now();
  return data
    .map((raw) =>
      makeRow({
        ticker: String(raw.symbol ?? "").toUpperCase(),
        name: String(raw.symbol ?? "").toUpperCase(),
        source: "binance",
        exchange: "Binance",
        price: num(raw.lastPrice),
        changePercent: num(raw.priceChangePercent),
        volume: num(raw.volume),
        quoteVolume: num(raw.quoteVolume),
        high: num(raw.highPrice),
        low: num(raw.lowPrice),
        updatedAt: now,
      }),
    )
    .filter(validRow);
}

interface BybitTickerRaw {
  symbol?: string;
  lastPrice?: string;
  price24hPcnt?: string;
  volume24h?: string;
  turnover24h?: string;
  highPrice24h?: string;
  lowPrice24h?: string;
}

async function fetchBybit(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  const data = await fetchJson<{
    retCode?: number;
    result?: { list?: BybitTickerRaw[] };
  }>("https://api.bybit.com/v5/market/tickers?category=spot", signal);
  if (data.retCode !== undefined && data.retCode !== 0) {
    throw new Error(`Bybit error ${data.retCode}`);
  }
  const now = Date.now();
  return (data.result?.list ?? [])
    .map((raw) =>
      makeRow({
        ticker: String(raw.symbol ?? "").toUpperCase(),
        name: String(raw.symbol ?? "").toUpperCase(),
        source: "bybit",
        exchange: "Bybit",
        price: num(raw.lastPrice),
        changePercent: num(raw.price24hPcnt) * 100,
        volume: num(raw.volume24h),
        quoteVolume: num(raw.turnover24h),
        high: num(raw.highPrice24h),
        low: num(raw.lowPrice24h),
        updatedAt: now,
      }),
    )
    .filter(validRow);
}

interface OkxTickerRaw {
  instId?: string;
  last?: string;
  open24h?: string;
  high24h?: string;
  low24h?: string;
  volCcy24h?: string;
  vol24h?: string;
}

async function fetchOkx(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  const data = await fetchJson<{ code?: string; data?: OkxTickerRaw[] }>(
    "https://www.okx.com/api/v5/market/tickers?instType=SPOT",
    signal,
  );
  if (data.code !== undefined && data.code !== "0") {
    throw new Error(`OKX error ${data.code}`);
  }
  const now = Date.now();
  return (data.data ?? [])
    .map((raw) => {
      const price = num(raw.last);
      const open = num(raw.open24h);
      return makeRow({
        ticker: String(raw.instId ?? "").toUpperCase(),
        name: String(raw.instId ?? "").toUpperCase(),
        source: "okx",
        exchange: "OKX",
        price,
        changePercent: open > 0 ? (price / open - 1) * 100 : 0,
        volume: num(raw.vol24h),
        quoteVolume: num(raw.volCcy24h),
        high: num(raw.high24h),
        low: num(raw.low24h),
        updatedAt: now,
      });
    })
    .filter(validRow);
}

interface BitgetTickerRaw {
  symbol?: string;
  lastPr?: string;
  change24h?: string;
  baseVolume?: string;
  quoteVolume?: string;
  usdtVolume?: string;
  high24h?: string;
  low24h?: string;
}

async function fetchBitget(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  const data = await fetchJson<{ code?: string; data?: BitgetTickerRaw[] }>(
    "https://api.bitget.com/api/v2/spot/market/tickers",
    signal,
  );
  if (data.code !== undefined && data.code !== "00000") {
    throw new Error(`Bitget error ${data.code}`);
  }
  const now = Date.now();
  return (data.data ?? [])
    .map((raw) =>
      makeRow({
        ticker: String(raw.symbol ?? "").toUpperCase(),
        name: String(raw.symbol ?? "").toUpperCase(),
        source: "bitget",
        exchange: "Bitget",
        price: num(raw.lastPr),
        changePercent: num(raw.change24h) * 100,
        volume: num(raw.baseVolume),
        quoteVolume: num(raw.quoteVolume ?? raw.usdtVolume),
        high: num(raw.high24h),
        low: num(raw.low24h),
        updatedAt: now,
      }),
    )
    .filter(validRow);
}


function text(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function yahooTimestampMs(value: unknown, fallback: number): number {
  const seconds = num(value);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : fallback;
}

function mapYahooQuote(raw: Record<string, unknown>, now: number): ScreenerTicker | null {
  const ticker = text(raw.symbol).toUpperCase();
  if (!ticker || ticker.length > 40) return null;
  return makeRow({
    ticker,
    name: text(raw.shortName) || text(raw.longName) || text(raw.displayName) || ticker,
    source: "yahoo",
    exchange: text(raw.fullExchangeName) || text(raw.exchange) || "Yahoo Finance",
    price: num(raw.regularMarketPrice ?? raw.fulldayPrice),
    changePercent: num(raw.regularMarketChangePercent ?? raw.fulldayChangePercent),
    volume: num(raw.regularMarketVolume),
    high: num(raw.regularMarketDayHigh),
    low: num(raw.regularMarketDayLow),
    updatedAt: yahooTimestampMs(raw.regularMarketTime, now),
  });
}

/** Parse Yahoo predefined-screener quote payloads without trusting malformed rows. */
export function mapYahooPredefinedScreenerRows(data: unknown, now = Date.now()): ScreenerTicker[] {
  if (!data || typeof data !== "object") return [];
  const results = (data as { finance?: { result?: unknown } }).finance?.result;
  if (!Array.isArray(results)) return [];
  const rows: ScreenerTicker[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    if (!result || typeof result !== "object") continue;
    const quotes = (result as { quotes?: unknown }).quotes;
    if (!Array.isArray(quotes)) continue;
    for (const quote of quotes) {
      if (!quote || typeof quote !== "object") continue;
      const row = mapYahooQuote(quote as Record<string, unknown>, now);
      if (!row || seen.has(row.ticker) || !validRow(row)) continue;
      seen.add(row.ticker);
      rows.push(row);
    }
  }
  return rows;
}

/** Parse the multi-symbol Yahoo spark metadata used for macro indexes, futures, forex and liquid ETFs/stocks. */
export function mapYahooSparkRows(data: unknown, now = Date.now()): ScreenerTicker[] {
  if (!data || typeof data !== "object") return [];
  const results = (data as { spark?: { result?: unknown } }).spark?.result;
  if (!Array.isArray(results)) return [];
  const rows: ScreenerTicker[] = [];
  for (const result of results) {
    if (!result || typeof result !== "object") continue;
    const response = (result as { response?: unknown }).response;
    const meta = Array.isArray(response) ? response[0] : null;
    if (!meta || typeof meta !== "object") continue;
    const quote = (meta as { meta?: unknown }).meta;
    if (!quote || typeof quote !== "object") continue;
    const row = mapYahooQuote(quote as Record<string, unknown>, now);
    if (row && validRow(row)) rows.push(row);
  }
  return rows;
}

const YAHOO_SCREENER_CACHE_MS = 55_000;
const YAHOO_SCREEN_COUNTS: ReadonlyArray<readonly [id: string, count: number]> = [
  ["most_actives", 250],
  ["day_gainers", 100],
  ["day_losers", 100],
  ["small_cap_gainers", 100],
  ["growth_technology_stocks", 50],
  // Additional predefined equity/fund universes used by Wickline's MIT-licensed
  // screener implementation. They materially widen coverage beyond movers:
  // value, large-cap growth, aggressive small caps, short-interest candidates,
  // mutual funds and portfolio-anchor funds.
  ["undervalued_growth_stocks", 50],
  ["undervalued_large_caps", 50],
  ["aggressive_small_caps", 50],
  ["most_shorted_stocks", 50],
  ["portfolio_anchors", 50],
  ["solid_large_growth_funds", 50],
  ["top_etfs_us", 50],
  ["top_performing_etfs", 50],
  ["bond_etfs", 50],
];
let yahooScreenerCache: {
  expiresAt: number;
  promise: Promise<ScreenerTicker[]>;
} | null = null;

async function fetchYahooUncached(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  const now = Date.now();
  const screenerRequests = YAHOO_SCREEN_COUNTS.map(([id, count]) => {
    const url = yahooUrl("/v1/finance/screener/predefined/saved", {
      scrIds: id,
      count: String(count),
    });
    // Saved screens are large proxy payloads. Fail over a little faster than
    // chart history so a cold first proxy does not leave the screener empty
    // for half a minute; the next proxy remains authoritative rather than synthetic.
    return fetchYahooProxiedJson<unknown>(url, signal, 6_500);
  });
  // Keep batched spark URLs comfortably below proxy/Yahoo length limits.
  const sparkChunks: string[][] = [];
  for (let index = 0; index < YAHOO_MACRO_TICKERS.length; index += 20) {
    sparkChunks.push(YAHOO_MACRO_TICKERS.slice(index, index + 20));
  }
  const sparkRequests = sparkChunks.map((symbols) => {
    const sparkUrl = yahooUrl("/v7/finance/spark", {
      symbols: symbols.join(","),
      range: "1d",
      interval: "1d",
    });
    return fetchYahooProxiedJson<unknown>(sparkUrl, signal, 6_500);
  });
  const [screenerResults, sparkResults] = await Promise.all([
    Promise.allSettled(screenerRequests),
    Promise.allSettled(sparkRequests),
  ]);
  const results = [...screenerResults, ...sparkResults];

  const rows: ScreenerTicker[] = [];
  const seen = new Set<string>();
  for (const result of screenerResults) {
    if (result.status !== "fulfilled") continue;
    for (const row of mapYahooPredefinedScreenerRows(result.value, now)) {
      if (seen.has(row.ticker)) continue;
      seen.add(row.ticker);
      rows.push(row);
    }
  }

  // The saved-equity screens are dynamic but do not include indexes, futures
  // or forex. Spark metadata fills that macro universe with batched calls.
  for (const sparkResult of sparkResults) {
    if (sparkResult.status !== "fulfilled") continue;
    for (const row of mapYahooSparkRows(sparkResult.value, now)) {
      if (seen.has(row.ticker)) continue;
      seen.add(row.ticker);
      rows.push(row);
    }
  }

  if (rows.length === 0) {
    const firstError = results.find((result) => result.status === "rejected");
    throw firstError?.status === "rejected" && firstError.reason instanceof Error
      ? firstError.reason
      : new Error("Yahoo screener returned no valid rows");
  }
  return rows;
}

async function fetchYahooScreener(signal?: AbortSignal): Promise<ScreenerTicker[]> {
  const now = Date.now();
  if (yahooScreenerCache && yahooScreenerCache.expiresAt > now) {
    return yahooScreenerCache.promise;
  }
  const promise = fetchYahooUncached(signal);
  yahooScreenerCache = {
    expiresAt: now + YAHOO_SCREENER_CACHE_MS,
    promise,
  };
  try {
    return await promise;
  } catch (error) {
    if (yahooScreenerCache?.promise === promise) yahooScreenerCache = null;
    throw error;
  }
}

function seededNoise(seed: number, step: number): number {
  const x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function createSyntheticScreenerRows(now = Date.now()): ScreenerTicker[] {
  const step = Math.floor(now / 15_000);
  const seeds = [
    { ticker: "SIM:TREND", name: "Simulated Uptrend", base: 100, drift: 4.5, seed: 11 },
    { ticker: "SIM:RANGE", name: "Simulated Range", base: 250, drift: 0.4, seed: 29 },
    { ticker: "SIM:VOLATILE", name: "Simulated Volatile", base: 500, drift: -2.5, seed: 47 },
  ];

  return seeds.map((seed) => {
    const cycle = Math.sin(step / 18 + seed.seed) * 3;
    const noise = (seededNoise(seed.seed, step) - 0.5) * 2;
    const changePercent = seed.drift + cycle + noise * 2.2;
    const price = seed.base * (1 + changePercent / 100);
    const spread = Math.max(0.35, Math.abs(changePercent) * 0.32);
    const volume = 80_000 + seededNoise(seed.seed + 3, step) * 950_000;
    return makeRow({
      ticker: seed.ticker,
      name: seed.name,
      source: "synthetic",
      exchange: "Simulated",
      price,
      changePercent,
      volume,
      quoteVolume: volume * price,
      high: price * (1 + spread / 100),
      low: price * (1 - spread / 100),
      updatedAt: now,
    });
  });
}

const FETCHERS: Record<
  Exclude<ScreenerSourceId, "synthetic">,
  (signal?: AbortSignal) => Promise<ScreenerTicker[]>
> = {
  binance: fetchBinance,
  bybit: fetchBybit,
  okx: fetchOkx,
  bitget: fetchBitget,
  yahoo: fetchYahooScreener,
};

export async function fetchScreenerSnapshot(
  signal?: AbortSignal,
): Promise<ScreenerSnapshot> {
  const entries = await Promise.allSettled(
    LIVE_SOURCE_META.map((source) => FETCHERS[source.id](signal)),
  );
  const errors: Partial<Record<ScreenerSourceId, string>> = {};
  const rows: ScreenerTicker[] = [];

  entries.forEach((entry, index) => {
    const source = LIVE_SOURCE_META[index];
    if (entry.status === "fulfilled") {
      rows.push(...entry.value);
    } else {
      errors[source.id] =
        entry.reason instanceof Error ? entry.reason.message : "Request failed";
    }
  });

  const isFallback = rows.length === 0;
  return {
    rows: isFallback ? createSyntheticScreenerRows() : rows,
    errors,
    isFallback,
    fetchedAt: Date.now(),
  };
}
