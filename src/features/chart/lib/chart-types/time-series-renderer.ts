import type { BarSpace, KLineData } from "@/core/klinechart";
import type { CompareRule, TimeSeriesChartTypeKey } from "@/core/headless";

export interface TimeSeriesRenderColors {
  line: string;
  up: string;
  down: string;
  neutral: string;
  baseline: string;
  high: string;
  low: string;
  close: string;
}

export const DEFAULT_TIME_SERIES_RENDER_COLORS: TimeSeriesRenderColors = {
  line: "#1677FF",
  up: "#2DC08E",
  down: "#F92855",
  neutral: "#76808F",
  baseline: "#76808F",
  high: "#2DC08E",
  low: "#F92855",
  close: "#1677FF",
};

export interface TimeSeriesRenderViewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TimeSeriesRenderPoint {
  x: number;
  y: number;
  index: number;
}

export type TimeSeriesRenderPrimitive =
  | {
      kind: "polyline";
      points: Array<Pick<TimeSeriesRenderPoint, "x" | "y">>;
      color: string;
      lineWidth: number;
    }
  | {
      kind: "segments";
      segments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
      color: string;
      lineWidth: number;
    }
  | {
      kind: "polygon";
      points: Array<Pick<TimeSeriesRenderPoint, "x" | "y">>;
      fill: string;
    }
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
      stroke?: string;
    }
  | {
      kind: "circle";
      x: number;
      y: number;
      radius: number;
      fill: string;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      color: string;
      align: CanvasTextAlign;
      baseline: CanvasTextBaseline;
      size: number;
    };

export interface TimeSeriesRenderPlan {
  type: TimeSeriesChartTypeKey;
  primitives: TimeSeriesRenderPrimitive[];
  baselineY?: number;
}

export interface BuildTimeSeriesRenderPlanInput {
  type: TimeSeriesChartTypeKey;
  bars: readonly KLineData[];
  /** Visible index range in chart coordinates; the end is exclusive. */
  visibleFrom: number;
  visibleToExclusive: number;
  xForIndex: (index: number) => number;
  yForValue: (value: number) => number;
  viewport: TimeSeriesRenderViewport;
  barSpace: Pick<BarSpace, "bar" | "halfBar" | "gapBar" | "halfGapBar">;
  colors?: Partial<TimeSeriesRenderColors>;
  compareRule?: CompareRule;
  pricePrecision?: number;
  /** Percent of pane height, where 0 is the bottom and 100 the top. */
  baselineLevelPercent?: number;
}

const DEFAULT_BASELINE_LEVEL_PERCENT = 50;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function colorsWithDefaults(
  colors: Partial<TimeSeriesRenderColors> | undefined,
): TimeSeriesRenderColors {
  return { ...DEFAULT_TIME_SERIES_RENDER_COLORS, ...colors };
}

function normalizeVisibleBounds(
  length: number,
  visibleFrom: number,
  visibleToExclusive: number,
): { from: number; toExclusive: number } {
  let from = finite(visibleFrom) ? Math.floor(visibleFrom) : 0;
  let toExclusive = finite(visibleToExclusive) ? Math.ceil(visibleToExclusive) : length;
  from = Math.min(Math.max(from, 0), length);
  toExclusive = Math.min(Math.max(toExclusive, 0), length);
  if (toExclusive < from) toExclusive = from;
  return { from, toExclusive };
}

/**
 * Continuous line families include one off-screen neighbour on each side. This
 * keeps the segment crossing the viewport edge geometrically correct instead
 * of restarting the line at the first fully visible bar.
 */
function continuousBounds(length: number, from: number, toExclusive: number) {
  return {
    from: Math.max(0, from - 1),
    toExclusive: Math.min(length, toExclusive + 1),
  };
}

function seriesPoints(
  input: BuildTimeSeriesRenderPlanInput,
  valueForBar: (bar: KLineData) => number,
  from: number,
  toExclusive: number,
): TimeSeriesRenderPoint[] {
  const points: TimeSeriesRenderPoint[] = [];
  for (let index = from; index < toExclusive; index += 1) {
    const bar = input.bars[index];
    if (!bar) continue;
    const value = valueForBar(bar);
    if (!finite(value)) continue;
    const x = input.xForIndex(index);
    const y = input.yForValue(value);
    if (finite(x) && finite(y)) points.push({ x, y, index });
  }
  return points;
}

function drawableLinePoints(
  points: TimeSeriesRenderPoint[],
  input: BuildTimeSeriesRenderPlanInput,
): Array<Pick<TimeSeriesRenderPoint, "x" | "y">> {
  if (points.length === 0) return [];
  if (points.length > 1) return points.map(({ x, y }) => ({ x, y }));
  const halfBar = Math.max(1, input.barSpace.halfBar || input.barSpace.bar / 2 || 1);
  const point = points[0];
  return [
    { x: point.x - halfBar, y: point.y },
    { x: point.x + halfBar, y: point.y },
  ];
}

function pushPolyline(
  primitives: TimeSeriesRenderPrimitive[],
  points: TimeSeriesRenderPoint[],
  input: BuildTimeSeriesRenderPlanInput,
  color: string,
  lineWidth = 2,
): void {
  const drawable = drawableLinePoints(points, input);
  if (drawable.length > 1) primitives.push({ kind: "polyline", points: drawable, color, lineWidth });
}

function stepPoints(points: TimeSeriesRenderPoint[]): Array<Pick<TimeSeriesRenderPoint, "x" | "y">> {
  if (points.length === 0) return [];
  if (points.length === 1) return points;
  const output: Array<Pick<TimeSeriesRenderPoint, "x" | "y">> = [
    { x: points[0].x, y: points[0].y },
  ];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    // TradingView's WithSteps geometry: hold the previous value horizontally
    // to the new bar center, then make the vertical transition at that center.
    output.push({ x: current.x, y: previous.y });
    output.push({ x: current.x, y: current.y });
  }
  return output;
}

function directionColor(
  current: KLineData,
  previous: KLineData | undefined,
  compareRule: CompareRule,
  colors: TimeSeriesRenderColors,
): string {
  const reference =
    compareRule === "current_open" ? current.open : (previous?.close ?? current.close);
  if (!finite(reference) || current.close === reference) return colors.neutral;
  return current.close > reference ? colors.up : colors.down;
}

function columnWidth(input: BuildTimeSeriesRenderPlanInput): number {
  return Math.max(1, Math.floor(input.barSpace.gapBar * 0.82));
}

export function colorWithAlpha(color: string, alpha: number): string {
  const normalized = color.trim();
  const hex = normalized.startsWith("#") ? normalized.slice(1) : normalized;
  const expanded =
    hex.length === 3
      ? hex.split("").map((character) => character + character).join("")
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) return color;
  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function formatPrice(value: number, precision: number): string {
  const safePrecision = Math.min(Math.max(Math.trunc(precision), 0), 12);
  return value.toFixed(safePrecision);
}

type BaselineRegion = "above" | "below" | "on";

function baselineSide(y: number, baselineY: number): -1 | 0 | 1 {
  if (y < baselineY) return -1;
  if (y > baselineY) return 1;
  return 0;
}

function regionForSide(side: -1 | 0 | 1): BaselineRegion {
  if (side < 0) return "above";
  if (side > 0) return "below";
  return "on";
}

function splitBaselineSegment(
  first: TimeSeriesRenderPoint,
  second: TimeSeriesRenderPoint,
  baselineY: number,
): Array<{ region: BaselineRegion; points: Array<Pick<TimeSeriesRenderPoint, "x" | "y">> }> {
  const firstSide = baselineSide(first.y, baselineY);
  const secondSide = baselineSide(second.y, baselineY);
  if (firstSide !== 0 && secondSide !== 0 && firstSide !== secondSide) {
    const ratio = (baselineY - first.y) / (second.y - first.y);
    const intersection = {
      x: first.x + (second.x - first.x) * ratio,
      y: baselineY,
    };
    return [
      {
        region: regionForSide(firstSide),
        points: [
          { x: first.x, y: first.y },
          intersection,
        ],
      },
      {
        region: regionForSide(secondSide),
        points: [
          intersection,
          { x: second.x, y: second.y },
        ],
      },
    ];
  }

  const side = firstSide !== 0 ? firstSide : secondSide;
  return [
    {
      region: regionForSide(side),
      points: [
        { x: first.x, y: first.y },
        { x: second.x, y: second.y },
      ],
    },
  ];
}

function appendBaselinePlan(
  primitives: TimeSeriesRenderPrimitive[],
  points: TimeSeriesRenderPoint[],
  input: BuildTimeSeriesRenderPlanInput,
  colors: TimeSeriesRenderColors,
  baselineY: number,
): void {
  if (points.length === 0) return;

  if (points.length === 1) {
    const halfBar = Math.max(1, input.barSpace.halfBar || input.barSpace.bar / 2 || 1);
    const point = points[0];
    points = [
      { ...point, x: point.x - halfBar },
      { ...point, x: point.x + halfBar },
    ];
  }

  const fills: TimeSeriesRenderPrimitive[] = [];
  const lines: TimeSeriesRenderPrimitive[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const pieces = splitBaselineSegment(points[index - 1], points[index], baselineY);
    for (const piece of pieces) {
      const color =
        piece.region === "above"
          ? colors.up
          : piece.region === "below"
            ? colors.down
            : colors.neutral;
      if (piece.region !== "on") {
        fills.push({
          kind: "polygon",
          fill: colorWithAlpha(color, piece.region === "above" ? 0.18 : 0.16),
          points: [
            { x: piece.points[0].x, y: baselineY },
            ...piece.points,
            { x: piece.points[piece.points.length - 1].x, y: baselineY },
          ],
        });
      }
      lines.push({ kind: "polyline", points: piece.points, color, lineWidth: 2 });
    }
  }

  primitives.push(...fills);
  primitives.push({
    kind: "segments",
    segments: [
      {
        x1: input.viewport.left,
        y1: baselineY,
        x2: input.viewport.left + input.viewport.width,
        y2: baselineY,
      },
    ],
    color: colorWithAlpha(colors.baseline, 0.75),
    lineWidth: 1,
  });
  primitives.push(...lines);
}

function appendColumnsPlan(
  primitives: TimeSeriesRenderPrimitive[],
  input: BuildTimeSeriesRenderPlanInput,
  colors: TimeSeriesRenderColors,
  from: number,
  toExclusive: number,
): void {
  const width = columnWidth(input);
  const bottom = input.viewport.top + input.viewport.height;
  const compareRule = input.compareRule ?? "current_open";
  for (let index = from; index < toExclusive; index += 1) {
    const bar = input.bars[index];
    if (!bar || !finite(bar.close)) continue;
    const x = input.xForIndex(index);
    const closeY = input.yForValue(bar.close);
    if (!finite(x) || !finite(closeY)) continue;
    const y = Math.min(closeY, bottom);
    const height = Math.max(1, Math.abs(bottom - closeY));
    primitives.push({
      kind: "rect",
      x: x - width / 2,
      y,
      width,
      height,
      fill: directionColor(bar, input.bars[index - 1], compareRule, colors),
    });
  }
}

function appendHighLowPlan(
  primitives: TimeSeriesRenderPrimitive[],
  input: BuildTimeSeriesRenderPlanInput,
  colors: TimeSeriesRenderColors,
  from: number,
  toExclusive: number,
): void {
  const width = columnWidth(input);
  const compareRule = input.compareRule ?? "current_open";
  const precision = finite(input.pricePrecision) ? input.pricePrecision : 2;
  const showLabels = input.barSpace.gapBar >= 18;
  for (let index = from; index < toExclusive; index += 1) {
    const bar = input.bars[index];
    if (!bar || !finite(bar.high) || !finite(bar.low)) continue;
    const x = input.xForIndex(index);
    const highY = input.yForValue(bar.high);
    const lowY = input.yForValue(bar.low);
    if (!finite(x) || !finite(highY) || !finite(lowY)) continue;
    const top = Math.min(highY, lowY);
    const height = Math.max(1, Math.abs(lowY - highY));
    const color = directionColor(bar, input.bars[index - 1], compareRule, colors);
    primitives.push({
      kind: "rect",
      x: x - width / 2,
      y: top,
      width,
      height,
      fill: colorWithAlpha(color, 0.82),
      stroke: color,
    });
    if (showLabels) {
      primitives.push(
        {
          kind: "text",
          x,
          y: highY - 4,
          text: formatPrice(bar.high, precision),
          color: colors.neutral,
          align: "center",
          baseline: "bottom",
          size: 10,
        },
        {
          kind: "text",
          x,
          y: lowY + 4,
          text: formatPrice(bar.low, precision),
          color: colors.neutral,
          align: "center",
          baseline: "top",
          size: 10,
        },
      );
    }
  }
}

function appendHlcBarsPlan(
  primitives: TimeSeriesRenderPrimitive[],
  input: BuildTimeSeriesRenderPlanInput,
  colors: TimeSeriesRenderColors,
  from: number,
  toExclusive: number,
): void {
  const compareRule = input.compareRule ?? "current_open";
  const tickWidth = Math.max(2, Math.floor(input.barSpace.halfGapBar));
  const segmentsByColor = new Map<string, Array<{ x1: number; y1: number; x2: number; y2: number }>>();
  for (let index = from; index < toExclusive; index += 1) {
    const bar = input.bars[index];
    if (!bar || !finite(bar.high) || !finite(bar.low) || !finite(bar.close)) continue;
    const x = input.xForIndex(index);
    const highY = input.yForValue(bar.high);
    const lowY = input.yForValue(bar.low);
    const closeY = input.yForValue(bar.close);
    if (!finite(x) || !finite(highY) || !finite(lowY) || !finite(closeY)) continue;
    const color = directionColor(bar, input.bars[index - 1], compareRule, colors);
    const segments = segmentsByColor.get(color) ?? [];
    segments.push(
      { x1: x, y1: highY, x2: x, y2: lowY },
      { x1: x, y1: closeY, x2: x + tickWidth, y2: closeY },
    );
    segmentsByColor.set(color, segments);
  }
  for (const [color, segments] of segmentsByColor) {
    primitives.push({ kind: "segments", segments, color, lineWidth: 1.5 });
  }
}

function appendHlcAreaPlan(
  primitives: TimeSeriesRenderPrimitive[],
  input: BuildTimeSeriesRenderPlanInput,
  colors: TimeSeriesRenderColors,
  from: number,
  toExclusive: number,
): void {
  const highs: TimeSeriesRenderPoint[] = [];
  const lows: TimeSeriesRenderPoint[] = [];
  const closes: TimeSeriesRenderPoint[] = [];
  for (let index = from; index < toExclusive; index += 1) {
    const bar = input.bars[index];
    if (!bar || !finite(bar.high) || !finite(bar.low) || !finite(bar.close)) continue;
    const x = input.xForIndex(index);
    const highY = input.yForValue(bar.high);
    const lowY = input.yForValue(bar.low);
    const closeY = input.yForValue(bar.close);
    if (!finite(x) || !finite(highY) || !finite(lowY) || !finite(closeY)) continue;
    highs.push({ x, y: highY, index });
    lows.push({ x, y: lowY, index });
    closes.push({ x, y: closeY, index });
  }
  if (highs.length !== lows.length || highs.length !== closes.length || highs.length === 0) return;

  if (highs.length > 1) {
    primitives.push(
      {
        kind: "polygon",
        fill: colorWithAlpha(colors.high, 0.14),
        points: [...highs, ...[...closes].reverse()],
      },
      {
        kind: "polygon",
        fill: colorWithAlpha(colors.low, 0.14),
        points: [...closes, ...[...lows].reverse()],
      },
    );
  }
  pushPolyline(primitives, highs, input, colors.high, 1.25);
  pushPolyline(primitives, lows, input, colors.low, 1.25);
  pushPolyline(primitives, closes, input, colors.close, 2);
}

/** Build a resolution-independent primitive plan for a TradingView-like time-series rendering. */
export function buildTimeSeriesRenderPlan(
  input: BuildTimeSeriesRenderPlanInput,
): TimeSeriesRenderPlan {
  const colors = colorsWithDefaults(input.colors);
  const primitives: TimeSeriesRenderPrimitive[] = [];
  const bounds = normalizeVisibleBounds(
    input.bars.length,
    input.visibleFrom,
    input.visibleToExclusive,
  );
  const continuous = continuousBounds(input.bars.length, bounds.from, bounds.toExclusive);

  switch (input.type) {
    case "line": {
      const points = seriesPoints(input, (bar) => bar.close, continuous.from, continuous.toExclusive);
      pushPolyline(primitives, points, input, colors.line, 2);
      break;
    }
    case "line_with_markers": {
      const points = seriesPoints(input, (bar) => bar.close, continuous.from, continuous.toExclusive);
      pushPolyline(primitives, points, input, colors.line, 2);
      for (const point of seriesPoints(input, (bar) => bar.close, bounds.from, bounds.toExclusive)) {
        primitives.push({ kind: "circle", x: point.x, y: point.y, radius: 2.5, fill: colors.line });
      }
      break;
    }
    case "step_line": {
      const points = seriesPoints(input, (bar) => bar.close, continuous.from, continuous.toExclusive);
      const stepped = stepPoints(points);
      if (stepped.length === 1) {
        pushPolyline(primitives, points, input, colors.line, 2);
      } else if (stepped.length > 1) {
        primitives.push({ kind: "polyline", points: stepped, color: colors.line, lineWidth: 2 });
      }
      break;
    }
    case "baseline": {
      const level = input.baselineLevelPercent ?? DEFAULT_BASELINE_LEVEL_PERCENT;
      if (!finite(level) || level < 0 || level > 100) {
        throw new RangeError("baseline level must be a finite percentage from 0 through 100");
      }
      const baselineY =
        input.viewport.top + input.viewport.height * (1 - level / 100);
      const points = seriesPoints(input, (bar) => bar.close, continuous.from, continuous.toExclusive);
      appendBaselinePlan(primitives, points, input, colors, baselineY);
      return { type: input.type, primitives, baselineY };
    }
    case "columns": {
      appendColumnsPlan(primitives, input, colors, bounds.from, bounds.toExclusive);
      break;
    }
    case "high_low": {
      appendHighLowPlan(primitives, input, colors, bounds.from, bounds.toExclusive);
      break;
    }
    case "hlc_bars": {
      appendHlcBarsPlan(primitives, input, colors, bounds.from, bounds.toExclusive);
      break;
    }
    case "hlc_area": {
      appendHlcAreaPlan(primitives, input, colors, continuous.from, continuous.toExclusive);
      break;
    }
  }

  return { type: input.type, primitives };
}

/** Execute a primitive plan on a canvas. The caller owns clipping and save/restore. */
export function drawTimeSeriesRenderPlan(
  ctx: CanvasRenderingContext2D,
  plan: TimeSeriesRenderPlan,
): void {
  for (const primitive of plan.primitives) {
    switch (primitive.kind) {
      case "polyline": {
        if (primitive.points.length < 2) break;
        ctx.beginPath();
        ctx.moveTo(primitive.points[0].x, primitive.points[0].y);
        for (const point of primitive.points.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.strokeStyle = primitive.color;
        ctx.lineWidth = primitive.lineWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        break;
      }
      case "segments": {
        ctx.beginPath();
        for (const segment of primitive.segments) {
          ctx.moveTo(segment.x1, segment.y1);
          ctx.lineTo(segment.x2, segment.y2);
        }
        ctx.strokeStyle = primitive.color;
        ctx.lineWidth = primitive.lineWidth;
        ctx.lineCap = "butt";
        ctx.stroke();
        break;
      }
      case "polygon": {
        if (primitive.points.length < 3) break;
        ctx.beginPath();
        ctx.moveTo(primitive.points[0].x, primitive.points[0].y);
        for (const point of primitive.points.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        ctx.fillStyle = primitive.fill;
        ctx.fill();
        break;
      }
      case "rect": {
        ctx.fillStyle = primitive.fill;
        ctx.fillRect(primitive.x, primitive.y, primitive.width, primitive.height);
        if (primitive.stroke) {
          ctx.strokeStyle = primitive.stroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(primitive.x, primitive.y, primitive.width, primitive.height);
        }
        break;
      }
      case "circle": {
        ctx.beginPath();
        ctx.arc(primitive.x, primitive.y, primitive.radius, 0, Math.PI * 2);
        ctx.fillStyle = primitive.fill;
        ctx.fill();
        break;
      }
      case "text": {
        ctx.font = `${primitive.size}px Helvetica Neue, Arial, sans-serif`;
        ctx.textAlign = primitive.align;
        ctx.textBaseline = primitive.baseline;
        ctx.fillStyle = primitive.color;
        ctx.fillText(primitive.text, primitive.x, primitive.y);
        break;
      }
    }
  }
}
