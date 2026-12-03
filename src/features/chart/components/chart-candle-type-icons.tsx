import { cn } from "@/lib/utils";

export type CandleTypeKey =
  | "candle_solid"
  | "candle_stroke"
  | "candle_up_stroke"
  | "candle_down_stroke"
  | "ohlc"
  | "area"
  | "line"
  | "line_with_markers"
  | "step_line"
  | "baseline"
  | "columns"
  | "high_low"
  | "hlc_bars"
  | "hlc_area"
  | "heikin_ashi"
  | "renko"
  | "line_break"
  | "kagi"
  | "point_figure";

type IconProps = { className?: string };

const up = "var(--chart-icon-up, #26a69a)";
const down = "var(--chart-icon-down, #ef5350)";
const wick = 1.15;
const bodyW = 2.75;

function IconFrame({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-4 shrink-0", className)}
      aria-hidden
    >
      {children}
    </svg>
  );
}

function Wick({ x, y1, y2, color }: { x: number; y1: number; y2: number; color: string }) {
  return <line x1={x} y1={y1} x2={x} y2={y2} stroke={color} strokeWidth={wick} strokeLinecap="round" />;
}

function Body({
  x,
  y,
  h,
  color,
  filled,
}: {
  x: number;
  y: number;
  h: number;
  color: string;
  filled: boolean;
}) {
  const cx = x - bodyW / 2;
  if (filled) {
    return <rect x={cx} y={y} width={bodyW} height={h} fill={color} />;
  }
  return (
    <rect
      x={cx}
      y={y}
      width={bodyW}
      height={h}
      fill="none"
      stroke={color}
      strokeWidth={1}
    />
  );
}

/** Filled Japanese candlesticks (default). */
function CandleSolidIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={1.5} y2={14.5} color={down} />
      <Body x={4.5} y={5.5} h={5.5} color={down} filled />
      <Wick x={11.5} y1={2} y2={13} color={up} />
      <Body x={11.5} y={4.5} h={6} color={up} filled />
    </IconFrame>
  );
}

/** Hollow bodies on both candles. */
function CandleStrokeIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={1.5} y2={14.5} color={down} />
      <Body x={4.5} y={5.5} h={5.5} color={down} filled={false} />
      <Wick x={11.5} y1={2} y2={13} color={up} />
      <Body x={11.5} y={4.5} h={6} color={up} filled={false} />
    </IconFrame>
  );
}

/** Up candle hollow, down candle filled. */
function CandleUpStrokeIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={1.5} y2={14.5} color={down} />
      <Body x={4.5} y={5.5} h={5.5} color={down} filled />
      <Wick x={11.5} y1={2} y2={13} color={up} />
      <Body x={11.5} y={4.5} h={6} color={up} filled={false} />
    </IconFrame>
  );
}

/** Down candle hollow, up candle filled. */
function CandleDownStrokeIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={1.5} y2={14.5} color={down} />
      <Body x={4.5} y={5.5} h={5.5} color={down} filled={false} />
      <Wick x={11.5} y1={2} y2={13} color={up} />
      <Body x={11.5} y={4.5} h={6} color={up} filled />
    </IconFrame>
  );
}

/** OHLC / bar chart style — vertical line with open tick left, close tick right. */
function OhlcIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={2} y2={14} color={down} />
      <line x1={2.5} y1={6.25} x2={4.5} y2={6.25} stroke={down} strokeWidth={wick} strokeLinecap="round" />
      <line x1={4.5} y1={10.25} x2={6.5} y2={10.25} stroke={down} strokeWidth={wick} strokeLinecap="round" />
      <Wick x={11.5} y1={2.5} y2={13.5} color={up} />
      <line x1={9.5} y1={5} x2={11.5} y2={5} stroke={up} strokeWidth={wick} strokeLinecap="round" />
      <line x1={11.5} y1={9.5} x2={13.5} y2={9.5} stroke={up} strokeWidth={wick} strokeLinecap="round" />
    </IconFrame>
  );
}

/** Area / mountain chart. */
function AreaIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <defs>
        <linearGradient id="chart-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={up} stopOpacity="0.45" />
          <stop offset="100%" stopColor={up} stopOpacity="0.05" />
        </linearGradient>
      </defs>
      <path
        d="M1 12.5 L3.5 9.5 L6.5 10.5 L9.5 6 L12.5 7.5 L15 5.5 L15 14 L1 14 Z"
        fill="url(#chart-area-grad)"
      />
      <path
        d="M1 12.5 L3.5 9.5 L6.5 10.5 L9.5 6 L12.5 7.5 L15 5.5"
        stroke={up}
        strokeWidth={1.2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </IconFrame>
  );
}

/** Close-price line. */
function LineIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path
        d="M1.5 11.5 L4.5 8 L7.5 9.5 L10.5 5 L14.5 6.5"
        stroke={up}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

/** Close-price line with a marker at every bar. */
function LineWithMarkersIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path
        d="M2 11.5 L5 8 L8 9.5 L11 5 L14 6.5"
        stroke={up}
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {[
        [2, 11.5],
        [5, 8],
        [8, 9.5],
        [11, 5],
        [14, 6.5],
      ].map(([cx, cy]) => (
        <circle key={`${cx}:${cy}`} cx={cx} cy={cy} r="1.25" fill={up} />
      ))}
    </IconFrame>
  );
}

/** Step line — horizontal holds with vertical transitions. */
function StepLineIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path
        d="M1.5 11 H5 V8 H8.5 V10 H12 V5.5 H14.5"
        stroke={up}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

/** Baseline chart with opposing fills above and below a reference level. */
function BaselineIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path d="M1.5 8 H14.5" stroke="var(--chart-icon-neutral, #76808F)" strokeWidth="1" strokeDasharray="2 1.5" />
      <path d="M2 8 L4.5 4.5 L7 6 L9 8 Z" fill={up} opacity="0.28" />
      <path d="M9 8 L11.5 11.5 L14 10 L14.5 8 Z" fill={down} opacity="0.28" />
      <path
        d="M2 8 L4.5 4.5 L7 6 L9 8 L11.5 11.5 L14 10 L14.5 8"
        stroke={up}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

/** Close-value columns rising from the bottom of the scale. */
function ColumnsIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <rect x="2" y="8" width="2.7" height="6.5" fill={up} />
      <rect x="6.65" y="5" width="2.7" height="9.5" fill={up} />
      <rect x="11.3" y="7" width="2.7" height="7.5" fill={down} />
    </IconFrame>
  );
}

/** High-low range columns. */
function HighLowIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <rect x="2.5" y="4" width="3" height="8" fill={down} opacity="0.85" />
      <rect x="10.5" y="2.5" width="3" height="10" fill={up} opacity="0.85" />
    </IconFrame>
  );
}

/** HLC bars — range with only a right-facing close tick. */
function HlcBarsIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={2} y2={14} color={down} />
      <line x1={4.5} y1={10.25} x2={7} y2={10.25} stroke={down} strokeWidth={wick} strokeLinecap="round" />
      <Wick x={11.5} y1={2.5} y2={13.5} color={up} />
      <line x1={11.5} y1={7.5} x2={14} y2={7.5} stroke={up} strokeWidth={wick} strokeLinecap="round" />
    </IconFrame>
  );
}

/** HLC area — high/low band with close line. */
function HlcAreaIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path d="M1.5 7 L5 4 L8 5.5 L11.5 3 L14.5 4.5 L14.5 10 L11.5 12.5 L8 11 L5 12.5 L1.5 10.5 Z" fill={up} opacity="0.18" />
      <path d="M1.5 7 L5 4 L8 5.5 L11.5 3 L14.5 4.5" stroke={up} strokeWidth="0.9" />
      <path d="M1.5 10.5 L5 12.5 L8 11 L11.5 12.5 L14.5 10" stroke={down} strokeWidth="0.9" />
      <path d="M1.5 8.8 L5 8.2 L8 8.7 L11.5 7.4 L14.5 7.8" stroke="var(--chart-icon-line, #1677FF)" strokeWidth="1.15" strokeLinecap="round" />
    </IconFrame>
  );
}

/** Heikin Ashi — smoothed filled bodies with even wicks. */
function HeikinAshiIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <Wick x={4.5} y1={2.5} y2={13.5} color={down} />
      <Body x={4.5} y={6} h={4.5} color={down} filled />
      <Wick x={11.5} y1={3} y2={12.5} color={up} />
      <Body x={11.5} y={5.5} h={4.5} color={up} filled />
    </IconFrame>
  );
}

/** Renko — staggered fixed-size bricks. */
function RenkoIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <rect x="1.5" y="9" width="4" height="4" rx="0.5" fill={down} />
      <rect x="6" y="6" width="4" height="4" rx="0.5" fill={up} />
      <rect x="10.5" y="3" width="4" height="4" rx="0.5" fill={up} />
    </IconFrame>
  );
}

/** Line Break — stepped continuation and reversal lines. */
function LineBreakIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <rect x="2" y="7" width="3" height="6" rx="0.5" fill={up} />
      <rect x="6.5" y="4" width="3" height="6" rx="0.5" fill={up} />
      <rect x="11" y="6" width="3" height="6" rx="0.5" fill={down} />
    </IconFrame>
  );
}

/** Kagi — stepped vertical reversal line. */
function KagiIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path
        d="M2 12.5 H5 V4.5 H8 V9.5 H11 V3.5 H14"
        stroke={up}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8 9.5 H11 V13.5 H14"
        stroke={down}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

/** Point and Figure — X and O columns. */
function PointFigureIcon({ className }: IconProps) {
  return (
    <IconFrame className={className}>
      <path d="M3 3.5 L7 7.5 M7 3.5 L3 7.5" stroke={up} strokeWidth="1.25" strokeLinecap="round" />
      <path d="M3 8.5 L7 12.5 M7 8.5 L3 12.5" stroke={up} strokeWidth="1.25" strokeLinecap="round" />
      <circle cx="11.5" cy="4.5" r="2" stroke={down} strokeWidth="1.25" />
      <circle cx="11.5" cy="10.5" r="2" stroke={down} strokeWidth="1.25" />
    </IconFrame>
  );
}

const ICONS: Record<CandleTypeKey, React.ComponentType<IconProps>> = {
  candle_solid: CandleSolidIcon,
  candle_stroke: CandleStrokeIcon,
  candle_up_stroke: CandleUpStrokeIcon,
  candle_down_stroke: CandleDownStrokeIcon,
  ohlc: OhlcIcon,
  area: AreaIcon,
  line: LineIcon,
  line_with_markers: LineWithMarkersIcon,
  step_line: StepLineIcon,
  baseline: BaselineIcon,
  columns: ColumnsIcon,
  high_low: HighLowIcon,
  hlc_bars: HlcBarsIcon,
  hlc_area: HlcAreaIcon,
  heikin_ashi: HeikinAshiIcon,
  renko: RenkoIcon,
  line_break: LineBreakIcon,
  kagi: KagiIcon,
  point_figure: PointFigureIcon,
};

export function CandleTypeIcon({
  type,
  className,
}: {
  type: string;
  className?: string;
}) {
  const Icon = ICONS[type as CandleTypeKey] ?? CandleSolidIcon;
  return <Icon className={className} />;
}

export const CANDLE_TYPE_KEYS = Object.keys(ICONS) as CandleTypeKey[];
