import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISIBLE_SCREENER_COLUMNS,
  buildScreenerCsv,
  escapeCsvCell,
  filterScreenerRows,
  formatCsvNumber,
  normalizeScreenerRefreshMs,
  normalizeVisibleScreenerColumns,
  pruneScreenerRowSelection,
  rangeScreenerRowSelection,
  screenerCsvFilename,
  sortScreenerRows,
  squarifiedTreemap,
  toggleScreenerColumn,
  toggleScreenerRowSelection,
  topRowsByVolume,
} from "./screener-utils";
import type { ScreenerTicker } from "./types";

function row(input: Partial<ScreenerTicker> & Pick<ScreenerTicker, "ticker" | "source">): ScreenerTicker {
  return {
    id: `${input.source}:${input.ticker}`,
    ticker: input.ticker,
    name: input.name ?? input.ticker,
    source: input.source,
    exchange: input.exchange ?? input.source,
    price: input.price ?? 100,
    changePercent: input.changePercent ?? 0,
    volume: input.volume ?? 1_000,
    high: input.high ?? 110,
    low: input.low ?? 90,
    updatedAt: input.updatedAt ?? 0,
  };
}

const ROWS = [
  row({ ticker: "BTCUSDT", source: "binance", price: 100_000, changePercent: 2, volume: 900 }),
  row({ ticker: "ETH-USDT", source: "okx", price: 4_000, changePercent: -1, volume: 800 }),
  row({ ticker: "SOLUSDT", source: "bybit", price: 200, changePercent: 5, volume: 700 }),
];

describe("sortScreenerRows", () => {
  it("sorts numeric columns in the requested direction", () => {
    expect(
      sortScreenerRows(ROWS, { key: "change", direction: "asc" }).map((r) => r.ticker),
    ).toEqual(["ETH-USDT", "BTCUSDT", "SOLUSDT"]);
    expect(
      sortScreenerRows(ROWS, { key: "volume", direction: "desc" }).map((r) => r.volume),
    ).toEqual([900, 800, 700]);
  });

  it("sorts symbols alphabetically", () => {
    expect(
      sortScreenerRows(ROWS, { key: "symbol", direction: "asc" }).map((r) => r.ticker),
    ).toEqual(["BTCUSDT", "ETH-USDT", "SOLUSDT"]);
  });
});

describe("filterScreenerRows", () => {
  it("matches compact ticker queries across exchange symbol formats", () => {
    expect(filterScreenerRows(ROWS, "ethusdt", "all").map((r) => r.ticker)).toEqual([
      "ETH-USDT",
    ]);
  });

  it("applies the source filter before text matching", () => {
    expect(filterScreenerRows(ROWS, "usdt", "okx").map((r) => r.source)).toEqual(["okx"]);
    expect(filterScreenerRows(ROWS, "usdt", "bitget")).toEqual([]);
  });
});


describe("screener CSV export", () => {
  it("escapes commas, quotes, newlines, and significant whitespace", () => {
    expect(escapeCsvCell('before,after')).toBe('"before,after"');
    expect(escapeCsvCell('say "hello"')).toBe('"say ""hello"""');
    expect(escapeCsvCell("line one\nline two")).toBe('"line one\nline two"');
    expect(escapeCsvCell(" padded ")).toBe('" padded "');
    expect(escapeCsvCell("plain")).toBe("plain");
  });

  it("formats numbers as locale-independent decimal values", () => {
    expect(formatCsvNumber(1234.56)).toBe("1234.56");
    expect(formatCsvNumber(1e21)).toBe("1000000000000000000000");
    expect(formatCsvNumber(1e-7)).toBe("0.0000001");
    expect(formatCsvNumber(-0)).toBe("0");
    expect(formatCsvNumber(Number.NaN)).toBe("");
  });

  it("builds rows in input order with all values escaped and ISO timestamps", () => {
    const tricky = row({
      ticker: 'ABC,"X"',
      source: "binance",
      name: 'Quoted "name"\nnext line',
      exchange: "Exchange, One",
      price: 0.0000001,
      changePercent: -2.5,
      volume: 1e21,
      high: 123.45,
      low: 0.1,
      updatedAt: Date.UTC(2026, 0, 2, 3, 4, 5),
    });
    const csv = buildScreenerCsv(
      [tricky, ROWS[1]],
      [
        { key: "symbol", label: "Symbol" },
        { key: "name", label: "Name" },
        { key: "exchange", label: "Exchange" },
        { key: "price", label: "Price" },
        { key: "change", label: "24h %" },
        { key: "volume", label: "Volume" },
        { key: "updatedAt", label: "Updated" },
      ],
    );

    expect(csv.split("\r\n")).toEqual([
      "Symbol,Name,Exchange,Price,24h %,Volume,Updated",
      '"ABC,""X""","Quoted ""name""\nnext line","Exchange, One",0.0000001,-2.5,1000000000000000000000,2026-01-02T03:04:05.000Z',
      "ETH-USDT,ETH-USDT,okx,4000,-1,800,1970-01-01T00:00:00.000Z",
    ]);
  });

  it("creates a filesystem-safe timestamped filename", () => {
    expect(screenerCsvFilename(new Date("2026-01-02T03:04:05.678Z"))).toBe(
      "tickharbor-screener-2026-01-02-030405.csv",
    );
  });
});

describe("screener column visibility", () => {
  it("normalizes persisted values into canonical order and keeps symbol visible", () => {
    expect(
      normalizeVisibleScreenerColumns(["low", "price", "invalid", "price"]),
    ).toEqual(["symbol", "price", "low"]);
    expect(normalizeVisibleScreenerColumns(null)).toEqual(
      DEFAULT_VISIBLE_SCREENER_COLUMNS,
    );
  });

  it("toggles optional columns without allowing symbol to be hidden", () => {
    const withoutHigh = toggleScreenerColumn(DEFAULT_VISIBLE_SCREENER_COLUMNS, "high");
    expect(withoutHigh).toEqual(["symbol", "price", "change", "volume", "low"]);
    expect(toggleScreenerColumn(withoutHigh, "symbol")).toEqual(withoutHigh);
    expect(toggleScreenerColumn(withoutHigh, "high")).toEqual(
      DEFAULT_VISIBLE_SCREENER_COLUMNS,
    );
  });
});

describe("normalizeScreenerRefreshMs", () => {
  it("accepts only supported refresh intervals", () => {
    expect(normalizeScreenerRefreshMs(0)).toBe(0);
    expect(normalizeScreenerRefreshMs(5_000)).toBe(5_000);
    expect(normalizeScreenerRefreshMs("30000")).toBe(30_000);
    expect(normalizeScreenerRefreshMs(1_000)).toBe(15_000);
    expect(normalizeScreenerRefreshMs(null)).toBe(15_000);
  });
});

describe("screener row selection", () => {
  it("toggles row ids without duplicates", () => {
    expect(toggleScreenerRowSelection([], "binance:BTCUSDT")).toEqual([
      "binance:BTCUSDT",
    ]);
    expect(
      toggleScreenerRowSelection(["binance:BTCUSDT"], "binance:BTCUSDT"),
    ).toEqual([]);
  });

  it("selects ranges in either direction in current row order", () => {
    expect(
      rangeScreenerRowSelection(ROWS, "binance:BTCUSDT", "bybit:SOLUSDT"),
    ).toEqual(["binance:BTCUSDT", "okx:ETH-USDT", "bybit:SOLUSDT"]);
    expect(
      rangeScreenerRowSelection(ROWS, "bybit:SOLUSDT", "binance:BTCUSDT"),
    ).toEqual(["binance:BTCUSDT", "okx:ETH-USDT", "bybit:SOLUSDT"]);
  });

  it("prunes missing rows and returns ids in current row order", () => {
    expect(
      pruneScreenerRowSelection(
        ["bybit:SOLUSDT", "missing", "binance:BTCUSDT"],
        ROWS,
      ),
    ).toEqual(["binance:BTCUSDT", "bybit:SOLUSDT"]);
  });
});

describe("topRowsByVolume", () => {
  it("returns the highest-volume rows without mutating input", () => {
    const input = [...ROWS];
    expect(topRowsByVolume(input, 2).map((r) => r.volume)).toEqual([900, 800]);
    expect(input.map((r) => r.volume)).toEqual([900, 800, 700]);
  });
});

describe("squarifiedTreemap", () => {
  it("lays out every weighted item inside the requested bounds without overlap", () => {
    const width = 120;
    const height = 80;
    const weights = [50, 25, 15, 8, 2];
    const rects = squarifiedTreemap(weights, width, height);

    expect(rects).toHaveLength(weights.length);
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1e-6);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height + 1e-6);
    }

    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const overlapX = Math.max(
          0,
          Math.min(rects[a].x + rects[a].width, rects[b].x + rects[b].width) -
            Math.max(rects[a].x, rects[b].x),
        );
        const overlapY = Math.max(
          0,
          Math.min(rects[a].y + rects[a].height, rects[b].y + rects[b].height) -
            Math.max(rects[a].y, rects[b].y),
        );
        expect(overlapX * overlapY).toBeLessThan(1e-5);
      }
    }
  });

  it("splits space evenly when all weights are zero", () => {
    const rects = squarifiedTreemap([0, 0], 100, 100);
    const areas = rects.map((rect) => rect.width * rect.height);
    expect(areas[0]).toBeCloseTo(areas[1], 3);
  });
});
