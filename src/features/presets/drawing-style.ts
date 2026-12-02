import type { DeepPartial, OverlayMode, OverlayStyle } from "klinecharts";
import type { DrawingPresetStyle } from "./types";

export interface DrawingTemplate {
  styles?: DeepPartial<OverlayStyle>;
  mode?: OverlayMode;
}

function compact<T extends Record<string, unknown>>(object: T): Partial<T> | undefined {
  const entries = Object.entries(object).filter(([, value]) => value !== undefined);
  return entries.length > 0 ? Object.fromEntries(entries) as Partial<T> : undefined;
}

/** Map the normalized public preset shape onto klinecharts' nested overlay style object. */
export function drawingStyleToOverlayPatch(style: DrawingPresetStyle): DeepPartial<OverlayStyle> {
  const line = compact({
    color: style.lineColor,
    size: style.lineWidth,
    style: style.lineStyle,
  });
  const fill = compact({
    color: style.fillColor,
    style: style.fillStyle,
    borderColor: style.lineColor,
    borderSize: style.lineWidth,
    borderStyle: style.lineStyle,
  });
  const text = compact({
    color: style.textColor,
    size: style.textSize,
    family: style.textFontFamily,
    weight: style.textWeight,
    backgroundColor: style.backgroundColor,
    borderColor: style.lineColor,
    borderSize: style.lineWidth,
    borderStyle: style.lineStyle,
    style: style.fillStyle,
  });

  const patch: Record<string, unknown> = {};
  if (line) {
    patch.line = line;
    patch.arc = { ...line };
  }
  if (fill) {
    patch.polygon = { ...fill };
    patch.circle = { ...fill };
    patch.rect = { ...fill };
  }
  if (text) patch.text = text;
  return patch as DeepPartial<OverlayStyle>;
}

/** Build the template object consumed by useDrawingTools. */
export function drawingStyleToTemplate(style: DrawingPresetStyle): DrawingTemplate {
  const styles = drawingStyleToOverlayPatch(style);
  return {
    ...(Object.keys(styles).length > 0 ? { styles } : {}),
    ...(style.overlayMode ? { mode: style.overlayMode } : {}),
  };
}

function objectAt(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringAt(object: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = object?.[key];
  return typeof value === "string" && value ? value : undefined;
}

function numberAt(object: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = object?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function firstString(objects: (Record<string, unknown> | undefined)[], key: string): string | undefined {
  for (const object of objects) {
    const value = stringAt(object, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

function firstNumber(objects: (Record<string, unknown> | undefined)[], key: string): number | undefined {
  for (const object of objects) {
    const value = numberAt(object, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Extract the supported preset subset from a live overlay. CanvasGradient and
 * other non-JSON values are deliberately ignored because presets must remain
 * exportable/importable JSON.
 */
export function extractDrawingStyleFromOverlay(
  overlay: { styles?: unknown; mode?: unknown } | null | undefined,
): DrawingPresetStyle {
  const styles = objectAt(overlay?.styles) ?? {};
  const line = objectAt(styles.line);
  const arc = objectAt(styles.arc);
  const polygon = objectAt(styles.polygon);
  const circle = objectAt(styles.circle);
  const rect = objectAt(styles.rect);
  const text = objectAt(styles.text);
  const fills = [polygon, circle, rect];
  const output: DrawingPresetStyle = {};

  const lineColor = firstString([line, arc], "color") ?? firstString(fills, "borderColor");
  if (lineColor) output.lineColor = lineColor;
  const lineWidth = firstNumber([line, arc], "size") ?? firstNumber(fills, "borderSize");
  if (lineWidth !== undefined) output.lineWidth = lineWidth;
  const lineStyle = firstString([line, arc], "style") ?? firstString(fills, "borderStyle");
  if (lineStyle === "solid" || lineStyle === "dashed") output.lineStyle = lineStyle;

  const fillColor = firstString(fills, "color");
  if (fillColor) output.fillColor = fillColor;
  const fillStyle = firstString(fills, "style");
  if (fillStyle === "stroke" || fillStyle === "fill" || fillStyle === "stroke_fill") {
    output.fillStyle = fillStyle;
  }

  const textColor = stringAt(text, "color");
  if (textColor) output.textColor = textColor;
  const textSize = numberAt(text, "size");
  if (textSize !== undefined) output.textSize = textSize;
  const textFontFamily = stringAt(text, "family");
  if (textFontFamily) output.textFontFamily = textFontFamily;
  const textWeight = text?.weight;
  if (typeof textWeight === "string" || typeof textWeight === "number") output.textWeight = textWeight;
  const backgroundColor = stringAt(text, "backgroundColor");
  if (backgroundColor) output.backgroundColor = backgroundColor;

  if (overlay?.mode === "normal" || overlay?.mode === "weak_magnet" || overlay?.mode === "strong_magnet") {
    output.overlayMode = overlay.mode;
  }
  return output;
}
