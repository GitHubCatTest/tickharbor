import type {
  Alert,
  AlertChannel,
  AlertCondition,
  AlertFrequency,
  AlertTarget,
} from "@/core/headless/provider/featureTypes";
import {
  isAlertChannelCondition,
  validateAlertSpec,
  MAX_ALERT_LOOKBACK_BARS,
} from "@/core/headless/provider/featureTypes";

export type AlertEditorTargetKind = "price" | "indicator" | "percent_move" | "volume";

export interface AlertDraft {
  targetKind: AlertEditorTargetKind;
  threshold: string;
  condition: AlertCondition;
  channelLower: string;
  channelUpper: string;
  indicatorId: string;
  figureKey: string;
  candleSource: "live" | "completed";
  lookbackBars: string;
  frequency: AlertFrequency;
  enabled: boolean;
  message: string;
}

export interface BuiltAlertSpec {
  price: number;
  condition: AlertCondition;
  target: AlertTarget;
  channel?: AlertChannel;
  message?: string;
  frequency: AlertFrequency;
  enabled: boolean;
}

export type BuildAlertSpecResult =
  | { ok: true; spec: BuiltAlertSpec }
  | { ok: false; errors: string[] };

export function createAlertDraft(
  alert?: Alert | null,
  initialPrice?: number | null,
): AlertDraft {
  const target = alert?.target;
  const targetKind: AlertEditorTargetKind =
    target?.type === "indicator"
      ? "indicator"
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
    channelLower: alert?.channel ? String(alert.channel.lower) : "",
    channelUpper: alert?.channel ? String(alert.channel.upper) : "",
    indicatorId: target?.type === "indicator" ? target.indicatorId : "",
    figureKey: target?.type === "indicator" ? target.figureKey : "",
    candleSource: target?.type === "candle" ? target.source : "live",
    lookbackBars:
      target?.type === "candle" && target.metric === "percent_move"
        ? String(target.lookbackBars ?? 1)
        : "1",
    frequency: alert?.frequency ?? "once",
    enabled: alert?.enabled !== false,
    message: alert?.message ?? "",
  };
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

  if (price === null) errors.push("price_finite");
  const spec: BuiltAlertSpec = {
    price: price ?? 0,
    condition: draft.condition,
    target,
    ...(channel ? { channel } : {}),
    ...(draft.message.trim() ? { message: draft.message.trim() } : {}),
    frequency: draft.frequency,
    enabled: draft.enabled,
  };
  errors.push(
    ...validateAlertSpec({
      price: spec.price,
      condition: spec.condition,
      frequency: spec.frequency,
      target: spec.target,
      channel: spec.channel,
    }),
  );
  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, spec };
}
