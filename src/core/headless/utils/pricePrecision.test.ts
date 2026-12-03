import { describe, expect, it } from "vitest";
import {
  decimalPlacesFromTickSize,
  detectPricePrecision,
  preferVenuePricePrecision,
  readVenuePricePrecision,
} from "./pricePrecision";

describe("venue price precision resolution", () => {
  it("derives decimal places from exact decimal and exponent tick sizes", () => {
    expect(decimalPlacesFromTickSize(1)).toBe(0);
    expect(decimalPlacesFromTickSize(0.25)).toBe(2);
    expect(decimalPlacesFromTickSize(0.001)).toBe(3);
    expect(decimalPlacesFromTickSize(1e-8)).toBe(8);
    expect(decimalPlacesFromTickSize(0.1 + 0.2)).toBe(1);
  });

  it("rejects invalid tick sizes without inventing precision", () => {
    expect(decimalPlacesFromTickSize(0)).toBeUndefined();
    expect(decimalPlacesFromTickSize(-0.01)).toBeUndefined();
    expect(decimalPlacesFromTickSize(Number.NaN)).toBeUndefined();
    expect(decimalPlacesFromTickSize("0.01")).toBeUndefined();
  });

  it("prefers nested tick metadata over digit fields and procedural symbol defaults", () => {
    expect(
      readVenuePricePrecision({
        pricePrecision: 2,
        metadata: { tickSize: 0.00001, pricePrecision: 4 },
      }),
    ).toEqual({ precision: 5, source: "tickSize" });

    expect(
      readVenuePricePrecision({
        pricePrecision: 2,
        metadata: { pricePrecision: 6 },
      }),
    ).toEqual({ precision: 6, source: "metadataPricePrecision" });

    expect(readVenuePricePrecision({ pricePrecision: 2 })).toBeNull();
    expect(
      readVenuePricePrecision(
        { pricePrecision: 7 },
        { includeSymbolPricePrecision: true },
      ),
    ).toEqual({ precision: 7, source: "symbolPricePrecision" });
  });

  it("never lets a lower-authority digit field override an exact tick size", () => {
    expect(
      preferVenuePricePrecision(
        { precision: 5, source: "tickSize" },
        { precision: 2, source: "symbolPricePrecision" },
      ),
    ).toEqual({ precision: 5, source: "tickSize" });
    expect(
      preferVenuePricePrecision(
        { precision: 2, source: "symbolPricePrecision" },
        { precision: 5, source: "tickSize" },
      ),
    ).toEqual({ precision: 5, source: "tickSize" });
  });

  it("keeps movement detection as a bounded last-resort heuristic", () => {
    expect(
      detectPricePrecision([
        { timestamp: 0, open: 0.000001, high: 0.00000101, low: 0.00000099, close: 0.000001 },
      ]),
    ).toBe(8);
    expect(
      detectPricePrecision([
        { timestamp: 0, open: 100, high: 101, low: 99, close: 100.5 },
      ]),
    ).toBeNull();
  });
});
