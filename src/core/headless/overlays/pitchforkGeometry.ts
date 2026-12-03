export interface PitchforkPoint {
  x: number;
  y: number;
}

export interface PitchforkBounds {
  width: number;
  height: number;
}

/**
 * Origin definitions follow TradingView's Auto Pitchfork documentation:
 * - original: the first anchor itself;
 * - schiff: the first anchor's time coordinate and the midpoint price of
 *   anchors one and two;
 * - modifiedSchiff: the midpoint of anchors one and two on both axes.
 * Screen y is a linear transform of price, so midpoint y is midpoint price.
 */
export type PitchforkVariant = "original" | "schiff" | "modifiedSchiff";

export interface PitchforkSegment {
  kind: "median" | "inner" | "outer" | "handle";
  /** Offset ratio along the second→third anchor segment for tines. */
  ratio?: number;
  start: PitchforkPoint;
  end: PitchforkPoint;
}

export const PITCHFORK_TINE_RATIOS = [0, 0.382, 0.618, 1] as const;

function isFinitePoint(point: PitchforkPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function midpoint(
  a: PitchforkPoint,
  b: PitchforkPoint,
): PitchforkPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function interpolatePoint(
  a: PitchforkPoint,
  b: PitchforkPoint,
  ratio: number,
): PitchforkPoint {
  return {
    x: a.x + (b.x - a.x) * ratio,
    y: a.y + (b.y - a.y) * ratio,
  };
}

export function pitchforkMedianOrigin(
  a: PitchforkPoint,
  b: PitchforkPoint,
  variant: PitchforkVariant,
): PitchforkPoint {
  switch (variant) {
    case "schiff":
      return { x: a.x, y: (a.y + b.y) / 2 };
    case "modifiedSchiff":
      return midpoint(a, b);
    case "original":
      return { ...a };
  }
}

/**
 * Clip the ray `origin + t * direction`, t >= 0, to a rectangle whose top-left
 * corner is (0, 0). Returns the visible portion in ray order, or null when the
 * ray is degenerate or never intersects the rectangle.
 */
export function clipRayToBounds(
  origin: PitchforkPoint,
  direction: PitchforkPoint,
  bounds: PitchforkBounds,
): { start: PitchforkPoint; end: PitchforkPoint } | null {
  if (
    !isFinitePoint(origin) ||
    !isFinitePoint(direction) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width < 0 ||
    bounds.height < 0 ||
    (direction.x === 0 && direction.y === 0)
  ) {
    return null;
  }

  let tMin = 0;
  let tMax = Number.POSITIVE_INFINITY;

  const applyAxis = (
    start: number,
    delta: number,
    minimum: number,
    maximum: number,
  ): boolean => {
    if (delta === 0) return start >= minimum && start <= maximum;
    const first = (minimum - start) / delta;
    const second = (maximum - start) / delta;
    const low = Math.min(first, second);
    const high = Math.max(first, second);
    tMin = Math.max(tMin, low);
    tMax = Math.min(tMax, high);
    return tMin <= tMax;
  };

  if (!applyAxis(origin.x, direction.x, 0, bounds.width)) return null;
  if (!applyAxis(origin.y, direction.y, 0, bounds.height)) return null;
  if (!Number.isFinite(tMax)) {
    // An entirely vertical/horizontal ray still has one finite slab; the other
    // axis supplies tMax. This guard only rejects pathological non-finite input.
    return null;
  }
  if (tMax < tMin) return null;

  return {
    start: {
      x: origin.x + direction.x * tMin,
      y: origin.y + direction.y * tMin,
    },
    end: {
      x: origin.x + direction.x * tMax,
      y: origin.y + direction.y * tMax,
    },
  };
}

/** Clip a finite segment (rather than a ray) to the same top-left rectangle. */
export function clipSegmentToBounds(
  start: PitchforkPoint,
  end: PitchforkPoint,
  bounds: PitchforkBounds,
): { start: PitchforkPoint; end: PitchforkPoint } | null {
  const direction = { x: end.x - start.x, y: end.y - start.y };
  if (!isFinitePoint(start) || !isFinitePoint(end)) return null;
  if (direction.x === 0 && direction.y === 0) {
    return start.x >= 0 &&
      start.x <= bounds.width &&
      start.y >= 0 &&
      start.y <= bounds.height
      ? { start: { ...start }, end: { ...end } }
      : null;
  }

  let tMin = 0;
  let tMax = 1;
  const applyAxis = (
    origin: number,
    delta: number,
    minimum: number,
    maximum: number,
  ): boolean => {
    if (delta === 0) return origin >= minimum && origin <= maximum;
    const first = (minimum - origin) / delta;
    const second = (maximum - origin) / delta;
    tMin = Math.max(tMin, Math.min(first, second));
    tMax = Math.min(tMax, Math.max(first, second));
    return tMin <= tMax;
  };

  if (!applyAxis(start.x, direction.x, 0, bounds.width)) return null;
  if (!applyAxis(start.y, direction.y, 0, bounds.height)) return null;
  if (tMax < tMin) return null;

  return {
    start: {
      x: start.x + direction.x * tMin,
      y: start.y + direction.y * tMin,
    },
    end: {
      x: start.x + direction.x * tMax,
      y: start.y + direction.y * tMax,
    },
  };
}

/**
 * Calculate the clipped render segments of an Andrews/Schiff pitchfork.
 *
 * The median starts at the variant-dependent origin and passes through the
 * midpoint of anchors B and C. Tines are parallel rays anchored on the B→C
 * segment. Ratios 0 and 1 are the outer tines; 0.382/0.618 are the common
 * inner trigger lines. All arithmetic is in chart pane pixels; because both
 * axes are linear/categorical transforms of the persisted data points, these
 * pixel-space midpoints remain correct across zoom, scroll and restore.
 */
export function computePitchforkSegments(
  a: PitchforkPoint,
  b: PitchforkPoint,
  c: PitchforkPoint,
  bounds: PitchforkBounds,
  variant: PitchforkVariant = "original",
  ratios: readonly number[] = PITCHFORK_TINE_RATIOS,
): PitchforkSegment[] {
  if (![a, b, c].every(isFinitePoint)) return [];
  const origin = pitchforkMedianOrigin(a, b, variant);
  const medianTarget = midpoint(b, c);
  const direction = {
    x: medianTarget.x - origin.x,
    y: medianTarget.y - origin.y,
  };
  if (direction.x === 0 && direction.y === 0) return [];

  const segments: PitchforkSegment[] = [];

  if (variant !== "original") {
    const handle = clipSegmentToBounds(a, origin, bounds);
    if (handle) segments.push({ kind: "handle", ...handle });
  }

  const median = clipRayToBounds(origin, direction, bounds);
  if (median) segments.push({ kind: "median", ratio: 0.5, ...median });

  for (const ratio of ratios) {
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) continue;
    const anchor = interpolatePoint(b, c, ratio);
    const clipped = clipRayToBounds(anchor, direction, bounds);
    if (!clipped) continue;
    segments.push({
      kind: ratio === 0 || ratio === 1 ? "outer" : "inner",
      ratio,
      ...clipped,
    });
  }

  return segments;
}
