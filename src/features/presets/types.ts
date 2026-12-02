import type { OverlayMode } from "klinecharts";

export const PRESET_FORMAT = "tickharbor.presets" as const;
export const PRESET_FORMAT_VERSION = 1 as const;

export type PresetKind = "drawing" | "indicator";

export interface PresetBase {
  id: string;
  kind: PresetKind;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export type DrawingLineStyle = "solid" | "dashed";
export type DrawingFillStyle = "stroke" | "fill" | "stroke_fill";

/**
 * User-editable drawing style subset. Every field is optional so a preset can
 * override only the properties the user cares about; unspecified properties
 * keep the overlay template/default value when the preset is applied.
 */
export interface DrawingPresetStyle {
  lineColor?: string;
  lineWidth?: number;
  lineStyle?: DrawingLineStyle;
  fillColor?: string;
  fillStyle?: DrawingFillStyle;
  backgroundColor?: string;
  textColor?: string;
  textSize?: number;
  textFontFamily?: string;
  textWeight?: string | number;
  overlayMode?: OverlayMode;
}

export interface DrawingPreset extends PresetBase {
  kind: "drawing";
  style: DrawingPresetStyle;
}

/** JSON-safe subset of klinecharts' IndicatorStyle (deep partial). */
export type IndicatorPresetStyles = Record<string, unknown>;

export interface IndicatorPreset extends PresetBase {
  kind: "indicator";
  indicator: string;
  calcParams: number[];
  styles?: IndicatorPresetStyles;
}

export type ChartPreset = DrawingPreset | IndicatorPreset;

export interface PresetLibraryState {
  drawing: DrawingPreset[];
  indicator: IndicatorPreset[];
  activeDrawingPresetId: string | null;
}

export type NewDrawingPresetPayload = Pick<DrawingPreset, "name" | "style">;
export type NewIndicatorPresetPayload = Pick<
  IndicatorPreset,
  "name" | "indicator" | "calcParams" | "styles"
>;
export type NewPresetPayload =
  | ({ kind: "drawing" } & NewDrawingPresetPayload)
  | ({ kind: "indicator" } & NewIndicatorPresetPayload);
