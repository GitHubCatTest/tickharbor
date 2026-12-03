import type {
  Alert,
  AlertStatus,
  AlertTarget,
} from "@/core/headless/provider/featureTypes";
import {
  getAlertStatus,
  getAlertTargetKind,
  isAlertChannelCondition,
} from "@/core/headless/provider/featureTypes";

export type AlertStatusFilter = "all" | AlertStatus;
export type AlertTargetFilter =
  | "all"
  | "price"
  | "indicator"
  | "drawing"
  | "percent_move"
  | "volume";

export function alertMatchesStatus(alert: Alert, filter: AlertStatusFilter): boolean {
  return filter === "all" || getAlertStatus(alert) === filter;
}

export function alertMatchesTarget(alert: Alert, filter: AlertTargetFilter): boolean {
  return filter === "all" || getAlertTargetKind(alert) === filter;
}

function searchableTargetText(target: AlertTarget | undefined): string {
  if (!target || target.type === "price") return "price";
  if (target.type === "indicator") return `${target.indicatorId} ${target.figureKey} indicator`;
  if (target.type === "drawing") return `${target.overlayId} drawing horizontal trend line`;
  return `${target.source} ${target.metric} candle percent move volume`;
}

/** Case-insensitive alert-center search over user text, target, condition, and threshold. */
export function alertMatchesSearch(alert: Alert, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const channel = alert.channel ? `${alert.channel.lower} ${alert.channel.upper}` : "";
  const haystack = [
    alert.message ?? "",
    alert.condition,
    searchableTargetText(alert.target),
    alert.comparison
      ? `${alert.comparison.indicatorId} ${alert.comparison.figureKey} comparison indicator`
      : "fixed value comparison",
    String(alert.price),
    channel,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalized);
}

export function filterAlerts(
  alerts: readonly Alert[],
  query: string,
  status: AlertStatusFilter,
  target: AlertTargetFilter,
): Alert[] {
  return alerts.filter(
    (alert) =>
      alertMatchesStatus(alert, status) &&
      alertMatchesTarget(alert, target) &&
      alertMatchesSearch(alert, query),
  );
}

/** Compact numeric threshold used by rows; precision is adapted by the caller's unit. */
export function formatAlertThreshold(alert: Alert): string {
  if (isAlertChannelCondition(alert.condition) && alert.channel) {
    return `${alert.channel.lower}–${alert.channel.upper}`;
  }
  if (alert.comparison) {
    return `${alert.comparison.indicatorId}.${alert.comparison.figureKey}`;
  }
  if (alert.target?.type === "candle" && alert.target.metric === "percent_move") {
    return `${alert.price}%`;
  }
  return String(alert.price);
}

export function formatAlertObservedValue(alert: Alert, value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (alert.target?.type === "candle" && alert.target.metric === "percent_move") {
    return `${value.toFixed(2)}%`;
  }
  if (alert.target?.type === "candle" && alert.target.metric === "volume") {
    return Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(value);
  }
  return Intl.NumberFormat("en-US", {
    maximumFractionDigits: value >= 1000 ? 2 : value >= 1 ? 4 : 8,
  }).format(value);
}

export function formatAlertTriggerTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return "";
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
