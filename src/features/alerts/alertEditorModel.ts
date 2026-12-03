import type {
  Alert,
  AlertChannel,
  AlertCondition,
  AlertFrequency,
  AlertEvaluationGranularity,
  AlertTarget,
  AlertComparison,
} from "@/core/headless/provider/featureTypes";
import {
  isAlertChannelCondition,
  validateAlertSpec,
  MAX_ALERT_LOOKBACK_BARS,
} from "@/core/headless/provider/featureTypes";

export type AlertEditorTargetKind =
  | "price"
  | "indicator"
  | "drawing"
  | "percent_move"
  | "volume";

export type AlertEditorComparisonKind = "fixed" | "indicator";

export interface AlertDraft {
  targetKind: AlertEditorTargetKind;
  threshold: string;
  condition: AlertCondition;
  comparisonKind: AlertEditorComparisonKind;
  comparisonIndicatorId: string;
  comparisonFigureKey: string;
  channelLower: string;
  channelUpper: string;
  indicatorId: string;
  figureKey: string;
  drawingOverlayId: string;
  candleSource: "live" | "completed";
  lookbackBars: string;
  frequency: AlertFrequency;
  evaluation: AlertEvaluationGranularity;
  /** `datetime-local` input value; empty means open-ended. */
  expiresAtLocal: string;
  enabled: boolean;
  message: string;
}

export interface BuiltAlertSpec {
  price: number;
  condition: AlertCondition;
  target: AlertTarget;
  comparison?: AlertComparison;
  channel?: AlertChannel;
  message?: string;
  frequency: AlertFrequency;
  evaluation: AlertEvaluationGranularity;
  expiresAt: number | null;
  enabled: boolean;
}

export type BuildAlertSpecResult =
  | { ok: true; spec: BuiltAlertSpec }
  | { ok: false; errors: string[] };

export type AlertTemplateId =
  | "price_breakout"
  | "price_breakdown"
  | "rsi_overbought"
  | "rsi_oversold"
  | "macd_cross";

export interface AlertTemplateIndicatorOption {
  id: string;
  figures: readonly string[];
}

function templateIndicator(
  indicators: readonly AlertTemplateIndicatorOption[],
  matcher: RegExp,
): AlertTemplateIndicatorOption | undefined {
  return indicators.find((indicator) => matcher.test(indicator.id.toLowerCase())) ?? indicators[0];
}

function preferredFigure(
  indicator: AlertTemplateIndicatorOption | undefined,
  preferred: string,
): string {
  if (!indicator) return "";
  return indicator.figures.includes(preferred) ? preferred : indicator.figures[0] ?? "";
}

/**
 * Apply a local preset to a draft without submitting it. Templates deliberately
 * keep the user in the editor so every generated value remains inspectable and
 * no hidden/server-side alert behavior is implied.
 */
export function applyAlertTemplate(
  draft: AlertDraft,
  template: AlertTemplateId,
  indicators: readonly AlertTemplateIndicatorOption[] = [],
): AlertDraft {
  if (template === "price_breakout" || template === "price_breakdown") {
    return {
      ...draft,
      targetKind: "price",
      condition: template === "price_breakout" ? "crossing_up" : "crossing_down",
      comparisonKind: "fixed",
      frequency: "once",
      evaluation: "intrabar",
    };
  }

  if (template === "rsi_overbought" || template === "rsi_oversold") {
    const rsi = templateIndicator(indicators, /rsi/);
    return {
      ...draft,
      targetKind: "indicator",
      indicatorId: rsi?.id ?? draft.indicatorId,
      figureKey: preferredFigure(rsi, "rsi") || draft.figureKey,
      comparisonKind: "fixed",
      threshold: template === "rsi_overbought" ? "70" : "30",
      condition: template === "rsi_overbought" ? "greater_than" : "less_than",
      frequency: "once_per_bar",
      evaluation: "bar_close",
    };
  }

  const macd = templateIndicator(indicators, /macd/);
  const macdFigure = preferredFigure(macd, "macd");
  const signalFigure = macd?.figures.includes("signal")
    ? "signal"
    : macd?.figures.find((figure) => figure !== macdFigure) ?? macdFigure;
  return {
    ...draft,
    targetKind: "indicator",
    indicatorId: macd?.id ?? draft.indicatorId,
    figureKey: macdFigure || draft.figureKey,
    comparisonKind: "indicator",
    comparisonIndicatorId: macd?.id ?? draft.comparisonIndicatorId,
    comparisonFigureKey: signalFigure || draft.comparisonFigureKey,
    condition: "crossing",
    frequency: "once_per_bar",
    evaluation: "bar_close",
  };
}

export function createAlertDraft(
  alert?: Alert | null,
  initialPrice?: number | null,
): AlertDraft {
  const target = alert?.target;
  const targetKind: AlertEditorTargetKind =
    target?.type === "indicator"
      ? "indicator"
      : target?.type === "drawing"
        ? "drawing"
        : target?.type === "candle"
          ? target.metric
          : "price";
  return {
    targetKind,
    threshold:
      alert?.price !== undefined
        ? String(alert.price)
        : initialPrice != null && Number.isFinite(initialPrice)
          ? String(initialPrice)
          : "",
    condition: alert?.condition ?? "crossing_up",
    comparisonKind: alert?.comparison ? "indicator" : "fixed",
    comparisonIndicatorId: alert?.comparison?.indicatorId ?? "",
    comparisonFigureKey: alert?.comparison?.figureKey ?? "",
    channelLower: alert?.channel ? String(alert.channel.lower) : "",
    channelUpper: alert?.channel ? String(alert.channel.upper) : "",
    indicatorId: target?.type === "indicator" ? target.indicatorId : "",
    figureKey: target?.type === "indicator" ? target.figureKey : "",
    drawingOverlayId: target?.type === "drawing" ? target.overlayId : "",
    candleSource: target?.type === "candle" ? target.source : "live",
    lookbackBars:
      target?.type === "candle" && target.metric === "percent_move"
        ? String(target.lookbackBars ?? 1)
        : "1",
    frequency: alert?.frequency ?? "once",
    evaluation: alert?.evaluation ?? "intrabar",
    expiresAtLocal: formatAlertExpirationInput(alert?.expiresAt),
    enabled: alert?.enabled !== false,
    message: alert?.message ?? "",
  };
}

/** Format an expiration timestamp for a `datetime-local` control in local time. */
export function formatAlertExpirationInput(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Parse a `datetime-local` value. Empty input is the deliberate open-ended state. */
export function parseAlertExpirationInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function finiteInput(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Convert editable strings into one strictly validated alert specification. */
export function buildAlertSpec(draft: AlertDraft): BuildAlertSpecResult {
  const errors: string[] = [];
  let target: AlertTarget = { type: "price" };
  let channel: AlertChannel | undefined;
  let price = finiteInput(draft.threshold);

  if (draft.targetKind === "indicator") {
    const indicatorId = draft.indicatorId.trim();
    const figureKey = draft.figureKey.trim();
    if (!indicatorId || !figureKey) errors.push("indicator_required");
    target = { type: "indicator", indicatorId, figureKey };
  } else if (draft.targetKind === "drawing") {
    const overlayId = draft.drawingOverlayId.trim();
    if (!overlayId) errors.push("drawing_required");
    target = { type: "drawing", overlayId };
  } else if (draft.targetKind === "percent_move") {
    const lookback = finiteInput(draft.lookbackBars);
    if (
      lookback === null ||
      !Number.isInteger(lookback) ||
      lookback < 1 ||
      lookback > MAX_ALERT_LOOKBACK_BARS
    ) {
      errors.push("lookback_invalid");
    }
    target = {
      type: "candle",
      metric: "percent_move",
      source: draft.candleSource,
      lookbackBars: lookback ?? 1,
    };
  } else if (draft.targetKind === "volume") {
    target = {
      type: "candle",
      metric: "volume",
      source: draft.candleSource,
    };
  }

  if (isAlertChannelCondition(draft.condition)) {
    const lower = finiteInput(draft.channelLower);
    const upper = finiteInput(draft.channelUpper);
    if (lower === null || upper === null || lower >= upper) {
      errors.push("channel_invalid");
    } else {
      channel = { lower, upper };
      // `price` is retained as the finite backwards-compatible ordering value;
      // channel evaluation itself uses only the explicit bounds.
      price = (lower + upper) / 2;
    }
  }

  let comparison: AlertComparison | undefined;
  if (draft.comparisonKind === "indicator") {
    const indicatorId = draft.comparisonIndicatorId.trim();
    const figureKey = draft.comparisonFigureKey.trim();
    if (!indicatorId || !figureKey) errors.push("comparison_required");
    comparison = { type: "indicator", indicatorId, figureKey };
  }

  const expiresAt = parseAlertExpirationInput(draft.expiresAtLocal);
  if (typeof expiresAt === "number" && Number.isNaN(expiresAt)) {
    errors.push("expiration_invalid");
  }

  // Drawing/dynamic comparisons supply their own moving level; the legacy
  // finite price field is only a display/order fallback, so the editor does
  // not force the user to type a redundant fixed threshold for those modes.
  if (price === null && (draft.targetKind === "drawing" || comparison)) price = 0;
  if (price === null) errors.push("price_finite");
  const spec: BuiltAlertSpec = {
    price: price ?? 0,
    condition: draft.condition,
    target,
    ...(comparison ? { comparison } : {}),
    ...(channel ? { channel } : {}),
    ...(draft.message.trim() ? { message: draft.message.trim() } : {}),
    frequency: draft.frequency,
    evaluation: draft.evaluation,
    expiresAt: Number.isNaN(expiresAt) ? null : expiresAt,
    enabled: draft.enabled,
  };
  errors.push(
    ...validateAlertSpec({
      price: spec.price,
      condition: spec.condition,
      frequency: spec.frequency,
      target: spec.target,
      comparison: spec.comparison,
      channel: spec.channel,
      evaluation: spec.evaluation,
      expiresAt: spec.expiresAt,
    }),
  );
  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, spec };
}
