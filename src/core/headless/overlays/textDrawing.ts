import type { Chart, Overlay, OverlayEvent, TextAttrs } from "klinecharts";
import {
  cloneOverlayDataValue,
  recordOverlayExtendDataPatch,
} from "./overlayEditUndo";

export const DEFAULT_TEXT_DRAWING_TEXT = "Text";
export const MAX_TEXT_DRAWING_LENGTH = 1_000;

export interface TextDrawingExtendData {
  text: string;
  /** Object-tree labels and future per-drawing settings must remain serializable. */
  [key: string]: unknown;
}

export interface TextDrawingFontInput {
  size: number;
  weight: string | number;
  family?: string;
  paddingLeft: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
}

export interface TextDrawingAnchor {
  x: number;
  y: number;
  align: "left" | "center" | "right";
  baseline: "top" | "middle" | "bottom";
}

export interface TextDrawingBlock {
  lines: string[];
  /** Widest measured glyph run, excluding padding. */
  textWidth: number;
  /** Uniform box width, including horizontal padding. */
  width: number;
  /** Height of one line box, including vertical padding. */
  lineHeight: number;
  /** Total block height. */
  height: number;
}

export interface TextDrawingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_TEXT_DRAWING_FONT: TextDrawingFontInput = {
  size: 12,
  weight: "normal",
  family: undefined,
  paddingLeft: 0,
  paddingTop: 0,
  paddingRight: 0,
  paddingBottom: 0,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Normalize user-entered annotation text into a JSON-safe, bounded string.
 * CRLF is canonicalized, outer whitespace is removed, empty input falls back
 * to a visible default, and interior blank lines are preserved as blank rows.
 */
export function normalizeTextDrawingText(
  value: unknown,
  fallback: string = DEFAULT_TEXT_DRAWING_TEXT,
): string {
  if (typeof value !== "string") return fallback;
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) return fallback;
  return normalized.slice(0, MAX_TEXT_DRAWING_LENGTH);
}

export function createTextDrawingExtendData(
  text: unknown = DEFAULT_TEXT_DRAWING_TEXT,
): TextDrawingExtendData {
  return { text: normalizeTextDrawingText(text) };
}

/** Validate the part of extendData owned by text drawings. */
export function isTextDrawingExtendData(
  value: unknown,
): value is TextDrawingExtendData {
  return (
    isPlainObject(value) &&
    typeof value.text === "string" &&
    normalizeTextDrawingText(value.text, "").length > 0
  );
}

/**
 * Resolve text from current/legacy extendData shapes without throwing. Plain
 * strings are accepted for compatibility with hand-edited pre-migration
 * layouts; new overlays always write the object form so other serializable
 * metadata can coexist with the text.
 */
export function resolveTextDrawingText(
  extendData: unknown,
  fallback: string = DEFAULT_TEXT_DRAWING_TEXT,
): string {
  if (typeof extendData === "string") {
    return normalizeTextDrawingText(extendData, fallback);
  }
  if (isPlainObject(extendData)) {
    return normalizeTextDrawingText(extendData.text, fallback);
  }
  return fallback;
}

/** Return a copy of extendData with normalized replacement text. */
export function writeTextDrawingText(
  extendData: unknown,
  nextText: unknown,
): TextDrawingExtendData {
  const base = isPlainObject(extendData) ? { ...extendData } : {};
  return {
    ...base,
    text: normalizeTextDrawingText(
      nextText,
      resolveTextDrawingText(extendData),
    ),
  };
}

function finitePositive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function finiteNonNegative(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

/**
 * Read the effective font/padding values from an overlay's merged style bag.
 * klinecharts merges overlay template styles before calling createPointFigures,
 * so user presets are reflected here as well.
 */
export function resolveTextDrawingFontInput(overlay: {
  styles?: unknown;
}): TextDrawingFontInput {
  const styles = isPlainObject(overlay.styles) ? overlay.styles : {};
  const text = isPlainObject(styles.text) ? styles.text : {};
  return {
    size: finitePositive(text.size, DEFAULT_TEXT_DRAWING_FONT.size),
    weight:
      typeof text.weight === "string" || typeof text.weight === "number"
        ? text.weight
        : DEFAULT_TEXT_DRAWING_FONT.weight,
    family:
      typeof text.family === "string" && text.family.length > 0
        ? text.family
        : undefined,
    paddingLeft: finiteNonNegative(
      text.paddingLeft,
      DEFAULT_TEXT_DRAWING_FONT.paddingLeft,
    ),
    paddingTop: finiteNonNegative(
      text.paddingTop,
      DEFAULT_TEXT_DRAWING_FONT.paddingTop,
    ),
    paddingRight: finiteNonNegative(
      text.paddingRight,
      DEFAULT_TEXT_DRAWING_FONT.paddingRight,
    ),
    paddingBottom: finiteNonNegative(
      text.paddingBottom,
      DEFAULT_TEXT_DRAWING_FONT.paddingBottom,
    ),
  };
}

export type TextMeasure = (
  text: string,
  size: number,
  weight: string | number,
  family?: string,
) => number;

/** Estimate used when canvas measurement is unavailable (SSR/tests). */
export function estimateTextDrawingWidth(
  text: string,
  size: number,
): number {
  return Math.ceil(text.length * size * 0.6);
}

let sharedMeasureContext: CanvasRenderingContext2D | null | undefined;

/**
 * Canvas-backed measurement matching klinecharts' font construction while
 * staying SSR-safe. The deterministic fallback is intentionally conservative;
 * browser rendering normally uses the exact canvas measure path.
 */
export const defaultTextDrawingMeasure: TextMeasure = (
  text,
  size,
  weight,
  family,
) => {
  try {
    if (typeof document !== "undefined") {
      if (sharedMeasureContext === undefined) {
        sharedMeasureContext = document
          .createElement("canvas")
          .getContext("2d");
      }
      if (sharedMeasureContext) {
        sharedMeasureContext.font = `${weight ?? "normal"} ${size}px ${
          family ?? "Helvetica Neue"
        }`;
        const measured = Math.round(sharedMeasureContext.measureText(text).width);
        if (Number.isFinite(measured) && measured >= 0) return measured;
      }
    }
  } catch {
    // Fall through to the deterministic estimate.
  }
  return estimateTextDrawingWidth(text, size);
};

export function measureTextDrawingLine(
  text: string,
  font: TextDrawingFontInput,
): number {
  return defaultTextDrawingMeasure(text, font.size, font.weight, font.family);
}

/** Measure normalized multi-line text using the same font metrics as klinecharts. */
export function measureTextDrawingBlock(
  value: unknown,
  font: TextDrawingFontInput = DEFAULT_TEXT_DRAWING_FONT,
  measure: TextMeasure = defaultTextDrawingMeasure,
): TextDrawingBlock {
  const normalized = normalizeTextDrawingText(value);
  // Canvas fillText cannot draw newlines. Blank logical rows are rendered as
  // a single space so their padded hit/background box remains visible.
  const lines = normalized.split("\n").map((line) => (line.length === 0 ? " " : line));
  const textWidth = Math.max(
    ...lines.map((line) => measure(line, font.size, font.weight, font.family)),
  );
  const width = Math.ceil(textWidth + font.paddingLeft + font.paddingRight);
  const lineHeight = Math.ceil(font.size + font.paddingTop + font.paddingBottom);
  return {
    lines,
    textWidth,
    width,
    lineHeight,
    height: lineHeight * lines.length,
  };
}

/** Resolve the top-left rectangle for a block anchored in screen space. */
export function anchoredTextDrawingRect(
  anchor: TextDrawingAnchor,
  width: number,
  height: number,
): TextDrawingRect {
  let x = anchor.x;
  if (anchor.align === "center") x -= width / 2;
  if (anchor.align === "right") x -= width;

  let y = anchor.y;
  if (anchor.baseline === "middle") y -= height / 2;
  if (anchor.baseline === "bottom") y -= height;

  return { x, y, width, height };
}

/**
 * Convert a measured block into klinecharts text attrs. Every logical line is
 * a uniform-width TextAttrs entry, which is deliberate: klinecharts' built-in
 * text hit test uses the same width/height calculation, so selection and drag
 * hit areas match the rendered bubble instead of being approximate.
 */
export function layoutMeasuredTextDrawingBlock(
  block: TextDrawingBlock,
  anchor: TextDrawingAnchor,
  font: TextDrawingFontInput = DEFAULT_TEXT_DRAWING_FONT,
): TextAttrs[] {
  const rect = anchoredTextDrawingRect(anchor, block.width, block.height);
  return block.lines.map((line, index) => ({
    x: rect.x,
    y: rect.y + block.lineHeight * index,
    text: line,
    width: block.width,
    height: block.lineHeight,
    align: "left",
    baseline: "top",
  }));
}

export function layoutTextDrawingBlock(
  value: unknown,
  anchor: TextDrawingAnchor,
  font: TextDrawingFontInput = DEFAULT_TEXT_DRAWING_FONT,
  measure?: TextMeasure,
): { block: TextDrawingBlock; rect: TextDrawingRect; attrs: TextAttrs[] } {
  const block = measureTextDrawingBlock(value, font, measure);
  const rect = anchoredTextDrawingRect(anchor, block.width, block.height);
  return {
    block,
    rect,
    attrs: layoutMeasuredTextDrawingBlock(block, anchor, font),
  };
}

/** Corner placement helper for a note bubble offset diagonally from its anchor. */
export function computeNoteBubblePlacement(
  anchor: { x: number; y: number },
  block: { width: number; height: number },
  bounds: { width: number; height: number },
  gap = 8,
): TextDrawingAnchor {
  const placeRight =
    anchor.x + gap + block.width <= bounds.width || anchor.x - gap - block.width < 0;
  const placeUp =
    anchor.y - gap - block.height >= 0 || anchor.y + gap + block.height > bounds.height;
  return {
    x: placeRight ? anchor.x + gap : anchor.x - gap,
    y: placeUp ? anchor.y - gap : anchor.y + gap,
    align: placeRight ? "left" : "right",
    baseline: placeUp ? "bottom" : "top",
  };
}

/**
 * Intersect the target→bubble-center ray with the rectangular bubble edge.
 * Returns null when the target is inside the bubble (no visible leader).
 */
export function computeCalloutLeaderEnd(
  target: { x: number; y: number },
  center: { x: number; y: number },
  block: { width: number; height: number },
): { x: number; y: number } | null {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const halfWidth = block.width / 2;
  const halfHeight = block.height / 2;
  if (Math.abs(dx) <= halfWidth && Math.abs(dy) <= halfHeight) return null;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;

  const xScale = dx === 0 ? Number.POSITIVE_INFINITY : halfWidth / Math.abs(dx);
  const yScale = dy === 0 ? Number.POSITIVE_INFINITY : halfHeight / Math.abs(dy);
  const scale = Math.min(xScale, yScale);
  if (!Number.isFinite(scale)) {
    return {
      x: center.x + (dx === 0 ? 0 : Math.sign(dx) * halfWidth),
      y: center.y + (dy === 0 ? 0 : Math.sign(dy) * halfHeight),
    };
  }
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

/**
 * Replace an overlay's text through klinecharts' public override API. The
 * whole extendData object remains JSON-serializable and unrelated metadata is
 * preserved. Returns false for invalid/no-op edits and for chart rejection.
 */
export function applyTextDrawingTextEdit(
  chart: Pick<Chart, "overrideOverlay">,
  overlay: Pick<Overlay<unknown>, "id" | "extendData">,
  nextText: unknown,
): boolean {
  const current = resolveTextDrawingText(overlay.extendData);
  const next = normalizeTextDrawingText(nextText, current);
  if (next === current) return false;
  const before = cloneOverlayDataValue(overlay.extendData);
  const extendData = writeTextDrawingText(overlay.extendData, next);
  const applied = chart.overrideOverlay({
    id: overlay.id,
    extendData,
  });
  if (applied) {
    recordOverlayExtendDataPatch(chart as Chart, {
      id: overlay.id,
      before,
      after: extendData,
    });
  }
  return applied;
}

interface ActiveTextEditor {
  overlayId: string;
  close: (commit: boolean) => void;
}

let activeTextEditor: ActiveTextEditor | null = null;

/** Close an active editor, normally because its overlay was removed. */
export function closeTextDrawingEditor(
  overlayId?: string,
  commit = false,
): void {
  if (!activeTextEditor) return;
  if (overlayId !== undefined && activeTextEditor.overlayId !== overlayId) return;
  activeTextEditor.close(commit);
}

function clampEditorPosition(value: number, maximum: number): number {
  if (!Number.isFinite(value)) return 8;
  return Math.min(Math.max(8, value), Math.max(8, maximum));
}

/**
 * Open a small dependency-free inline textarea at the chart click position.
 * The overlay package is headless and cannot mount React UI; fixed-position
 * DOM editing is still real editing (not a placeholder), uses no unlocalized
 * visible copy, keeps multi-line text, and commits through the undo-aware
 * override path above.
 */
function openTextDrawingEditor(event: OverlayEvent<unknown>): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  closeTextDrawingEditor(undefined, true);

  const current = resolveTextDrawingText(event.overlay.extendData);
  const textarea = document.createElement("textarea");
  textarea.value = current;
  textarea.maxLength = MAX_TEXT_DRAWING_LENGTH;
  textarea.rows = 4;
  textarea.setAttribute("aria-label", "Drawing text");
  textarea.spellcheck = true;

  const width = Math.min(
    320,
    Math.max(180, Math.ceil(current.length * 7.2) + 32),
  );
  const height = 96;
  const paneDom =
    event.chart.getDom(event.overlay.paneId, "main") ??
    event.chart.getDom(event.overlay.paneId) ??
    event.chart.getDom();
  const rect = paneDom?.getBoundingClientRect();
  const clickX = rect ? rect.left + (event.x ?? 0) : 8;
  const clickY = rect ? rect.top + (event.y ?? 0) : 8;
  const left = clampEditorPosition(clickX + 8, window.innerWidth - width - 8);
  const top = clampEditorPosition(clickY + 8, window.innerHeight - height - 8);

  Object.assign(textarea.style, {
    position: "fixed",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    minHeight: `${height}px`,
    zIndex: "10000",
    resize: "both",
    overflow: "auto",
    boxSizing: "border-box",
    padding: "8px",
    border: "1px solid var(--border, #7588a3)",
    borderRadius: "6px",
    outline: "none",
    background: "var(--popover, #1e222d)",
    color: "var(--popover-foreground, #f0f3fa)",
    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.35)",
    font: "12px/1.45 Helvetica Neue, Arial, sans-serif",
  } satisfies Partial<CSSStyleDeclaration>);

  let closed = false;
  const close = (commit: boolean) => {
    if (closed) return;
    closed = true;
    if (activeTextEditor?.overlayId === event.overlay.id) {
      activeTextEditor = null;
    }
    textarea.remove();
    if (commit) {
      applyTextDrawingTextEdit(
        event.chart,
        event.overlay,
        textarea.value,
      );
    }
  };

  textarea.addEventListener("keydown", (keyboardEvent) => {
    // Chart/window hotkeys (Delete, Ctrl+Z, drawing shortcuts, …) must not
    // fire while the user is editing text. The editor itself still receives
    // every normal key because propagation is stopped, not prevented.
    keyboardEvent.stopPropagation();
    if (keyboardEvent.key === "Escape") {
      keyboardEvent.preventDefault();
      close(false);
      return;
    }
    if (
      keyboardEvent.key === "Enter" &&
      !keyboardEvent.shiftKey &&
      !keyboardEvent.altKey
    ) {
      keyboardEvent.preventDefault();
      close(true);
    }
  });
  textarea.addEventListener("blur", () => close(true));
  textarea.addEventListener("pointerdown", (pointerEvent) => {
    pointerEvent.stopPropagation();
  });

  document.body.appendChild(textarea);
  activeTextEditor = { overlayId: event.overlay.id, close };
  textarea.focus();
  textarea.select();
}

/**
 * Double-click editing entry point shared by all text drawing templates.
 * Cancelling with Escape is a no-op; committing writes through the normal
 * chart override path, so undo/redo, persistence and layout serialization all
 * observe the same extendData update.
 */
export function handleTextDrawingDoubleClick(
  event: OverlayEvent<unknown>,
): void {
  event.preventDefault?.();
  openTextDrawingEditor(event);
}
