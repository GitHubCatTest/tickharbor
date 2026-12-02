import { describe, expect, it } from "vitest";
import { normalizeBinanceForceOrder, parseBinanceForceOrderMessage } from "./binance";

const documentedPayload = {
  e: "forceOrder",
  E: 1568014460893,
  o: {
    s: "BTCUSDT",
    S: "SELL",
    o: "LIMIT",
    f: "IOC",
    q: "0.014",
    p: "9910",
    ap: "9910",
    X: "FILLED",
    l: "0.014",
    z: "0.014",
    T: 1568014460893,
  },
};

describe("Binance forceOrder normalization", () => {
  it("normalizes the documented payload and computes executed notional", () => {
    const result = normalizeBinanceForceOrder(documentedPayload);
    expect(result.type).toBe("event");
    if (result.type !== "event") return;

    expect(result.event.symbol).toBe("BTCUSDT");
    expect(result.event.orderSide).toBe("SELL");
    expect(result.event.positionSide).toBe("LONG");
    expect(result.event.notional).toBeCloseTo(0.014 * 9910);
    expect(result.event.source).toBe("binance");
    expect(result.event.synthetic).toBe(false);
  });

  it("maps a forced BUY order to a liquidated short", () => {
    const payload = structuredClone(documentedPayload);
    payload.o.S = "BUY";
    const result = normalizeBinanceForceOrder(payload);
    expect(result.type).toBe("event");
    if (result.type === "event") expect(result.event.positionSide).toBe("SHORT");
  });

  it("unwraps combined-stream messages", () => {
    const results = parseBinanceForceOrderMessage({
      stream: "!forceOrder@arr",
      data: documentedPayload,
    });
    expect(results).toHaveLength(1);
    expect(results[0].type).toBe("event");
  });

  it("marks migrated COIN-M payloads unsupported instead of guessing contract notional", () => {
    const payload = structuredClone(documentedPayload) as typeof documentedPayload & { st: number };
    payload.st = 2;
    const result = normalizeBinanceForceOrder(payload);
    expect(result).toEqual({ type: "unsupported", reason: "coin-margined", symbol: "BTCUSDT" });
  });

  it("does not substitute original order size for an explicitly zero-filled execution", () => {
    const payload = structuredClone(documentedPayload);
    payload.o.z = "0";
    payload.o.X = "EXPIRED";
    const result = normalizeBinanceForceOrder(payload);
    expect(result.type).toBe("invalid");
  });

  it("rejects incomplete forceOrder payloads", () => {
    const result = normalizeBinanceForceOrder({ e: "forceOrder", o: { s: "BTCUSDT" } });
    expect(result.type).toBe("invalid");
  });
});
