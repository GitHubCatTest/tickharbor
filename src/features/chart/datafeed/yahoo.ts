import type {
  DataSource,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";
import { fetchJson, isAbortError } from "./http";
import { InFlightCache } from "./cache";
import { SEARCH_MATCH_LIMIT } from "./search-utils";
import {
  aggregateCandlesByBucket,
  alignedLookbackStartMs,
  bucketKey,
  bucketStartMs,
  expandFromForBucket,
  expandToForBucket,
  filterCandleWindow,
  sortAndDedupeCandles,
} from "./candles";
import {
  fixedBucket,
  multiWeekBucket,
  pickFixedBase,
  planCalendarTarget,
  resolvePeriodTarget,
  type NativePeriodPlan,
} from "./period-plan";
import { notifyListeners, removeLatestListener } from "./ws";
import { sharedYahooLiveHub, type YahooLiveTick } from "./yahoo-live";
import { browseStaticUsSymbols, searchStaticUsSymbols } from "./us-static-symbols";

const YAHOO = "https://query1.finance.yahoo.com";
const DAY_MS = 86_400_000;
const SEARCH_MATCHES = 80;

function proxiedUrls(url: URL): string[] {
  const target = String(url);
  const encoded = encodeURIComponent(target);
  return [
    `https://proxy.cors.dev/${target}`,
    `https://api.allorigins.win/raw?url=${encoded}`,
    `https://api.codetabs.com/v1/proxy?quest=${encoded}`,
  ];
}

export function yahooUrl(path: string, params: Record<string, string>): URL {
  const url = new URL(`${YAHOO}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

function seed(ticker: string, name: string, extra: Record<string, unknown> = {}): PartialSymbolInfo {
  return {
    ticker,
    name,
    pricePrecision: ticker.endsWith("=X") ? 5 : 2,
    volumePrecision: 0,
    exchange: "Yahoo Finance",
    assetType: extra.quoteType ?? "unknown",
    ...extra,
  };
}

const POPULAR: PartialSymbolInfo[] = [
  seed("^GSPC", "S&P 500 Index", { quoteType: "INDEX" }),
  seed("^IXIC", "NASDAQ Composite", { quoteType: "INDEX" }),
  seed("^DJI", "Dow Jones Industrial Average", { quoteType: "INDEX" }),
  seed("^RUT", "Russell 2000", { quoteType: "INDEX" }),
  seed("^VIX", "CBOE Volatility Index", { quoteType: "INDEX" }),
  seed("SPY", "SPDR S&P 500 ETF", { quoteType: "ETF" }),
  seed("QQQ", "Invesco QQQ Trust", { quoteType: "ETF" }),
  seed("DIA", "SPDR Dow Jones Industrial Average ETF", { quoteType: "ETF" }),
  seed("IWM", "iShares Russell 2000 ETF", { quoteType: "ETF" }),
  seed("GC=F", "Gold Futures", { quoteType: "FUTURE" }),
  seed("SI=F", "Silver Futures", { quoteType: "FUTURE" }),
  seed("CL=F", "WTI Crude Oil Futures", { quoteType: "FUTURE" }),
  seed("BZ=F", "Brent Crude Oil Futures", { quoteType: "FUTURE" }),
  seed("NG=F", "Natural Gas Futures", { quoteType: "FUTURE" }),
  seed("HG=F", "Copper Futures", { quoteType: "FUTURE" }),
  seed("PL=F", "Platinum Futures", { quoteType: "FUTURE" }),
  seed("PA=F", "Palladium Futures", { quoteType: "FUTURE" }),
  seed("ZC=F", "Corn Futures", { quoteType: "FUTURE" }),
  seed("ZW=F", "Wheat Futures", { quoteType: "FUTURE" }),
  seed("HO=F", "Heating Oil Futures", { quoteType: "FUTURE" }),
  seed("RB=F", "RBOB Gasoline Futures", { quoteType: "FUTURE" }),
  seed("ZN=F", "10-Year T-Note Futures", { quoteType: "FUTURE" }),
  seed("ZB=F", "30-Year T-Bond Futures", { quoteType: "FUTURE" }),
  seed("KC=F", "Coffee Futures", { quoteType: "FUTURE" }),
  seed("SB=F", "Sugar Futures", { quoteType: "FUTURE" }),
  seed("CT=F", "Cotton Futures", { quoteType: "FUTURE" }),
  seed("CC=F", "Cocoa Futures", { quoteType: "FUTURE" }),
  seed("LE=F", "Live Cattle Futures", { quoteType: "FUTURE" }),
  seed("HE=F", "Lean Hog Futures", { quoteType: "FUTURE" }),
  seed("^FTSE", "FTSE 100", { quoteType: "INDEX" }),
  seed("^GDAXI", "DAX Performance Index", { quoteType: "INDEX" }),
  seed("^FCHI", "CAC 40", { quoteType: "INDEX" }),
  seed("^STOXX50E", "EURO STOXX 50", { quoteType: "INDEX" }),
  seed("^N225", "Nikkei 225", { quoteType: "INDEX" }),
  seed("^HSI", "Hang Seng Index", { quoteType: "INDEX" }),
  seed("000001.SS", "SSE Composite Index", { quoteType: "INDEX" }),
  seed("^AXJO", "S&P/ASX 200", { quoteType: "INDEX" }),
  seed("^BSESN", "BSE Sensex", { quoteType: "INDEX" }),
  seed("^KS11", "KOSPI Composite Index", { quoteType: "INDEX" }),
  seed("^TNX", "CBOE 10-Year Treasury Yield", { quoteType: "INDEX" }),
  seed("EURUSD=X", "EUR/USD", { quoteType: "CURRENCY" }),
  seed("GBPUSD=X", "GBP/USD", { quoteType: "CURRENCY" }),
  seed("USDJPY=X", "USD/JPY", { quoteType: "CURRENCY" }),
  seed("USDCHF=X", "USD/CHF", { quoteType: "CURRENCY" }),
  seed("AUDUSD=X", "AUD/USD", { quoteType: "CURRENCY" }),
  seed("USDCAD=X", "USD/CAD", { quoteType: "CURRENCY" }),
  seed("EURJPY=X", "EUR/JPY", { quoteType: "CURRENCY" }),
  seed("EURGBP=X", "EUR/GBP", { quoteType: "CURRENCY" }),
  seed("GBPJPY=X", "GBP/JPY", { quoteType: "CURRENCY" }),
  seed("AAPL", "Apple Inc.", { quoteType: "EQUITY" }),
  seed("MSFT", "Microsoft Corporation", { quoteType: "EQUITY" }),
  seed("NVDA", "NVIDIA Corporation", { quoteType: "EQUITY" }),
  seed("AMZN", "Amazon.com Inc.", { quoteType: "EQUITY" }),
  seed("GOOGL", "Alphabet Inc. Class A", { quoteType: "EQUITY" }),
  seed("META", "Meta Platforms Inc.", { quoteType: "EQUITY" }),
  seed("TSLA", "Tesla Inc.", { quoteType: "EQUITY" }),
  seed("AVGO", "Broadcom Inc.", { quoteType: "EQUITY" }),
  seed("JPM", "JPMorgan Chase & Co.", { quoteType: "EQUITY" }),
  seed("XOM", "Exxon Mobil Corporation", { quoteType: "EQUITY" }),
];

/** Curated zero-config macro symbols kept fresh in the traditional-market screener. */
export const YAHOO_MACRO_TICKERS: readonly string[] = POPULAR.filter((item) =>
  item.assetType !== "EQUITY" && item.assetType !== "ETF",
).map((item) => item.ticker);

/** Exact UTC target grid used to fold live Yahoo ticks into the active chart candle. */
export function yahooTargetBucket(period: TerminalPeriod) {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") return fixedBucket(target.minutes);
  if (target.kind === "week") return { kind: "calendar", unit: "week", step: target.step } as const;
  if (target.kind === "month") return { kind: "calendar", unit: "month", step: target.step } as const;
  return { kind: "calendar", unit: "year", step: target.step } as const;
}

/** Apply one live tick without inventing volume or overwriting the official candle's prior volume. */
export function applyYahooTickToCandle(
  latest: KLineData | undefined,
  tick: YahooLiveTick,
  bucket: ReturnType<typeof yahooTargetBucket>,
): KLineData {
  const timestamp = bucketStartMs(bucket, tick.timeMs);
  if (latest && timestamp === latest.timestamp) {
    return {
      ...latest,
      high: Math.max(latest.high, tick.price),
      low: Math.min(latest.low, tick.price),
      close: tick.price,
    };
  }
  if (latest && timestamp < latest.timestamp) return latest;
  return {
    timestamp,
    open: tick.price,
    high: tick.price,
    low: tick.price,
    close: tick.price,
  };
}

function acceptsYahooTick(period: TerminalPeriod, marketHours: number): boolean {
  const target = resolvePeriodTarget(period);
  const intraday = target.kind === "fixed" && target.minutes < 1440;
  // 0 pre-market, 1 regular, 2 after-hours. Other values are overnight/unknown;
  // unlike pre/post trades they have no matching free candle history, so they
  // must not fabricate a chart candle disconnected from that history.
  return intraday ? marketHours <= 2 : marketHours === 1;
}

const NATIVE_MINUTES = [1, 2, 5, 15, 30, 60, 90, 1440];

function formatNativeMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${minutes}m`;
  return `${minutes / 1440}d`;
}

export function yahooPeriodPlan(period: TerminalPeriod): NativePeriodPlan<string> {
  const target = resolvePeriodTarget(period);
  if (target.kind === "fixed") {
    const choice = pickFixedBase(target.minutes, NATIVE_MINUTES);
    const base = formatNativeMinutes(choice.baseMinutes);
    return {
      rest: base,
      ws: base,
      baseMs: choice.baseMinutes * 60_000,
      bucket: choice.factor > 1 ? fixedBucket(target.minutes) : undefined,
    };
  }
  if (target.kind === "week") {
    return {
      rest: "1wk",
      ws: "1wk",
      baseMs: 7 * DAY_MS,
      bucket: multiWeekBucket(target.step),
    };
  }
  const calendar = planCalendarTarget(target, { month: true });
  return { rest: "1mo", ws: "1mo", baseMs: calendar.baseMs, bucket: calendar.bucket };
}

export function mapYahooSearchQuotes(data: unknown): PartialSymbolInfo[] {
  if (!data || typeof data !== "object") return [];
  const quotes = (data as { quotes?: unknown }).quotes;
  if (!Array.isArray(quotes)) return [];
  const accepted = new Set(["EQUITY", "ETF", "INDEX", "FUTURE", "CURRENCY", "CRYPTOCURRENCY", "MUTUALFUND"]);
  const out: PartialSymbolInfo[] = [];
  const seen = new Set<string>();
  for (const row of quotes) {
    if (!row || typeof row !== "object") continue;
    const raw = row as Record<string, unknown>;
    const ticker = typeof raw.symbol === "string" ? raw.symbol.trim() : "";
    const quoteType = typeof raw.quoteType === "string" ? raw.quoteType : "";
    if (!ticker || ticker.length > 40 || !accepted.has(quoteType) || seen.has(ticker)) continue;
    seen.add(ticker);
    const name =
      (typeof raw.shortname === "string" && raw.shortname.trim()) ||
      (typeof raw.longname === "string" && raw.longname.trim()) ||
      ticker;
    out.push({
      ticker,
      name,
      pricePrecision: ticker.endsWith("=X") ? 5 : 2,
      volumePrecision: 0,
      exchange: typeof raw.exchDisp === "string" ? raw.exchDisp : "Yahoo Finance",
      assetType: quoteType,
    });
    if (out.length >= SEARCH_MATCHES) break;
  }
  return out;
}

export function mapYahooChartCandles(data: unknown): KLineData[] {
  if (!data || typeof data !== "object") return [];
  const result = (data as { chart?: { result?: unknown[] } }).chart?.result?.[0];
  if (!result || typeof result !== "object") return [];
  const timestamps = (result as { timestamp?: unknown }).timestamp;
  const quote = (result as { indicators?: { quote?: unknown[] } }).indicators?.quote?.[0];
  if (!Array.isArray(timestamps) || !quote || typeof quote !== "object") return [];
  const q = quote as Record<string, unknown>;
  const keys = ["open", "high", "low", "close", "volume"] as const;
  const series = Object.fromEntries(keys.map((key) => [key, Array.isArray(q[key]) ? q[key] as unknown[] : []]));
  const out: KLineData[] = [];
  for (let index = 0; index < timestamps.length; index += 1) {
    const timestamp = timestamps[index];
    const open = series.open[index];
    const high = series.high[index];
    const low = series.low[index];
    const close = series.close[index];
    if (
      typeof timestamp !== "number" || !Number.isFinite(timestamp) ||
      typeof open !== "number" || !Number.isFinite(open) ||
      typeof high !== "number" || !Number.isFinite(high) ||
      typeof low !== "number" || !Number.isFinite(low) ||
      typeof close !== "number" || !Number.isFinite(close)
    ) continue;
    const volume = series.volume[index];
    out.push({
      timestamp: Math.round(timestamp * 1000),
      open,
      high,
      low,
      close,
      ...(typeof volume === "number" && Number.isFinite(volume) ? { volume, turnover: volume * close } : {}),
    });
  }
  return sortAndDedupeCandles(out);
}


const INTRADAY_RETENTION_MS: Record<string, number> = {
  "1m": 30 * DAY_MS,
  "2m": 60 * DAY_MS,
  "5m": 60 * DAY_MS,
  "15m": 60 * DAY_MS,
  "30m": 60 * DAY_MS,
  "60m": 730 * DAY_MS,
  "90m": 730 * DAY_MS,
};

export function clampYahooHistoryStart(
  interval: string,
  from: number,
  to: number,
  now: number,
): number | null {
  const retention = INTRADAY_RETENTION_MS[interval];
  if (!retention) return from;
  const cutoff = now - retention;
  if (to <= cutoff) return null;
  return Math.max(from, cutoff);
}


/** Fetch a Yahoo endpoint through the same ordered free CORS pass-throughs used by chart history. */
export async function fetchYahooProxiedJson<T>(
  url: URL,
  signal?: AbortSignal,
  timeoutMs = 12_000,
): Promise<T> {
  let lastError: unknown;
  for (const proxyUrl of proxiedUrls(url)) {
    try {
      return await fetchJson<T>(proxyUrl, { signal }, timeoutMs);
    } catch (error) {
      if (isAbortError(error)) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Yahoo market data is unavailable");
}

export class YahooFinanceDataSource implements DataSource {
  readonly id = "yahoo";
  readonly label = "Yahoo Finance (delayed)";
  private readonly historyCache = new InFlightCache();
  private readonly streams = new Map<string, {
    timer: ReturnType<typeof setInterval>;
    callbacks: Set<(data: KLineData) => void>;
    refCount: number;
    latest?: KLineData;
    liveUnsubscribe?: () => void;
  }>();

  private async fetchYahoo<T>(url: URL, signal?: AbortSignal): Promise<T> {
    // Yahoo does not emit browser CORS headers, so requests use free no-key
    // pass-through proxies and fail explicitly when all of them are unavailable.
    return fetchYahooProxiedJson<T>(url, signal);
  }

  async listFilteredSymbols(search: string, signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    const query = search.trim();
    if (!query) {
      const browse = await browseStaticUsSymbols(180);
      const seen = new Set(POPULAR.map((item) => item.ticker));
      return [...POPULAR, ...browse.filter((item) => !seen.has(item.ticker))];
    }
    const url = yahooUrl("/v1/finance/search", {
      q: query,
      quotesCount: String(SEARCH_MATCHES),
      newsCount: "0",
      listsCount: "0",
      enableFuzzyQuery: "true",
    });
    const fallback = () => POPULAR.filter((item) =>
      item.ticker.toUpperCase().includes(query.toUpperCase()) ||
      String(item.name ?? "").toUpperCase().includes(query.toUpperCase()),
    );
    const localMatches = await searchStaticUsSymbols(query, SEARCH_MATCHES);
    const mergeLocal = (rows: PartialSymbolInfo[]) => {
      const seen = new Set(rows.map((item) => item.ticker));
      return [...rows, ...localMatches.filter((item) => !seen.has(item.ticker))].slice(0, SEARCH_MATCHES);
    };
    try {
      const data = await this.fetchYahoo<unknown>(url, signal);
      const matches = mapYahooSearchQuotes(data);
      return matches.length > 0 ? mergeLocal(matches) : mergeLocal(fallback());
    } catch (error) {
      if (isAbortError(error)) throw error;
      return mergeLocal(fallback());
    }
  }

  async searchSymbols(search: string, signal?: AbortSignal): Promise<PartialSymbolInfo[]> {
    return (await this.listFilteredSymbols(search, signal)).slice(0, SEARCH_MATCH_LIMIT);
  }

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const plan = yahooPeriodPlan(period);
    const cacheId = `${symbol.ticker}|${plan.rest}|${plan.bucket ? bucketKey(plan.bucket) : "native"}|${from}|${to}`;
    return this.historyCache.load(cacheId, async () => {
      const expandedFrom = expandFromForBucket(plan.bucket, from);
      const expandedTo = expandToForBucket(plan.bucket, to);
      const effectiveFrom = expandedFrom > 0
        ? expandedFrom
        : alignedLookbackStartMs(plan.bucket ?? { kind: "fixed", intervalMs: plan.baseMs }, plan.baseMs, 1_000, expandedTo);
      const boundedFrom = clampYahooHistoryStart(plan.rest, effectiveFrom, expandedTo, Date.now());
      if (boundedFrom === null) return [];
      const url = yahooUrl(`/v8/finance/chart/${encodeURIComponent(symbol.ticker)}`, {
        interval: plan.rest,
        period1: String(Math.max(0, Math.floor(boundedFrom / 1000))),
        period2: String(Math.max(1, Math.ceil(expandedTo / 1000))),
        includePrePost: "true",
        events: "div,splits",
      });
      const data = await this.fetchYahoo<unknown>(url);
      const chartError = (data as { chart?: { error?: { description?: string } | null } })?.chart?.error;
      if (chartError) throw new Error(chartError.description ?? "Yahoo chart request failed");
      const candles = mapYahooChartCandles(data);
      const output = plan.bucket ? aggregateCandlesByBucket(candles, plan.bucket) : candles;
      return filterCandleWindow(output, from, to);
    });
  }

  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void {
    const key = `${symbol.ticker}|${period.span}|${period.type}`;
    const existing = this.streams.get(key);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }
    const callbacks = new Set<(data: KLineData) => void>([callback]);
    let running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        const now = Date.now();
        const bars = await this.getHistoryKLineData(symbol, period, 0, now + 60_000);
        const latest = bars[bars.length - 1];
        if (latest) {
          state.latest = latest;
          notifyListeners(callbacks, latest);
        }
      } catch {
        // Delayed free data is best-effort; the next poll retries without
        // fabricating a tick or replacing the chart with synthetic data.
      } finally {
        running = false;
      }
    };
    const timer = setInterval(() => void poll(), 60_000);
    const state = { timer, callbacks, refCount: 1, latest: undefined as KLineData | undefined, liveUnsubscribe: undefined as (() => void) | undefined };
    this.streams.set(key, state);
    const bucket = yahooTargetBucket(period);
    state.liveUnsubscribe = sharedYahooLiveHub.subscribe(symbol.ticker, (tick) => {
      if (!acceptsYahooTick(period, tick.marketHours)) return;
      const next = applyYahooTickToCandle(state.latest, tick, bucket);
      state.latest = next;
      notifyListeners(callbacks, next);
    });
    void poll();
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const key = `${symbol.ticker}|${period.span}|${period.type}`;
    const stream = this.streams.get(key);
    if (!stream) return;
    stream.refCount -= 1;
    if (stream.refCount > 0) {
      removeLatestListener(stream.callbacks);
      return;
    }
    clearInterval(stream.timer);
    stream.liveUnsubscribe?.();
    this.streams.delete(key);
  }
}
