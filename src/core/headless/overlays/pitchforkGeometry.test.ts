import { describe, expect, it } from "vitest";
import {
  clipRayToBounds,
  clipSegmentToBounds,
  computePitchforkSegments,
  pitchforkMedianOrigin,
  type PitchforkPoint,
} from "./pitchforkGeometry";

function expectPointClose(
  actual: PitchforkPoint,
  x: number,
  y: number,
  precision = 10,
) {
  expect(actual.x).toBeCloseTo(x, precision);
  expect(actual.y).toBeCloseTo(y, precision);
}

describe("pitchfork geometry", () => {
  it("clips forward rays to the visible pane in ray order", () => {
    expect(
      clipRayToBounds({ x: 10, y: 10 }, { x: 10, y: 0 }, { width: 100, height: 50 }),
    ).toEqual({ start: { x: 10, y: 10 }, end: { x: 100, y: 10 } });

    const vertical = clipRayToBounds(
      { x: 10, y: 60 },
      { x: 0, y: -10 },
      { width: 100, height: 50 },
    );
    expect(vertical).toEqual({ start: { x: 10, y: 50 }, end: { x: 10, y: 0 } });

    expect(
      clipRayToBounds({ x: -5, y: 10 }, { x: -1, y: 0 }, { width: 100, height: 50 }),
    ).toBeNull();
    expect(
      clipRayToBounds({ x: 10, y: 10 }, { x: 0, y: 0 }, { width: 100, height: 50 }),
    ).toBeNull();
  });

  it("clips finite handle segments without extending them", () => {
    expect(
      clipSegmentToBounds({ x: -10, y: 10 }, { x: 20, y: 10 }, { width: 100, height: 50 }),
    ).toEqual({ start: { x: 0, y: 10 }, end: { x: 20, y: 10 } });
    expect(
      clipSegmentToBounds({ x: -10, y: 60 }, { x: -1, y: 60 }, { width: 100, height: 50 }),
    ).toBeNull();
  });

  it("computes exact Andrews median, inner and outer tine segments", () => {
    const segments = computePitchforkSegments(
      { x: 20, y: 100 },
      { x: 100, y: 40 },
      { x: 140, y: 100 },
      { width: 240, height: 160 },
      "original",
    );

    expect(segments.map((segment) => segment.kind)).toEqual([
      "median",
      "outer",
      "inner",
      "inner",
      "outer",
    ]);

    const median = segments[0];
    expectPointClose(median.start, 20, 100);
    expectPointClose(median.end, 240, 34);

    const lowerOuter = segments.find((segment) => segment.ratio === 0)!;
    expectPointClose(lowerOuter.start, 100, 40);
    expectPointClose(lowerOuter.end, 100 + 100 * (4 / 3), 0);

    const upperOuter = segments.find((segment) => segment.ratio === 1)!;
    expectPointClose(upperOuter.start, 140, 100);
    expectPointClose(upperOuter.end, 240, 70);

    const firstInner = segments.find((segment) => segment.ratio === 0.382)!;
    expectPointClose(firstInner.start, 115.28, 62.92);
    expectPointClose(firstInner.end, 240, 25.504);

    const secondInner = segments.find((segment) => segment.ratio === 0.618)!;
    expectPointClose(secondInner.start, 124.72, 77.08);
    expectPointClose(secondInner.end, 240, 42.496);
  });

  it("uses the documented Schiff and modified-Schiff median origins", () => {
    const a = { x: 20, y: 100 };
    const b = { x: 100, y: 40 };
    expect(pitchforkMedianOrigin(a, b, "original")).toEqual(a);
    expect(pitchforkMedianOrigin(a, b, "schiff")).toEqual({ x: 20, y: 70 });
    expect(pitchforkMedianOrigin(a, b, "modifiedSchiff")).toEqual({ x: 60, y: 70 });
  });

  it("adds a clipped handle only for shifted origins", () => {
    const c = { x: 140, y: 100 };
    const bounds = { width: 240, height: 160 };
    const schiff = computePitchforkSegments(
      { x: 20, y: 100 },
      { x: 100, y: 40 },
      c,
      bounds,
      "schiff",
    );
    expect(schiff[0]).toMatchObject({
      kind: "handle",
      start: { x: 20, y: 100 },
      end: { x: 20, y: 70 },
    });

    const original = computePitchforkSegments(
      { x: 20, y: 100 },
      { x: 100, y: 40 },
      c,
      bounds,
      "original",
    );
    expect(original.some((segment) => segment.kind === "handle")).toBe(false);
  });

  it("rejects degenerate and non-finite constructions instead of emitting NaN geometry", () => {
    expect(
      computePitchforkSegments(
        { x: 100, y: 50 },
        { x: 80, y: 40 },
        { x: 120, y: 60 },
        { width: 240, height: 160 },
      ),
    ).toEqual([]);
    expect(
      computePitchforkSegments(
        { x: Number.NaN, y: 50 },
        { x: 80, y: 40 },
        { x: 120, y: 60 },
        { width: 240, height: 160 },
      ),
    ).toEqual([]);
  });
});
