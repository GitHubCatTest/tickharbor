import type { PartialSymbolInfo } from "./types";

/** Max matches returned when the user is actively searching. */
export const SEARCH_MATCH_LIMIT = 100;

/** Initial / incremental page size for symbol browse UI. */
export const SYMBOL_BROWSE_PAGE_SIZE = 20;

export function precisionFromStep(step: string): number {
  const raw = step.trim().toLowerCase();
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;

  // Count significant decimal places without mangling scientific notation
  // (parseFloat("1e-8").toString() is "1e-8", which has no decimal point).
  const [mantissaPart, exponentPart] = raw.split("e");
  const exponent = exponentPart ? Number.parseInt(exponentPart, 10) : 0;
  const mantissa = mantissaPart.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
  const dot = mantissa.indexOf(".");
  const mantissaDecimals = dot === -1 ? 0 : mantissa.length - dot - 1;
  return Math.max(0, mantissaDecimals - exponent);
}

function normalizeSymbolToken(value: string): string {
  return value.replace(/[-_/ ]/g, "").toUpperCase();
}

/** Empty query returns the full cached universe (or `popular` while loading). */
export function filterSymbolUniverse(
  universe: PartialSymbolInfo[],
  search: string,
  popular: PartialSymbolInfo[],
): PartialSymbolInfo[] {
  const q = search.trim();
  if (!q) return universe.length > 0 ? universe : popular;

  const needle = normalizeSymbolToken(q);
  return universe
    .filter((s) => {
      const ticker = normalizeSymbolToken(s.ticker);
      const name =
        typeof s.name === "string" ? normalizeSymbolToken(s.name) : "";
      return ticker.includes(needle) || name.includes(needle);
    })
    .slice(0, SEARCH_MATCH_LIMIT);
}
