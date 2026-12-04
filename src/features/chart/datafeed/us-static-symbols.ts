// Static US stock/ETF symbol metadata adapted from Wickline (MIT License):
// https://github.com/keptaduona/wickline
// Wickline derived these compact lists from Nasdaq's public symbol data. They
// are loaded lazily as static assets, so the terminal can browse/search the US
// universe without an account, backend, committed candle database, or API key.

import type { PartialSymbolInfo } from "./types";

export interface StaticUsListing {
  s: string;
  n: string;
  sec?: string;
  ind?: string;
}

interface StaticUsUniverse {
  stocks: StaticUsListing[];
  etfs: StaticUsListing[];
}

let universePromise: Promise<StaticUsUniverse> | null = null;

function assetUrl(name: string): string {
  const base = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
    ? import.meta.env.BASE_URL
    : "/";
  return `${base}${base.endsWith("/") ? "" : "/"}data/${name}`;
}

function validListing(value: unknown): value is StaticUsListing {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.s === "string" && row.s.length > 0 && row.s.length <= 16 &&
    typeof row.n === "string" && row.n.length > 0 && row.n.length <= 160
  );
}

async function fetchList(name: string): Promise<StaticUsListing[]> {
  const response = await fetch(assetUrl(name), { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`US symbol metadata HTTP ${response.status}`);
  const data: unknown = await response.json();
  return Array.isArray(data) ? data.filter(validListing).slice(0, 10_000) : [];
}

/** Lazy-load both lists once per browser session. Unavailable static assets degrade to empty lists. */
export function loadStaticUsUniverse(): Promise<StaticUsUniverse> {
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return Promise.resolve({ stocks: [], etfs: [] });
  }
  universePromise ||= Promise.all([
    fetchList("us-stocks.json"),
    fetchList("us-etfs.json"),
  ])
    .then(([stocks, etfs]) => ({ stocks, etfs }))
    .catch(() => ({ stocks: [], etfs: [] }));
  return universePromise;
}

function toSymbol(row: StaticUsListing, assetType: "EQUITY" | "ETF"): PartialSymbolInfo {
  return {
    ticker: row.s,
    name: row.n,
    pricePrecision: 2,
    volumePrecision: 0,
    exchange: assetType === "ETF" ? "US ETFs" : "US Stocks",
    assetType,
    ...(row.sec ? { sector: row.sec } : {}),
    ...(row.ind ? { industry: row.ind } : {}),
  };
}

/** Largest-first browse slice used when the symbol search has no text query. */
export async function browseStaticUsSymbols(limit = 180): Promise<PartialSymbolInfo[]> {
  const { stocks, etfs } = await loadStaticUsUniverse();
  const stockCount = Math.min(stocks.length, Math.max(0, Math.floor(limit * 0.72)));
  const etfCount = Math.min(etfs.length, Math.max(0, limit - stockCount));
  return [
    ...stocks.slice(0, stockCount).map((row) => toSymbol(row, "EQUITY")),
    ...etfs.slice(0, etfCount).map((row) => toSymbol(row, "ETF")),
  ];
}

type RankableStaticRow = {
  row: StaticUsListing;
  assetType: "EQUITY" | "ETF";
};

/** Pure ticker/name ranking: exact ticker prefix, ticker substring, then company/fund name. */
export function rankStaticUsListings(
  rows: readonly RankableStaticRow[],
  query: string,
  limit = 80,
): PartialSymbolInfo[] {
  const normalized = query.trim().toUpperCase();
  if (!normalized) return [];
  const starts: PartialSymbolInfo[] = [];
  const tickerMatches: PartialSymbolInfo[] = [];
  const nameMatches: PartialSymbolInfo[] = [];
  for (const { row, assetType } of rows) {
    const ticker = row.s.toUpperCase();
    const name = row.n.toUpperCase();
    const mapped = toSymbol(row, assetType);
    if (ticker.startsWith(normalized)) starts.push(mapped);
    else if (ticker.includes(normalized)) tickerMatches.push(mapped);
    else if (name.includes(normalized)) nameMatches.push(mapped);
  }
  return [...starts, ...tickerMatches, ...nameMatches].slice(0, limit);
}

/** Ranked local search across all listed US stocks/ETFs. */
export async function searchStaticUsSymbols(query: string, limit = 80): Promise<PartialSymbolInfo[]> {
  const normalized = query.trim().toUpperCase();
  if (!normalized) return browseStaticUsSymbols(limit);
  const { stocks, etfs } = await loadStaticUsUniverse();
  return rankStaticUsListings([
    ...stocks.map((row) => ({ row, assetType: "EQUITY" as const })),
    ...etfs.map((row) => ({ row, assetType: "ETF" as const })),
  ], normalized, limit);
}
