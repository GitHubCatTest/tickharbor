import { describe, expect, it } from "vitest";
import { emptyTapeModel, reduceTradeBatch } from "./tape";
import type { TradePrint } from "./types";

function trade(id: string, timestamp: number, side: "buy" | "sell", size: number, price = 100): TradePrint {
  return { id, timestamp, side, size, price };
}

describe("trade tape reducer", () => {
  it("folds batches chronologically and displays newest first", () => {
    const result = reduceTradeBatch(emptyTapeModel(), [
      trade("c", 300, "sell", 2, 102),
      trade("a", 100, "buy", 1, 100),
      trade("b", 200, "buy", 3, 101),
    ]);

    expect(result.trades.map((item) => item.id)).toEqual(["c", "b", "a"]);
    expect(result.cvd).toBeCloseTo(2); // +1 +3 -2
    expect(result.buyVolume).toBeCloseTo(4);
    expect(result.sellVolume).toBeCloseTo(2);
    expect(result.lastPrice).toBe(102);
  });

  it("deduplicates prints already visible in the tape", () => {
    const first = reduceTradeBatch(emptyTapeModel(), [trade("a", 100, "buy", 1)]);
    const second = reduceTradeBatch(first, [trade("a", 100, "buy", 1), trade("b", 200, "sell", 2)]);

    expect(second.trades.map((item) => item.id)).toEqual(["b", "a"]);
    expect(second.cvd).toBeCloseTo(-1); // original +1, new unique print -2
  });

  it("caps retained rows without resetting cumulative session volume", () => {
    const batch = Array.from({ length: 8 }, (_, index) =>
      trade(`t${index}`, index + 1, "buy", 1),
    );
    const result = reduceTradeBatch(emptyTapeModel(), batch, 5);

    expect(result.trades).toHaveLength(5);
    expect(result.trades[0].id).toBe("t7");
    expect(result.cvd).toBeCloseTo(8);
  });

  it("rejects duplicate ids even after their rows age out of the visible tape", () => {
    const first = reduceTradeBatch(emptyTapeModel(), [trade("old", 1, "buy", 2)], 1);
    const crowded = reduceTradeBatch(first, [trade("new", 2, "buy", 1)], 1);
    expect(crowded.trades.map((item) => item.id)).toEqual(["new"]);

    const duplicate = reduceTradeBatch(crowded, [trade("old", 1, "buy", 2)], 1);
    expect(duplicate.cvd).toBeCloseTo(crowded.cvd);
    expect(duplicate.trades.map((item) => item.id)).toEqual(["new"]);
  });

  it("ignores malformed prints", () => {
    const malformed = trade("bad", 100, "buy", -1);
    const result = reduceTradeBatch(emptyTapeModel(), [malformed]);
    expect(result).toEqual(emptyTapeModel());
  });
});
