import { describe, expect, it, vi } from "vitest";
import type { KLineData } from "klinecharts";
import { getVpvrSnapshot, vpvrIndicatorTemplate } from "./vpvr-indicator";
import { parseVpvrCalcParams } from "./types";

vi.mock("@/core/klinechart", () => ({
  registerIndicator: vi.fn(),
}));
vi.mock("./draw-volume-profile", () => ({
  drawVolumeProfileCanvas: vi.fn(),
}));

function bars(): KLineData[] {
  return [0, 1, 2].map((index) => ({
    timestamp: index * 60_000,
    open: 10,
    high: 11,
    low: 9,
    close: 10,
    volume: 100,
  }));
}

describe("VPVR custom draw-only indicator", () => {
  it("keeps per-bar result data empty instead of inventing profile scalar values", () => {
    expect(vpvrIndicatorTemplate.calc?.(bars(), { calcParams: [48, 70, 0, 0] } as never)).toEqual([]);
    expect(vpvrIndicatorTemplate.figures?.map((figure) => figure.key)).toEqual(["poc", "vah", "val"]);
  });

  it("treats the klinecharts visible-range `to` as exclusive in draw", () => {
    const dataList = bars();
    const chart = {
      getVisibleRange: () => ({ from: 0, to: 2 }),
      getDataList: () => dataList,
    };
    const indicator = { calcParams: [10, 70, 0, 0] };
    const drawn = vpvrIndicatorTemplate.draw?.({
      ctx: {} as never,
      chart: chart as never,
      indicator: indicator as never,
      bounding: { left: 0, top: 0, width: 100, height: 100 } as never,
      yAxis: {} as never,
    } as never);
    expect(drawn).toBe(true);
    expect(getVpvrSnapshot(chart as never)?.totalVolume).toBe(200);
  });

  it("uses finite fallbacks for malformed numeric calc params", () => {
    expect(parseVpvrCalcParams([Number.NaN, Number.POSITIVE_INFINITY, 1, 1])).toEqual({
      rowCount: 48,
      valueAreaPercent: 70,
      placement: "left",
      volumeMode: "updown",
    });
  });
});
