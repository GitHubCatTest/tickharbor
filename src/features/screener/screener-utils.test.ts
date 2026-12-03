import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISIBLE_SCREENER_COLUMNS,
  buildScreenerCsv,
  clampScreenerColumnWidth,
  createDefaultScreenerColumnLayout,
  escapeCsvCell,
  filterScreenerRows,
  formatCsvNumber,
  moveScreenerColumn,
  nextScreenerSort,
  normalizeScreenerColumnLayout,
  normalizeScreenerRefreshMs,
  normalizeScreenerSort,
  normalizeVisibleScreenerColumns,
  orderedScreenerColumns,
  pruneScreenerRowSelection,
  rangeScreenerRowSelection,
  reorderScreenerColumn,
  resizeScreenerColumn,
  screenerColumnWidth,
  screenerCsvFilename,
  sortScreenerRows,
  squarifiedTreemap,
  toggleScreenerColumn,
  toggleScreenerColumnLayout,
  toggleScreenerRowSelection,
  topRowsByVolume,
  visibleScreenerColumns,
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

  it("filters coarse crypto and traditional asset classes without losing venue-specific filtering", () => {
    const mixed = [
      row({ ticker: "BTCUSDT", source: "binance" }),
      row({ ticker: "AAPL", source: "yahoo", exchange: "NasdaqGS" }),
      row({ ticker: "GC=F", source: "yahoo", exchange: "COMEX" }),
      row({ ticker: "SIM:TREND", source: "synthetic", exchange: "Simulated" }),
    ];

    expect(filterScreenerRows(mixed, "", "asset:crypto").map((r) => r.ticker)).toEqual([
      "BTCUSDT",
    ]);
    expect(filterScreenerRows(mixed, "", "asset:traditional").map((r) => r.ticker)).toEqual([
      "AAPL",
      "GC=F",
    ]);
    expect(filterScreenerRows(mixed, "", "yahoo").map((r) => r.ticker)).toEqual([
      "AAPL",
      "GC=F",
    ]);
    expect(filterScreenerRows(mixed, "", "all")).toHaveLength(4);
  });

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
    expect(withoutHigh).toEqual(["symbol", "price", "change", "volumeValue", "low"]);
    expect(toggleScreenerColumn(withoutHigh, "symbol")).toEqual(withoutHigh);
    expect(toggleScreenerColumn(withoutHigh, "high")).toEqual(
      DEFAULT_VISIBLE_SCREENER_COLUMNS,
    );
  });
});


describe("screener column layout", () => {
  it("creates a default layout with compact columns visible in canonical order", () => {
    const layout = createDefaultScreenerColumnLayout();
    expect(visibleScreenerColumns(layout).map((column) => column.key)).toEqual(
      DEFAULT_VISIBLE_SCREENER_COLUMNS,
    );
    expect(layout.hidden).not.toContain("symbol");
    expect(orderedScreenerColumns(layout).map((column) => column.key)).toContain(
      "volatilityProxy",
    );
  });

  it("migrates legacy visible-column arrays without losing hidden columns", () => {
    const layout = normalizeScreenerColumnLayout(["price", "change", "low", "invalid"]);
    expect(visibleScreenerColumns(layout).map((column) => column.key)).toEqual([
      "symbol",
      "price",
      "change",
      "low",
    ]);
    expect(layout.order).toContain("volumeValue");
    expect(layout.hidden).toContain("volumeValue");
    expect(layout.order.indexOf("high")).toBeLessThan(layout.order.indexOf("low"));
  });

  it("uses default visibility for partial layout objects that omit visibility", () => {
    const layout = normalizeScreenerColumnLayout({ widths: { price: 120 } });
    expect(visibleScreenerColumns(layout).map((column) => column.key)).toEqual(
      DEFAULT_VISIBLE_SCREENER_COLUMNS,
    );
    expect(screenerColumnWidth(layout, "price")).toBe(120);
  });

  it("normalizes persisted order, visibility, duplicates, and widths", () => {
    const layout = normalizeScreenerColumnLayout({
      order: ["volumeValue", "price", "symbol", "price"],
      hidden: ["low", "symbol", "bogus"],
      widths: {
        price: 10,
        volumeValue: 999,
        symbol: 144.4,
        bogus: 100,
      },
    });
    expect(layout.order.slice(0, 3)).toEqual(["volumeValue", "price", "symbol"]);
    expect(new Set(layout.order).size).toBe(layout.order.length);
    expect(layout.hidden).toEqual(["low"]);
    expect(screenerColumnWidth(layout, "price")).toBe(64);
    expect(screenerColumnWidth(layout, "volumeValue")).toBe(190);
    expect(screenerColumnWidth(layout, "symbol")).toBe(144);
  });

  it("toggles optional columns while keeping their prior order position", () => {
    const initial = moveScreenerColumn(createDefaultScreenerColumnLayout(), "volume", 1);
    const shown = toggleScreenerColumnLayout(initial, "volume");
    expect(visibleScreenerColumns(shown).map((column) => column.key)).toContain("volume");
    const hidden = toggleScreenerColumnLayout(shown, "volume");
    expect(visibleScreenerColumns(hidden).map((column) => column.key)).not.toContain("volume");
    expect(hidden.order).toEqual(initial.order);
    expect(toggleScreenerColumnLayout(hidden, "symbol").hidden).toEqual(hidden.hidden);
  });

  it("moves and reorders columns deterministically", () => {
    const initial = createDefaultScreenerColumnLayout();
    expect(moveScreenerColumn(initial, "change", -1).order.slice(0, 3)).toEqual([
      "symbol",
      "change",
      "price",
    ]);
    expect(reorderScreenerColumn(initial, "low", "price", "before").order.slice(0, 3)).toEqual([
      "symbol",
      "low",
      "price",
    ]);
    expect(reorderScreenerColumn(initial, "symbol", "price", "after").order.slice(0, 3)).toEqual([
      "price",
      "symbol",
      "change",
    ]);
  });

  it("moves visible columns past hidden columns in one keyboard step", () => {
    const initial = createDefaultScreenerColumnLayout();
    const moved = moveScreenerColumn(initial, "volumeValue", 1);
    expect(visibleScreenerColumns(moved).map((column) => column.key)).toEqual([
      "symbol",
      "price",
      "change",
      "high",
      "volumeValue",
      "low",
    ]);
  });

  it("clamps resized columns to their column-specific bounds", () => {
    const layout = resizeScreenerColumn(createDefaultScreenerColumnLayout(), "symbol", 999);
    expect(screenerColumnWidth(layout, "symbol")).toBe(320);
    expect(clampScreenerColumnWidth("change", 1)).toBe(60);
    expect(clampScreenerColumnWidth("change", Number.NaN)).toBe(76);
  });
});

describe("screener sort state", () => {
  it("normalizes persisted sort state and falls back to turnover descending", () => {
    expect(normalizeScreenerSort({ key: "price", direction: "asc" })).toEqual({
      key: "price",
      direction: "asc",
    });
    expect(normalizeScreenerSort({ key: "bogus", direction: "asc" })).toEqual({
      key: "volumeValue",
      direction: "desc",
    });
    expect(normalizeScreenerSort({ key: "price", direction: "sideways" })).toEqual({
      key: "volumeValue",
      direction: "desc",
    });
    expect(normalizeScreenerSort(null)).toEqual({
      key: "volumeValue",
      direction: "desc",
    });
  });

  it("toggles the active column and chooses natural defaults for a new column", () => {
    expect(nextScreenerSort({ key: "price", direction: "desc" }, "price")).toEqual({
      key: "price",
      direction: "asc",
    });
    expect(nextScreenerSort({ key: "price", direction: "asc" }, "source")).toEqual({
      key: "source",
      direction: "asc",
    });
    expect(nextScreenerSort({ key: "price", direction: "asc" }, "volume")).toEqual({
      key: "volume",
      direction: "desc",
    });
  });

  it("keeps same-ticker venue rows distinct and deterministic on numeric ties", () => {
    const tied = [
      row({ ticker: "AAAUSDT", source: "okx", exchange: "OKX", changePercent: 2 }),
      row({ ticker: "AAAUSDT", source: "binance", exchange: "Binance", changePercent: 2 }),
    ];
    for (const direction of ["asc", "desc"] as const) {
      expect(sortScreenerRows(tied, { key: "change", direction }).map((r) => r.id)).toEqual([
        "binance:AAAUSDT",
        "okx:AAAUSDT",
      ]);
    }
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

describe("computed screener columns", () => {
  const computedRows = [
    row({
      ticker: "AAAUSDT",
      source: "binance",
      exchange: "Binance",
      price: 100,
      changePercent: 25,
      volume: 10,
      quoteVolume: 1_000,
      high: 120,
      low: 80,
    }),
    row({
      ticker: "BBBUSDT",
      source: "okx",
      exchange: "OKX",
      price: 50,
      changePercent: -10,
      volume: 100,
      quoteVolume: 5_000,
      high: 60,
      low: 45,
    }),
    row({
      ticker: "CCCUSDT",
      source: "bitget",
      exchange: "Bitget",
      price: 200,
      changePercent: 1,
      volume: 5,
      quoteVolume: 500,
      high: 220,
      low: 180,
    }),
  ];

  it("keeps the original compact default column set while accepting new optional columns", () => {
    expect(DEFAULT_VISIBLE_SCREENER_COLUMNS).toEqual([
      "symbol",
      "price",
      "change",
      "volumeValue",
      "high",
      "low",
    ]);
    expect(normalizeVisibleScreenerColumns(["volatilityProxy", "changeAbs", "source"]))
      .toEqual(["symbol", "changeAbs", "volatilityProxy", "source"]);
  });

  it("sorts derived turnover and range columns numerically", () => {
    expect(
      sortScreenerRows(computedRows, { key: "volumeValue", direction: "desc" }).map((r) => r.ticker),
    ).toEqual(["BBBUSDT", "AAAUSDT", "CCCUSDT"]);
    expect(
      sortScreenerRows(computedRows, { key: "rangePercent", direction: "asc" }).map((r) => r.ticker),
    ).toEqual(["CCCUSDT", "BBBUSDT", "AAAUSDT"]);
  });

  it("sorts source and exchange columns as text", () => {
    expect(
      sortScreenerRows(computedRows, { key: "exchange", direction: "asc" }).map((r) => r.exchange),
    ).toEqual(["Binance", "Bitget", "OKX"]);
    expect(
      sortScreenerRows(computedRows, { key: "source", direction: "desc" }).map((r) => r.source),
    ).toEqual(["okx", "bitget", "binance"]);
  });

  it("keeps rows with missing numeric values at the bottom in both directions", () => {
    const withMissing = [
      row({ ticker: "VALID", source: "binance", changePercent: 1 }),
      row({ ticker: "MISSING", source: "binance", changePercent: Number.NaN }),
    ];
    for (const direction of ["asc", "desc"] as const) {
      expect(
        sortScreenerRows(withMissing, { key: "change", direction }).map((r) => r.ticker),
      ).toEqual(["VALID", "MISSING"]);
    }
  });

  it("exports computed columns as locale-independent CSV values", () => {
    const csv = buildScreenerCsv(
      [computedRows[0]],
      [
        { key: "symbol", label: "Symbol" },
        { key: "changeAbs", label: "24h change" },
        { key: "volumeValue", label: "Turnover" },
        { key: "rangePercent", label: "Range" },
        { key: "distanceFromHigh", label: "From high" },
        { key: "distanceFromLow", label: "From low" },
        { key: "volatilityProxy", label: "Volatility" },
      ],
    );
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Symbol,24h change,Turnover,Range,From high,From low,Volatility");
    const cells = lines[1].split(",");
    expect(cells[0]).toBe("AAAUSDT");
    expect(Number(cells[1])).toBeCloseTo(20, 8);
    expect(Number(cells[2])).toBe(1_000);
    expect(Number(cells[3])).toBeCloseTo(50, 8);
    expect(Number(cells[4])).toBeCloseTo((100 / 120 - 1) * 100, 8);
    expect(Number(cells[5])).toBeCloseTo(25, 8);
    expect(Number(cells[6])).toBeCloseTo(Math.log(1.5) * 100, 8);
  });
});
