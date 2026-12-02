import { describe, expect, it, vi } from "vitest";
import { deleteFocusedChartTarget } from "./focused-target-actions";

function actions() {
  return {
    removeDrawing: vi.fn(),
    removeMainIndicator: vi.fn(),
    removeSubIndicator: vi.fn(),
  };
}

describe("deleteFocusedChartTarget", () => {
  it("routes overlay deletion through the undo-aware drawing controller", () => {
    const a = actions();
    deleteFocusedChartTarget(
      { kind: "overlay", id: "overlay-1", name: "rect", paneId: "candle_pane" },
      a,
    );
    expect(a.removeDrawing).toHaveBeenCalledWith("overlay-1");
    expect(a.removeMainIndicator).not.toHaveBeenCalled();
    expect(a.removeSubIndicator).not.toHaveBeenCalled();
  });

  it("routes main and sub indicators through their respective removal paths", () => {
    const a = actions();
    deleteFocusedChartTarget({ kind: "indicator", name: "MA", paneId: "candle_pane", isMain: true }, a);
    deleteFocusedChartTarget({ kind: "indicator", name: "RSI", paneId: "pane-rsi", isMain: false }, a);
    expect(a.removeMainIndicator).toHaveBeenCalledWith("MA");
    expect(a.removeSubIndicator).toHaveBeenCalledWith("RSI");
    expect(a.removeDrawing).not.toHaveBeenCalled();
  });
});
