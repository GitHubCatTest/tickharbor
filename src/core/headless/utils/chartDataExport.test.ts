import { describe, expect, it } from "vitest";
import type { KLineData } from "klinecharts";
import {
  BASE_EXPORT_COLUMNS,
  buildChartDataExport,
  buildDataWindowIndicatorSeries,
  buildIndicatorColumnDescriptors,
  calculateBarChange,
  chartExportFilename,
  findDataIndexByTimestamp,
  formatDisplayTimestamp,
  formatUtcIsoTimestamp,
  normalizeVisibleRangeBounds,
  resolveExportTimezone,
  serializeChartDataExport,
  serializeDelimitedExport,
  type ExportIndicator,
} from "./chartDataExport";

const bars: KLineData[] = [
  { timestamp: Date.UTC(2024, 0, 1, 0, 0, 0), open: 100, high: 110, low: 95, close: 105, volume: 1000 },
  { timestamp: Date.UTC(2024, 0, 1, 1, 0, 0), open: 105, high: 115, low: 101, close: 112, volume: 1200 },
  { timestamp: Date.UTC(2024, 0, 1, 2, 0, 0), open: 112, high: 116, low: 108, close: 110 },
  { timestamp: Date.UTC(2024, 0, 1, 3, 0, 0), open: 110, high: 118, low: 109, close: 117, volume: 1400 },
];

function maIndicator(): ExportIndicator {
  return {
    id: "main_MA",
    name: "MA",
    shortName: "MA",
    calcParams: [2],
    precision: 2,
    visible: true,
    figures: [{ key: "ma", title: "MA: ", type: "line" }],
    result: [
      { ma: null },
      { ma: 107.5 },
      { ma: Number.NaN },
      { ma: 113.5 },
    ],
    styles: { lines: [{ color: "#123456" }] },
  };
}

describe("chart data export timezone formatting", () => {
  it("formats the same instant in the selected display timezone", () => {
    const timestamp = Date.UTC(2024, 0, 1, 0, 0, 0);
    expect(formatDisplayTimestamp(timestamp, "Etc/UTC")).toBe("2024-01-01 00:00:00");
    expect(formatDisplayTimestamp(timestamp, "America/New_York")).toBe("2023-12-31 19:00:00");
    expect(formatDisplayTimestamp(timestamp, "Asia/Shanghai")).toBe("2024-01-01 08:00:00");
  });

  it("keeps the backwards-compatible UTC ISO date and carries the display timezone separately", () => {
    const prepared = buildChartDataExport({ dataList: bars.slice(0, 1), timezone: "America/New_York" });
    expect(prepared.rows[0].date).toBe("2024-01-01T00:00:00.000Z");
    expect(prepared.rows[0].displayDate).toBe("2023-12-31 19:00:00");
    expect(prepared.rows[0].timezone).toBe("America/New_York");
  });

  it("falls back to UTC for missing or invalid timezone names", () => {
    expect(resolveExportTimezone("not-a-zone")).toBe("Etc/UTC");
    expect(formatDisplayTimestamp(Date.UTC(2024, 0, 1), "not-a-zone")).toBe("2024-01-01 00:00:00");
  });

  it("returns null rather than throwing for invalid timestamps", () => {
    expect(formatDisplayTimestamp(Number.NaN, "Etc/UTC")).toBeNull();
    expect(formatUtcIsoTimestamp(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("indicator column naming", () => {
  it("uses short names, calc params, normalized figure labels, and deterministic duplicate suffixes", () => {
    const descriptors = buildIndicatorColumnDescriptors([
      maIndicator(),
      { ...maIndicator(), id: "main_MA_copy" },
      {
        name: "MACD",
        shortName: "MACD",
        calcParams: [12, 26, 9],
        figures: [
          { key: "macd", title: "MACD:" },
          { key: "signal" },
        ],
        result: [],
      },
    ]);

    expect(descriptors.map((d) => d.columnName)).toEqual([
      "MA(2).MA",
      "MA(2).MA #2",
      "MACD(12,26,9).MACD",
      "MACD(12,26,9).signal",
    ]);
  });

  it("does not let indicator names collide with reserved OHLCV or caller-reserved columns", () => {
    const descriptors = buildIndicatorColumnDescriptors(
      [
        {
          name: "close",
          shortName: "close",
          figures: [{ key: "close", title: "close" }],
          result: [],
        },
      ],
      ["close.close"],
    );
    expect(descriptors[0].columnName).not.toBe("close.close");
    expect(descriptors[0].columnName).toBe("close.close #2");
  });

  it("maps compare indicators to their real close and percent series instead of the projected price helper", () => {
    const compare: ExportIndicator = {
      id: "cmp-eth",
      name: "__cmp_ab_ETHUSDT",
      shortName: "ETHUSDT",
      figures: [{ key: "value", title: "ETHUSDT: " }],
      result: [
        { value: 64000, pct: 0, close: 3000 },
        { value: 70400, pct: 10, close: 3300 },
      ],
    };
    const descriptors = buildIndicatorColumnDescriptors([compare]);
    expect(descriptors.map((d) => [d.columnName, d.figureKey])).toEqual([
      ["ETHUSDT close", "close"],
      ["ETHUSDT %", "pct"],
    ]);

    const prepared = buildChartDataExport({ dataList: bars.slice(0, 2), indicators: [compare] });
    expect(prepared.rows.map((row) => row["ETHUSDT close"])).toEqual([3000, 3300]);
    expect(prepared.rows.map((row) => row["ETHUSDT %"])).toEqual([0, 10]);
  });

  it("never leaks the internal projected drawing price into exported compare data", () => {
    const compare: ExportIndicator = {
      id: "cmp-eth",
      name: "__cmp_ab_ETHUSDT",
      shortName: "ETHUSDT",
      figures: [{ key: "value", title: "ETHUSDT: " }],
      result: [
        { value: 64000, pct: 0, close: 3000 },
        { value: 70400, pct: 10, close: 3300 },
      ],
    };
    const prepared = buildChartDataExport({ dataList: bars.slice(0, 2), indicators: [compare] });
    // No column carries the projected `value` figure…
    expect(prepared.columns.map((c) => c.key)).not.toContain("value");
    expect(prepared.columns.some((c) => c.key.includes("value"))).toBe(false);
    // …and no exported cell contains the synthetic main-scale prices.
    for (const row of prepared.rows) {
      expect(Object.values(row)).not.toContain(64000);
      expect(Object.values(row)).not.toContain(70400);
    }
  });

  it("keeps same-ticker multi-source comparisons as distinct deduplicated columns", () => {
    const makeCompare = (source: string): ExportIndicator => ({
      id: `cmp-${source}`,
      name: `__cmp_ab_ETHUSDT@${source}`,
      shortName: `ETHUSDT@${source}`,
      figures: [{ key: "value", title: "ETHUSDT: " }],
      result: [{ value: 64000, pct: 1, close: 3000 }],
    });
    const descriptors = buildIndicatorColumnDescriptors([
      makeCompare("binance"),
      makeCompare("bybit"),
    ]);
    expect(descriptors.map((d) => d.columnName)).toEqual([
      "ETHUSDT@binance close",
      "ETHUSDT@binance %",
      "ETHUSDT@bybit close",
      "ETHUSDT@bybit %",
    ]);
  });

  it("exports malformed compare values as empty cells without throwing", () => {
    const compare: ExportIndicator = {
      id: "cmp-eth",
      name: "__cmp_ab_ETHUSDT",
      shortName: "ETHUSDT",
      figures: [{ key: "value", title: "ETHUSDT: " }],
      result: [
        { value: null, pct: null, close: null },
        { value: Number.NaN, pct: Number.NaN, close: Number.NaN },
        null as never,
      ],
    };
    const prepared = buildChartDataExport({ dataList: bars.slice(0, 3), indicators: [compare] });
    expect(prepared.rows.map((row) => row["ETHUSDT close"])).toEqual([null, null, null]);
    expect(prepared.rows.map((row) => row["ETHUSDT %"])).toEqual([null, null, null]);
    const csv = serializeChartDataExport(prepared, "csv");
    expect(csv).toContain("ETHUSDT close");
  });
});

describe("visible range boundaries", () => {
  it("treats range.to as exclusive and clamps fractional/overflowing bounds", () => {
    expect(normalizeVisibleRangeBounds(4, { from: 0.2, to: 2.9 })).toEqual({ from: 0, to: 3, count: 3 });
    expect(normalizeVisibleRangeBounds(4, { from: -10, to: 99 })).toEqual({ from: 0, to: 4, count: 4 });
    expect(normalizeVisibleRangeBounds(4, { from: 3, to: 1 })).toEqual({ from: 3, to: 3, count: 0 });
  });

  it("exports exactly the bars inside normalized visible boundaries", () => {
    const prepared = buildChartDataExport({
      dataList: bars,
      range: { from: 1, to: 3 },
      timezone: "Etc/UTC",
    });
    expect(prepared.rows).toHaveLength(2);
    expect(prepared.rows[0].open).toBe(105);
    expect(prepared.rows[1].open).toBe(112);
  });

  it("prefers real visible boundaries when right-side whitespace makes from/to over-inclusive", () => {
    const wide = Array.from({ length: 100 }, (_, index) => ({
      timestamp: Date.UTC(2024, 0, 1, index),
      open: index,
      high: index,
      low: index,
      close: index,
    }));
    const prepared = buildChartDataExport({
      dataList: wide,
      range: { from: 49, to: 100, realFrom: 75, realTo: 126 },
    });
    expect(prepared.rows).toHaveLength(25);
    expect(prepared.rows[0].open).toBe(75);
    expect(prepared.rows.at(-1)?.open).toBe(99);
  });

  it("aligns visible rows and single-bar rows with indicator results by original chart index", () => {
    const visible = buildChartDataExport({
      dataList: bars,
      indicators: [maIndicator()],
      range: { from: 2, to: 4 },
    });
    expect(visible.rows.map((row) => row["MA(2).MA"])).toEqual([null, 113.5]);

    const oneBar = buildChartDataExport({
      dataList: [bars[3]],
      indicators: [maIndicator()],
      startIndex: 3,
    });
    expect(oneBar.rows[0]["MA(2).MA"]).toBe(113.5);
  });
});

describe("null values and serialization", () => {
  it("serializes missing OHLCV and null/NaN indicator values as empty delimited cells and JSON nulls", () => {
    const prepared = buildChartDataExport({
      dataList: bars,
      indicators: [maIndicator()],
      range: { from: 1, to: 3 },
      timezone: "Etc/UTC",
    });

    const csv = serializeChartDataExport(prepared, "csv");
    const lines = csv.split("\n");
    expect(lines[0].split(",")).toEqual(BASE_EXPORT_COLUMNS.map((c) => c.label).concat("MA(2).MA"));
    expect(lines[1].endsWith(",107.5")).toBe(true);
    expect(lines[2].endsWith(",")).toBe(true);
    expect(lines[2]).toContain(",,2024-01-01 02:00:00,Etc/UTC,");

    const json = JSON.parse(serializeChartDataExport(prepared, "json")) as Record<string, unknown>[];
    expect(json[0]["MA(2).MA"]).toBe(107.5);
    expect(json[1]["MA(2).MA"]).toBeNull();
    expect(json[1].volume).toBeNull();
  });

  it("escapes commas, quotes, tabs, and newlines in CSV/TSV cells", () => {
    const prepared = {
      columns: [
        { key: "plain", label: "Plain" },
        { key: "tricky", label: "Tricky" },
      ],
      rows: [{ plain: "a,b", tricky: "say \"hi\"\nnext" }],
    };
    expect(serializeDelimitedExport(prepared, ",")).toBe(
      'Plain,Tricky\n"a,b","say ""hi""\nnext"',
    );

    const tsvPrepared = {
      ...prepared,
      rows: [{ plain: "a\tb", tricky: null }],
    };
    expect(serializeDelimitedExport(tsvPrepared, "\t")).toBe('Plain\tTricky\n"a\tb"\t');
  });

  it("produces format-specific filenames without unsafe path characters", () => {
    const filename = chartExportFilename("BINANCE:BTC/USDT", "tsv", "visible");
    expect(filename).toMatch(/^BINANCE_BTC_USDT_visible_\d{4}-\d{2}-\d{2}\.tsv$/);
  });
});

describe("data window extraction", () => {
  it("extracts active figure values with static colors, visibility, params, and explicit nulls", () => {
    const hiddenMacd: ExportIndicator = {
      id: "sub_MACD",
      name: "MACD",
      shortName: "MACD",
      calcParams: [12, 26, 9],
      visible: false,
      figures: [
        { key: "macd", title: "MACD: ", type: "line" },
        { key: "missing", title: "Signal: ", type: "line" },
      ],
      result: [{ macd: 1.25 }],
    };
    const [ma, macd] = buildDataWindowIndicatorSeries([maIndicator(), hiddenMacd], 0);

    expect(ma.title).toBe("MA");
    expect(ma.paramText).toBe("(2)");
    expect(ma.visible).toBe(true);
    expect(ma.values[0]).toMatchObject({ key: "ma", label: "MA", value: null, color: "#123456" });
    expect(macd.visible).toBe(false);
    expect(macd.values).toHaveLength(2);
    expect(macd.values[1].value).toBeNull();
  });

  it("uses klinecharts dynamic figure style callbacks when they expose a color", () => {
    const [series] = buildDataWindowIndicatorSeries(
      [
        {
          id: "styled",
          name: "Styled",
          shortName: "Styled",
          figures: [
            {
              key: "value",
              type: "line",
              styles: () => ({ color: "#abcdef" }),
            },
          ],
          result: [{ value: 2 }],
        },
      ],
      0,
    );
    expect(series.values[0].color).toBe("#abcdef");
  });

  it("extracts compare close and percent values as compare series, never the projected price", () => {
    const [series] = buildDataWindowIndicatorSeries(
      [
        {
          id: "cmp",
          name: "__cmp_x_ETHUSDT",
          shortName: "ETHUSDT",
          calcParams: [7], // internal realtime-recalc nonce — must not surface
          figures: [{ key: "value", styles: () => ({ color: "#2196f3" }) }],
          result: [{ value: 70000, pct: 9.5, close: 3275 }],
        },
      ],
      0,
    );
    expect(series.isCompare).toBe(true);
    expect(series.paramText).toBe("");
    expect(series.values.map((v) => v.key)).toEqual(["close", "pct"]);
    expect(series.values[0]).toMatchObject({ key: "close", label: "close", value: 3275 });
    expect(series.values[1]).toMatchObject({ key: "pct", label: "%", value: 9.5 });
    // Neither row may carry the internal projected drawing price.
    expect(series.values.some((v) => v.value === 70000)).toBe(false);
    // The series color resolves through the real figure's dynamic style callback.
    expect(series.values[0].color).toBe("#2196f3");
  });

  it("finds exact timestamps in sorted chart data without nearest-bar guessing", () => {
    expect(findDataIndexByTimestamp(bars, bars[2].timestamp)).toBe(2);
    expect(findDataIndexByTimestamp(bars, bars[2].timestamp + 1)).toBeNull();
    expect(findDataIndexByTimestamp(bars, Number.NaN)).toBeNull();
  });

  it("calculates signed bar change and guards null/zero-open percent cases", () => {
    expect(calculateBarChange({ open: 100, close: 105 })).toEqual({ change: 5, changePercent: 5 });
    expect(calculateBarChange({ open: 0, close: 5 }).changePercent).toBeNull();
    expect(calculateBarChange({ open: Number.NaN, close: 5 })).toEqual({ change: null, changePercent: null });
  });
});
