import { describe, expect, it } from "vitest";
import { decodeYahooPricing } from "./yahoo-live";

function varint(value: number): number[] {
  const out: number[] = [];
  let remaining = value;
  while (remaining > 0x7f) {
    out.push((remaining & 0x7f) | 0x80);
    remaining = Math.floor(remaining / 128);
  }
  out.push(remaining);
  return out;
}

function key(field: number, wire: number): number[] {
  return varint((field << 3) | wire);
}

function stringField(field: number, value: string): number[] {
  const bytes = [...new TextEncoder().encode(value)];
  return [...key(field, 2), ...varint(bytes.length), ...bytes];
}

function floatField(field: number, value: number): number[] {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setFloat32(0, value, true);
  return [...key(field, 5), ...new Uint8Array(buffer)];
}

function zigzag(value: number): number {
  return value * 2;
}

describe("decodeYahooPricing", () => {
  it("decodes the PricingData fields used by the live Yahoo stream", () => {
    const bytes = new Uint8Array([
      ...stringField(1, "AAPL"),
      ...floatField(2, 231.47),
      ...key(3, 0),
      ...varint(zigzag(1_767_000_123_456)),
      ...key(7, 0),
      ...varint(1),
      ...floatField(8, 1.25),
    ]);
    const decoded = decodeYahooPricing(bytes) as Record<string, unknown>;
    expect(decoded.s).toBe("AAPL");
    expect(decoded.p).toBeCloseTo(231.47, 2);
    expect(decoded.t).toBe(1_767_000_123_456);
    expect(decoded.m).toBe(1);
    expect(decoded.cp).toBeCloseTo(1.25, 2);
  });
});
