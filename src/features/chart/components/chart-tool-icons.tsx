import type { FC, SVGProps } from "react";

export type ChartToolIconProps = SVGProps<SVGSVGElement>;

/** Chart Cursor: Crosshair (+) */
export const ChartCrosshairIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
    <line x1="12" y1="3" x2="12" y2="8.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="12" y1="15.5" x2="12" y2="21" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="3" y1="12" x2="8.5" y2="12" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="15.5" y1="12" x2="21" y2="12" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Chart Cursor: Dot */
export const ChartDotCursorIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <circle cx="12" cy="12" r="3.5" />
  </svg>
);

/** Chart Cursor: Arrow */
export const ChartArrowCursorIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" {...props}>
    <path d="M7 4.5l11.5 5.5-5.5 2-2 5.5z" />
  </svg>
);

/** Chart Trend Line: Diagonal line with anchor nodes */
export const ChartTrendLineIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="5.5" cy="18.5" r="2.25" fill="currentColor" stroke="none" />
    <circle cx="18.5" cy="5.5" r="2.25" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Ray Line: Ray extending with arrow / endpoint */
export const ChartRayLineIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="5" y1="19" x2="19" y2="5" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="5" cy="19" r="2.25" fill="currentColor" stroke="none" />
    <path d="M19 5l-5 1m5-1l-1 5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Chart Horizontal Line */
export const ChartHorizontalLineIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="3" y1="12" x2="21" y2="12" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.25" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Vertical Line */
export const ChartVerticalLineIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="12" y1="3" x2="12" y2="21" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.25" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Parallel Channel */
export const ChartParallelChannelIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="4" y1="16" x2="18" y2="4" strokeWidth="1.75" strokeLinecap="round" />
    <line x1="6" y1="20" x2="20" y2="8" strokeWidth="1.75" strokeLinecap="round" />
    <line x1="5" y1="18" x2="19" y2="6" strokeWidth="1" strokeDasharray="2 2" strokeLinecap="round" />
    <circle cx="4" cy="16" r="2" fill="currentColor" stroke="none" />
    <circle cx="18" cy="4" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Fibonacci Retracement */
export const ChartFibRetracementIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="3" y1="4.5" x2="21" y2="4.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="3" y1="9.5" x2="21" y2="9.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="3" y1="14.5" x2="21" y2="14.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="3" y1="19.5" x2="21" y2="19.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="6" y1="19.5" x2="18" y2="4.5" strokeWidth="1.25" strokeDasharray="2 2" strokeLinecap="round" />
    <circle cx="6" cy="19.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="18" cy="4.5" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Gann Box */
export const ChartGannBoxIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="4" y="4" width="16" height="16" rx="1.5" strokeWidth="1.5" />
    <line x1="4" y1="4" x2="20" y2="20" strokeWidth="1.2" strokeDasharray="2 2" />
    <line x1="4" y1="20" x2="20" y2="4" strokeWidth="1.2" strokeDasharray="2 2" />
    <circle cx="4" cy="4" r="1.75" fill="currentColor" stroke="none" />
    <circle cx="20" cy="20" r="1.75" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Geometric Shapes: Rectangle with corner handles */
export const ChartRectangleIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="4.5" y="6.5" width="15" height="11" rx="1.5" strokeWidth="1.75" />
    <circle cx="4.5" cy="6.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="6.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="17.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="17.5" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Circle Shape */
export const ChartCircleIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <circle cx="12" cy="12" r="7.5" strokeWidth="1.75" />
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="12" r="2" fill="currentColor" stroke="none" />
    <line x1="12" y1="12" x2="19.5" y2="12" strokeWidth="1.25" strokeDasharray="1.5 1.5" />
  </svg>
);

/** Chart Triangle Shape */
export const ChartTriangleIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <polygon points="12,5 20,18.5 4,18.5" strokeWidth="1.75" strokeLinejoin="round" />
    <circle cx="12" cy="5" r="2" fill="currentColor" stroke="none" />
    <circle cx="20" cy="18.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="4" cy="18.5" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Brush / Drawing Pencil */
export const ChartBrushIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path
      d="M17.5 4.5l2 2a1.5 1.5 0 0 1 0 2.1l-9.1 9.1a1 1 0 0 1-.4.25l-4.5 1.3 1.3-4.5a1 1 0 0 1 .25-.4l9.1-9.1a1.5 1.5 0 0 1 2.1 0z"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M4 21c1.5-.5 3-1.5 4.5-.5" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Chart Harmonic / Wave Pattern (XABCD) */
export const ChartWavesIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <polyline
      points="4,18 8,7 12,15 16,6 20,18"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="4" cy="18" r="1.75" fill="currentColor" stroke="none" />
    <circle cx="8" cy="7" r="1.75" fill="currentColor" stroke="none" />
    <circle cx="12" cy="15" r="1.75" fill="currentColor" stroke="none" />
    <circle cx="16" cy="6" r="1.75" fill="currentColor" stroke="none" />
    <circle cx="20" cy="18" r="1.75" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Long Position Tool (Green TP top, Red SL bottom, Entry divider) */
export const ChartLongPositionIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    {/* Target area (profit - green) */}
    <rect x="4" y="5" width="16" height="6.5" rx="1.5" fill="#22c55e" fillOpacity="0.28" stroke="#22c55e" strokeWidth="1.5" />
    {/* Stoploss area (loss - red) */}
    <rect x="4" y="12.5" width="16" height="6.5" rx="1.5" fill="#ef4444" fillOpacity="0.28" stroke="#ef4444" strokeWidth="1.5" />
    {/* Entry center line */}
    <line x1="2" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

/** Chart Short Position Tool (Red SL top, Green TP bottom, Entry divider) */
export const ChartShortPositionIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    {/* Stoploss area (loss - red) */}
    <rect x="4" y="5" width="16" height="6.5" rx="1.5" fill="#ef4444" fillOpacity="0.28" stroke="#ef4444" strokeWidth="1.5" />
    {/* Target area (profit - green) */}
    <rect x="4" y="12.5" width="16" height="6.5" rx="1.5" fill="#22c55e" fillOpacity="0.28" stroke="#22c55e" strokeWidth="1.5" />
    {/* Entry center line */}
    <line x1="2" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

/** Chart Volume Profile (FRVP / VPVR) with POC Red line */
export const ChartVolumeProfileIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="4" y="5" width="8" height="2" fill="currentColor" stroke="none" opacity="0.6" />
    <rect x="4" y="8" width="13" height="2" fill="currentColor" stroke="none" opacity="0.6" />
    <rect x="4" y="11" width="16" height="2" fill="#ef4444" stroke="none" />
    <line x1="3" y1="12" x2="21" y2="12" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="4" y="14" width="11" height="2" fill="currentColor" stroke="none" opacity="0.6" />
    <rect x="4" y="17" width="6" height="2" fill="currentColor" stroke="none" opacity="0.6" />
  </svg>
);

/** Chart Measure / Ruler */
export const ChartMeasureIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path
      d="M5.5 19.5L19.5 5.5l2 2-14 14z"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
    <line x1="9" y1="13" x2="11" y2="15" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="12" y1="10" x2="15" y2="13" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="15" y1="7" x2="17" y2="9" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Anchored text: type glyph with a time/price anchor */
export const ChartAnchoredTextIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path d="M7 6h10M12 6v10" strokeWidth="1.75" strokeLinecap="round" />
    <line x1="5" y1="19" x2="19" y2="19" strokeWidth="1.25" strokeDasharray="2 2" strokeLinecap="round" />
    <circle cx="12" cy="19" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Anchored note bubble */
export const ChartNoteIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="7" y="4.5" width="12" height="10" rx="2" strokeWidth="1.75" />
    <line x1="9.5" y1="8" x2="16.5" y2="8" strokeWidth="1.4" strokeLinecap="round" />
    <line x1="9.5" y1="11" x2="14.5" y2="11" strokeWidth="1.4" strokeLinecap="round" />
    <line x1="5" y1="19" x2="8" y2="14" strokeWidth="1.4" strokeLinecap="round" />
    <circle cx="5" cy="19" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/** Callout bubble with target leader */
export const ChartCalloutIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path d="M8 5h9a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-6l-4 3.5V15H8a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z" strokeWidth="1.65" strokeLinejoin="round" />
    <line x1="4" y1="20" x2="8" y2="15" strokeWidth="1.35" strokeLinecap="round" />
    <circle cx="4" cy="20" r="1.9" fill="currentColor" stroke="none" />
  </svg>
);

/** Andrews pitchfork: median and parallel tines */
export const ChartPitchforkIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="4" y1="19" x2="20" y2="6" strokeWidth="1.7" strokeLinecap="round" />
    <line x1="7" y1="20.5" x2="21" y2="8.5" strokeWidth="1.35" strokeLinecap="round" />
    <line x1="3" y1="15.5" x2="18" y2="3.5" strokeWidth="1.35" strokeLinecap="round" />
    <circle cx="4" cy="19" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="13" cy="7" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18" cy="14" r="1.6" fill="currentColor" stroke="none" />
  </svg>
);

/** Fibonacci time zones: accelerating vertical projections */
export const ChartFibTimeZoneIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <line x1="4" y1="4" x2="4" y2="20" strokeWidth="1.6" strokeLinecap="round" />
    <line x1="8" y1="4" x2="8" y2="20" strokeWidth="1.35" strokeLinecap="round" />
    <line x1="11" y1="4" x2="11" y2="20" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="15" y1="4" x2="15" y2="20" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="20" y1="4" x2="20" y2="20" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="4" y1="18" x2="8" y2="18" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

/** Chart Magnet Mode */
export const ChartMagnetIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path
      d="M6 5v7a6 6 0 0 0 12 0V5h-3.5v7a2.5 2.5 0 0 1-5 0V5H6z"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <line x1="6" y1="8" x2="9.5" y2="8" strokeWidth="1.5" />
    <line x1="14.5" y1="8" x2="18" y2="8" strokeWidth="1.5" />
  </svg>
);

/** Chart Padlock (Locked) */
export const ChartLockIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" strokeWidth="1.75" />
    <path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="12" cy="15" r="1.5" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Padlock (Unlocked) */
export const ChartUnlockIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" strokeWidth="1.75" />
    <path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0" strokeWidth="1.75" strokeLinecap="round" />
    <circle cx="12" cy="15" r="1.5" fill="currentColor" stroke="none" />
  </svg>
);

/** Chart Eye (Visible) */
export const ChartEyeIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path
      d="M3 12s3.5-6.5 9-6.5S21 12 21 12s-3.5 6.5-9 6.5S3 12 3 12z"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="2.75" strokeWidth="1.75" />
  </svg>
);

/** Chart Eye (Hidden / EyeOff) */
export const ChartEyeOffIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path d="M3 3l18 18" strokeWidth="1.75" strokeLinecap="round" />
    <path
      d="M10.5 10.5a3 3 0 0 0 4.2 4.2M9.4 6C10.2 5.7 11.1 5.5 12 5.5c5.5 0 9 6.5 9 6.5s-1.2 2.2-3.1 3.8M5.8 8.6C4.1 10.3 3 12 3 12s3.5 6.5 9 6.5c1.6 0 3-.4 4.3-1"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Chart Trash / Remove All */
export const ChartTrashIcon: FC<ChartToolIconProps> = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...props}>
    <path d="M4.5 7h15" strokeWidth="1.75" strokeLinecap="round" />
    <path d="M9 7V4.5a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5V7" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6.5 7l1 12.5a2 2 0 0 0 2 1.5h5a2 2 0 0 0 2-1.5l1-12.5" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    <line x1="10" y1="11" x2="10" y2="16.5" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="14" y1="11" x2="14" y2="16.5" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Signature Chart bottom-right popover trigger micro triangle */
export const ChartFlyoutArrow: FC<ChartToolIconProps> = (props) => (
  <svg
    viewBox="0 0 5 5"
    fill="currentColor"
    className="absolute bottom-1 right-1 size-1.5 opacity-60 pointer-events-none"
    {...props}
  >
    <polygon points="5,0 5,5 0,5" />
  </svg>
);

/** Helper to look up the exact Chart icon for any drawing tool */
export function getChartToolIcon(toolName: string): FC<ChartToolIconProps> {
  switch (toolName) {
    // Single line
    case "straightLine":
    case "segment":
      return ChartTrendLineIcon;
    case "rayLine":
    case "arrow":
      return ChartRayLineIcon;
    case "horizontalStraightLine":
    case "horizontalRayLine":
    case "horizontalSegment":
    case "priceLine":
      return ChartHorizontalLineIcon;
    case "verticalStraightLine":
    case "verticalRayLine":
    case "verticalSegment":
      return ChartVerticalLineIcon;

    // More line / channels
    case "parallelChannel":
    case "priceChannelLine":
    case "parallelStraightLine":
    case "ray":
      return ChartParallelChannelIcon;
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
      return ChartPitchforkIcon;

    // Fibonacci & Gann
    case "fibRetracement":
    case "fibonacciLine":
    case "fibonacciSegment":
    case "fibonacciExtension":
    case "fibonacciSpeedResistanceFan":
    case "fibonacciCircle":
    case "fibonacciSpiral":
    case "gannFan":
      return ChartFibRetracementIcon;
    case "fibonacciTimeZone":
      return ChartFibTimeZoneIcon;
    case "gannBox":
      return ChartGannBoxIcon;

    // Shapes
    case "rect":
    case "parallelogram":
      return ChartRectangleIcon;
    case "circle":
      return ChartCircleIcon;
    case "triangle":
      return ChartTriangleIcon;

    // Waves
    case "xabcd":
    case "abcd":
    case "threeWaves":
    case "fiveWaves":
    case "eightWaves":
    case "anyWaves":
    case "elliottWave":
      return ChartWavesIcon;

    // Positions
    case "longPosition":
      return ChartLongPositionIcon;
    case "shortPosition":
      return ChartShortPositionIcon;

    // Annotations & Measure
    case "anchoredText":
      return ChartAnchoredTextIcon;
    case "note":
      return ChartNoteIcon;
    case "callout":
      return ChartCalloutIcon;
    case "brush":
      return ChartBrushIcon;
    case "measure":
      return ChartMeasureIcon;
    case "fixedRangeVolumeProfile":
      return ChartVolumeProfileIcon;

    default:
      return ChartTrendLineIcon;
  }
}

/** Map category keys to default Chart icons */
export const CHART_TOOL_CATEGORY_ICONS: Record<string, FC<ChartToolIconProps>> = {
  singleLine: ChartTrendLineIcon,
  moreLine: ChartParallelChannelIcon,
  polygon: ChartRectangleIcon,
  fibonacci: ChartFibRetracementIcon,
  wave: ChartWavesIcon,
  measure: ChartMeasureIcon,
  position: ChartLongPositionIcon,
  annotation: ChartAnchoredTextIcon,
};
