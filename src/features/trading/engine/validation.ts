import type {
  PaperOrderInput,
  PaperOrderType,
  PaperPosition,
  PaperTradingConfig,
  PaperTradingValidationIssue,
} from "./types";

export const PRICE_EPSILON = 1e-10;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isPositiveFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

export function normalizeAmount(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 1e10) / 1e10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizePrice(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * 1e12) / 1e12;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function orderTypeUsesLimitPrice(type: PaperOrderType): boolean {
  return type === "limit" || type === "stop-limit" || type === "take-profit-limit";
}

export function orderTypeUsesTriggerPrice(type: PaperOrderType): boolean {
  return (
    type === "stop-market" ||
    type === "stop-limit" ||
    type === "take-profit-market" ||
    type === "take-profit-limit"
  );
}

export function orderTypeIsMarketLike(type: PaperOrderType): boolean {
  return (
    type === "market" ||
    type === "stop-market" ||
    type === "take-profit-market" ||
    type === "trailing-stop-market"
  );
}

export function validatePaperTradingConfig(
  config: PaperTradingConfig,
): PaperTradingValidationIssue[] {
  const issues: PaperTradingValidationIssue[] = [];
  if (!isPositiveFinite(config.initialCash)) {
    issues.push({
      code: "insufficient-funds",
      message: "Initial cash must be a positive finite number.",
    });
  }
  if (!isFiniteNumber(config.feeRate) || config.feeRate < 0 || config.feeRate > 0.25) {
    issues.push({
      code: "invalid-price",
      message: "Fee rate must be between 0 and 0.25.",
    });
  }
  if (
    !isFiniteNumber(config.slippageRate) ||
    config.slippageRate < 0 ||
    config.slippageRate >= 1
  ) {
    issues.push({
      code: "invalid-price",
      message: "Slippage rate must be at least 0 and less than 1.",
    });
  }
  if (
    !isPositiveFinite(config.initialMarginRate) ||
    config.initialMarginRate > 1
  ) {
    issues.push({
      code: "invalid-price",
      message: "Initial margin rate must be greater than 0 and at most 1.",
    });
  }
  if (
    config.minQuantity != null &&
    (!isFiniteNumber(config.minQuantity) || config.minQuantity < 0)
  ) {
    issues.push({
      code: "invalid-quantity",
      message: "Minimum quantity must be a non-negative finite number.",
    });
  }
  if (
    config.maxOrderNotional != null &&
    !isPositiveFinite(config.maxOrderNotional)
  ) {
    issues.push({
      code: "invalid-price",
      message: "Maximum order notional must be positive when provided.",
    });
  }
  if (
    config.maxPositionNotional != null &&
    !isPositiveFinite(config.maxPositionNotional)
  ) {
    issues.push({
      code: "invalid-price",
      message: "Maximum position notional must be positive when provided.",
    });
  }
  return issues;
}

export function validateOrderShape(
  input: PaperOrderInput,
  minQuantity = 0,
): PaperTradingValidationIssue[] {
  const issues: PaperTradingValidationIssue[] = [];
  if (!input.symbol || input.symbol.trim().length === 0) {
    issues.push({ code: "invalid-symbol", message: "Symbol is required." });
  }
  if (!isPositiveFinite(input.quantity)) {
    issues.push({
      code: "invalid-quantity",
      message: "Quantity must be a positive finite number.",
    });
  } else if (input.quantity + PRICE_EPSILON < minQuantity) {
    issues.push({
      code: "invalid-quantity",
      message: `Quantity must be at least ${minQuantity}.`,
    });
  }

  if ("limitPrice" in input && !isPositiveFinite(input.limitPrice)) {
    issues.push({
      code: "invalid-price",
      message: "Limit price must be a positive finite number.",
    });
  }
  if ("triggerPrice" in input && !isPositiveFinite(input.triggerPrice)) {
    issues.push({
      code: "invalid-trigger-price",
      message: "Trigger price must be a positive finite number.",
    });
  }

  if (input.type === "trailing-stop-market") {
    const hasAmount = input.trailingAmount != null;
    const hasPercent = input.trailingPercent != null;
    if (hasAmount === hasPercent) {
      issues.push({
        code: "invalid-trailing-offset",
        message: "Trailing stops require exactly one of trailing amount or trailing percent.",
      });
    }
    if (hasAmount && !isPositiveFinite(input.trailingAmount)) {
      issues.push({
        code: "invalid-trailing-offset",
        message: "Trailing amount must be a positive finite number.",
      });
    }
    if (
      hasPercent &&
      (!isFiniteNumber(input.trailingPercent) ||
        input.trailingPercent <= 0 ||
        input.trailingPercent >= 1)
    ) {
      issues.push({
        code: "invalid-trailing-offset",
        message: "Trailing percent must be greater than 0 and less than 1.",
      });
    }
  }

  if (input.postOnly && !orderTypeUsesLimitPrice(input.type)) {
    issues.push({
      code: "invalid-order-flag",
      message: "Post-only local validation is meaningful only for limit-priced order types.",
    });
  }
  if (
    input.ocoGroupId != null &&
    (input.ocoGroupId.trim().length === 0 || input.ocoGroupId.trim().length > 64)
  ) {
    issues.push({
      code: "invalid-oco-group",
      message: "OCO group must be between 1 and 64 characters when provided.",
    });
  }
  if (input.parentOrderId != null && input.parentOrderId.trim().length === 0) {
    issues.push({
      code: "invalid-parent-order",
      message: "Parent order id must not be empty when provided.",
    });
  }

  return issues;
}

export interface FillImpact {
  readonly cashDelta: number;
  readonly createsOrIncreasesShort: boolean;
  readonly projectedPositionQuantity: number;
  readonly projectedPositionSide: "long" | "short" | "flat";
}

/**
 * Calculate worst-case free-cash movement for a complete fill without cloning
 * or mutating engine state. Longs are fully cash-funded; shorts reserve the
 * configured fraction of entry notional and release it pro-rata when covered.
 */
export function calculateFillImpact(args: {
  position: PaperPosition | null;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  feeRate: number;
  initialMarginRate: number;
}): FillImpact {
  const { position, side, quantity, price, feeRate, initialMarginRate } = args;
  const orderDirection = side === "buy" ? "long" : "short";
  const notional = quantity * price;
  const totalFee = notional * feeRate;
  let cashDelta = -totalFee;
  let createsOrIncreasesShort = false;
  let projectedPositionQuantity = quantity;
  let projectedPositionSide: "long" | "short" | "flat" = orderDirection;

  if (!position || position.side === orderDirection) {
    if (orderDirection === "long") {
      cashDelta -= notional;
    } else {
      cashDelta -= notional * initialMarginRate;
      createsOrIncreasesShort = true;
    }
    if (position) projectedPositionQuantity = position.quantity + quantity;
  } else {
    const closeQuantity = Math.min(position.quantity, quantity);
    const openQuantity = quantity - closeQuantity;
    const closeFraction = closeQuantity / position.quantity;
    const marginRelease =
      position.side === "short" ? position.marginReserved * closeFraction : 0;
    const grossRealized =
      position.side === "long"
        ? (price - position.averageEntryPrice) * closeQuantity
        : (position.averageEntryPrice - price) * closeQuantity;

    cashDelta +=
      position.side === "long"
        ? closeQuantity * price
        : marginRelease + grossRealized;

    if (openQuantity > 0) {
      const openNotional = openQuantity * price;
      if (orderDirection === "long") {
        cashDelta -= openNotional;
      } else {
        cashDelta -= openNotional * initialMarginRate;
        createsOrIncreasesShort = true;
      }
      projectedPositionQuantity = openQuantity;
      projectedPositionSide = orderDirection;
    } else {
      projectedPositionQuantity = position.quantity - closeQuantity;
      projectedPositionSide =
        projectedPositionQuantity > PRICE_EPSILON ? position.side : "flat";
    }
  }

  return {
    cashDelta,
    createsOrIncreasesShort,
    projectedPositionQuantity,
    projectedPositionSide,
  };
}
