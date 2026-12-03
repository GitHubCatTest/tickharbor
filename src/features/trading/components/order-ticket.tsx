import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, formatPrice } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { PaperTradingError } from "@/features/trading/engine";
import {
  buildExecutionOrderTicketRequest,
  buildPaperBracketOrderPlan,
  executionOrderTicketEntryPrice,
  executionOrderTypeSupported,
  executionOrderTypeUsesLimitPrice,
  executionOrderTypeUsesTriggerPrice,
  submitPaperBracketOrderPlan,
  type ExecutionOrderSide,
  type ExecutionOrderType,
  type TradingAdapter,
} from "@/features/trading/execution";
import { formatMoney } from "./format";
import { useSymbolMetadata } from "@/features/chart/hooks/use-symbol-metadata";
import {
  formatStepValue,
  validateOrderConstraints,
  type OrderConstraintCode,
  type VenueSymbolMetadata,
} from "@/features/chart/datafeed/symbol-metadata";
import type { PartialSymbolInfo } from "@/features/chart/datafeed";

function parseNumeric(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseOptional(value: string): number | undefined {
  return value.trim() === "" ? undefined : Number(value);
}

const ORDER_TYPES: readonly ExecutionOrderType[] = [
  "market",
  "limit",
  "stop-market",
  "stop-limit",
  "take-profit-market",
  "take-profit-limit",
  "trailing-stop-market",
];

function createOcoGroupId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `ticket-oco-${random}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof PaperTradingError) {
    return error.issues[0]?.message ?? error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

/**
 * Fuller local paper order ticket. Unlike the chart's one-click market buttons,
 * every order is explicitly composed, validated through the execution adapter,
 * and labeled as local simulation before submission.
 */
export function PaperOrderTicket({
  adapter,
  symbol,
  symbolInfo,
  currentPrice,
  feeRate,
  className,
}: {
  adapter: TradingAdapter;
  symbol?: string;
  /**
   * Optional chart symbol object carrying the venue `source` and any embedded
   * instrument metadata. When omitted, constraints are resolved by bare
   * ticker across venue universes (first exact match wins).
   */
  symbolInfo?: PartialSymbolInfo | null;
  currentPrice?: number;
  /** Optional display-only estimate. Fee enforcement remains engine-owned. */
  feeRate?: number;
  className?: string;
}) {
  const { t } = useChartT();
  const id = useId();
  const [symbolInput, setSymbolInput] = useState(symbol ?? "BTCUSDT");
  const [side, setSide] = useState<ExecutionOrderSide>("buy");
  const [orderType, setOrderType] = useState<ExecutionOrderType>("market");
  const [quantityInput, setQuantityInput] = useState("0.01");
  const [limitPriceInput, setLimitPriceInput] = useState("");
  const [triggerPriceInput, setTriggerPriceInput] = useState("");
  const [trailingMode, setTrailingMode] = useState<"percent" | "amount">("percent");
  const [trailingValueInput, setTrailingValueInput] = useState("2");
  const [stopLossInput, setStopLossInput] = useState("");
  const [takeProfitInput, setTakeProfitInput] = useState("");
  const [reduceOnly, setReduceOnly] = useState(false);
  const [postOnly, setPostOnly] = useState(false);
  const [ocoGroupInput, setOcoGroupInput] = useState("");
  const [parentOrderInput, setParentOrderInput] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (symbol) setSymbolInput(symbol);
  }, [symbol]);

  // Venue instrument metadata is advisory only: the paper engine remains the
  // sole authority on order acceptance. The constraints below mirror what the
  // real venue would enforce so users can practice realistic sizing.
  const metadataSymbol = useMemo<PartialSymbolInfo>(
    () =>
      symbolInfo && typeof symbolInfo.ticker === "string"
        ? symbolInfo
        : {
            ticker: symbolInput,
            source:
              symbolInfo && typeof symbolInfo.source === "string"
                ? symbolInfo.source
                : undefined,
          },
    [symbolInfo, symbolInput],
  );
  const instrument: VenueSymbolMetadata = useSymbolMetadata(metadataSymbol);

  const quantity = parseNumeric(quantityInput);
  const limitPrice = parseNumeric(limitPriceInput);
  const triggerPrice = parseNumeric(triggerPriceInput);
  const trailingValue = parseNumeric(trailingValueInput);
  const stopLoss = parseOptional(stopLossInput);
  const takeProfit = parseOptional(takeProfitInput);
  const isEntryOrderType = orderType === "market" || orderType === "limit";
  const bracketRequested =
    isEntryOrderType && (stopLossInput.trim() !== "" || takeProfitInput.trim() !== "");
  const manualLinksPresent = ocoGroupInput.trim() !== "" || parentOrderInput.trim() !== "";
  const bracketConfigurationError =
    bracketRequested && (reduceOnly || manualLinksPresent)
      ? t("paper.ticket.bracketConfigurationInvalid")
      : null;

  const request = useMemo(
    () =>
      buildExecutionOrderTicketRequest({
        symbol: symbolInput,
        side,
        type: orderType,
        quantity,
        limitPrice,
        triggerPrice,
        trailingMode,
        trailingValue,
        reduceOnly,
        postOnly,
        ocoGroupId: undefined,
        parentOrderId: undefined,
      }),
    [
      limitPrice,
      orderType,
      postOnly,
      quantity,
      reduceOnly,
      side,
      symbolInput,
      trailingMode,
      trailingValue,
      triggerPrice,
    ],
  );

  // Manual OCO/parent links remain available for standalone advanced orders,
  // but are deliberately excluded while composer-generated bracket exits are present.
  const validationRequest = useMemo(() => {
    if (!bracketRequested) {
      return buildExecutionOrderTicketRequest({
        symbol: symbolInput,
        side,
        type: orderType,
        quantity,
        limitPrice,
        triggerPrice,
        trailingMode,
        trailingValue,
        reduceOnly,
        postOnly,
        ocoGroupId: ocoGroupInput,
        parentOrderId: parentOrderInput,
      });
    }
    return request;
  }, [
    bracketRequested,
    limitPrice,
    ocoGroupInput,
    orderType,
    parentOrderInput,
    postOnly,
    quantity,
    reduceOnly,
    request,
    side,
    symbolInput,
    trailingMode,
    trailingValue,
    triggerPrice,
  ]);

  const entryReferencePrice = executionOrderTicketEntryPrice(
    { type: orderType, limitPrice },
    currentPrice,
  );
  const bracketPreview = useMemo(() => {
    if (!bracketRequested || bracketConfigurationError) return null;
    return buildPaperBracketOrderPlan({
      symbol: symbolInput,
      direction: side === "buy" ? "long" : "short",
      quantity,
      entryPrice: entryReferencePrice ?? Number.NaN,
      entryType: orderType === "limit" ? "limit" : "market",
      entryPostOnly: orderType === "limit" ? postOnly : false,
      stopLoss,
      takeProfit,
    });
  }, [
    bracketConfigurationError,
    bracketRequested,
    entryReferencePrice,
    orderType,
    postOnly,
    quantity,
    side,
    stopLoss,
    symbolInput,
    takeProfit,
  ]);

  const validation = useMemo(
    () => adapter.validateOrder(validationRequest, { markPrice: currentPrice }),
    [adapter, currentPrice, validationRequest],
  );
  const typeSupported = executionOrderTypeSupported(adapter.capabilities, orderType);
  const bracketIssue = bracketPreview?.issues[0]?.message ?? null;
  const firstIssue =
    bracketConfigurationError ??
    bracketIssue ??
    (!typeSupported ? t("paper.ticket.unsupportedOrderType") : null) ??
    validation[0]?.message ??
    null;

  const usesLimit = executionOrderTypeUsesLimitPrice(orderType);
  const usesTrigger = executionOrderTypeUsesTriggerPrice(orderType);
  const usesTrailing = orderType === "trailing-stop-market";
  const estimatedPrice =
    orderType === "market" || usesTrailing
      ? currentPrice
      : usesLimit
        ? limitPrice
        : triggerPrice;
  const estimatedNotional =
    estimatedPrice != null &&
    Number.isFinite(estimatedPrice) &&
    Number.isFinite(quantity) &&
    quantity > 0
      ? quantity * estimatedPrice
      : null;
  const estimatedFee =
    estimatedNotional != null && feeRate != null ? estimatedNotional * feeRate : null;

  // Advisory venue constraints: quantity/price grid, minimum size and minimum
  // notional as the real venue publishes them. Never blocks submission —
  // the local simulator has no venue behind it — but displayed so users
  // practice exchange-realistic orders.
  const constraintIssues = useMemo(() => {
    if (!Number.isFinite(quantity) || quantity <= 0) return [];
    const referencePrice = usesLimit
      ? limitPrice
      : executionOrderTypeUsesTriggerPrice(orderType)
        ? triggerPrice
        : currentPrice;
    return validateOrderConstraints(
      { quantity, price: referencePrice },
      instrument,
    );
  }, [quantity, usesLimit, limitPrice, orderType, triggerPrice, currentPrice, instrument]);

  const constraintMessage = (code: OrderConstraintCode, limit: number): string => {
    const value = formatStepValue(limit);
    switch (code) {
      case "below-min-quantity":
        return t("paper.ticket.warnBelowMinQuantity", { value });
      case "off-quantity-step":
        return t("paper.ticket.warnOffQuantityStep", { value });
      case "below-min-notional":
        return t("paper.ticket.warnBelowMinNotional", { value });
      case "off-price-tick":
        return t("paper.ticket.warnOffPriceTick", { value });
    }
  };

  const constraintFacts = useMemo(() => {
    const facts: string[] = [];
    if (instrument.minQuantity !== undefined) {
      facts.push(
        `${t("paper.ticket.minQuantityFact")} ${formatStepValue(instrument.minQuantity)}${instrument.baseAsset ? ` ${instrument.baseAsset}` : ""}`,
      );
    }
    if (instrument.stepSize !== undefined) {
      facts.push(`${t("paper.ticket.stepSizeFact")} ${formatStepValue(instrument.stepSize)}`);
    }
    if (instrument.tickSize !== undefined) {
      facts.push(`${t("paper.ticket.tickSizeFact")} ${formatStepValue(instrument.tickSize)}`);
    }
    if (instrument.minNotional !== undefined) {
      facts.push(
        `${t("paper.ticket.minNotionalFact")} ${formatStepValue(instrument.minNotional)}${instrument.quoteAsset ? ` ${instrument.quoteAsset}` : ""}`,
      );
    }
    return facts;
  }, [instrument, t]);

  const risk =
    entryReferencePrice != null &&
    Number.isFinite(entryReferencePrice) &&
    stopLoss != null &&
    Number.isFinite(stopLoss)
      ? Math.abs(entryReferencePrice - stopLoss)
      : null;
  const reward =
    entryReferencePrice != null &&
    Number.isFinite(entryReferencePrice) &&
    takeProfit != null &&
    Number.isFinite(takeProfit)
      ? Math.abs(takeProfit - entryReferencePrice)
      : null;
  const rewardRisk = risk != null && reward != null && risk > 0 ? reward / risk : null;

  const chooseOrderType = (nextType: ExecutionOrderType) => {
    setOrderType(nextType);
    if (!executionOrderTypeUsesLimitPrice(nextType)) setPostOnly(false);
    if (nextType !== "market" && nextType !== "limit") {
      setStopLossInput("");
      setTakeProfitInput("");
    }
    if (
      currentPrice != null &&
      Number.isFinite(currentPrice) &&
      currentPrice > 0 &&
      triggerPriceInput.trim() === "" &&
      executionOrderTypeUsesTriggerPrice(nextType)
    ) {
      setTriggerPriceInput(currentPrice.toString());
    }
    if (
      currentPrice != null &&
      Number.isFinite(currentPrice) &&
      currentPrice > 0 &&
      limitPriceInput.trim() === "" &&
      executionOrderTypeUsesLimitPrice(nextType)
    ) {
      setLimitPriceInput(currentPrice.toString());
    }
  };

  const parentCandidates = adapter
    .listOrders(symbolInput)
    .filter((order) => order.status === "open");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (firstIssue != null || submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      if (bracketRequested) {
        const bracket = buildPaperBracketOrderPlan({
          symbol: symbolInput,
          direction: side === "buy" ? "long" : "short",
          quantity,
          entryPrice: entryReferencePrice ?? Number.NaN,
          entryType: orderType === "limit" ? "limit" : "market",
          entryPostOnly: orderType === "limit" ? postOnly : false,
          stopLoss,
          takeProfit,
          ocoGroupId: createOcoGroupId(),
        });
        if (!bracket.plan) {
          setFeedback(bracket.issues[0]?.message ?? t("paper.ticket.submitFailed"));
          return;
        }
        const result = await submitPaperBracketOrderPlan(adapter, bracket.plan, {
          markPrice: currentPrice,
          source: "paper-order-ticket",
        });
        if (!result.complete || result.entry.status === "rejected") {
          setFeedback(result.entry.rejectionReason ?? t("paper.ticket.orderRejected"));
        } else {
          setFeedback(
            result.entry.status === "filled"
              ? t("paper.ticket.bracketFilled")
              : t("paper.ticket.bracketResting"),
          );
        }
      } else {
        const order = await adapter.submitOrder(validationRequest, {
          markPrice: currentPrice,
          source: "paper-order-ticket",
        });
        if (order.status === "filled") {
          setFeedback(
            t("paper.ticket.filled", {
              side: t(`paper.ticket.sides.${order.side}`),
              quantity: order.quantity,
              symbol: order.symbol,
              price: formatPrice(order.averageFillPrice),
            }),
          );
        } else if (order.status === "rejected") {
          setFeedback(order.rejectionReason ?? t("paper.ticket.orderRejected"));
        } else {
          setFeedback(
            t("paper.ticket.resting", {
              type: t(`paper.ticket.orderTypes.${order.type}`),
              side: t(`paper.ticket.sides.${order.side}`),
              symbol: order.symbol,
            }),
          );
        }
      }
    } catch (error) {
      setFeedback(errorMessage(error, t("paper.ticket.submitFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={cn("space-y-2 border-b border-border px-3 py-3", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("paper.ticket.title")}
        </h3>
        <span className="rounded-full border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-primary">
          {t("paper.localSimulation")}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(["buy", "sell"] as const).map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={side === candidate}
            onClick={() => setSide(candidate)}
            className={cn(
              "h-7 cursor-pointer rounded-md text-xs font-semibold uppercase tracking-wide transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              side === candidate
                ? candidate === "buy"
                  ? "bg-bull text-bull-foreground shadow-sm"
                  : "bg-bear text-bear-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`paper.ticket.sides.${candidate}`)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-symbol`} className="text-xs text-muted-foreground">
            {t("paper.ticket.symbol")}
          </Label>
          <Input
            id={`${id}-symbol`}
            value={symbolInput}
            onChange={(event) => setSymbolInput(event.target.value.toUpperCase())}
            autoComplete="off"
            readOnly={symbol != null}
            title={symbol != null ? t("paper.ticket.lockedSymbolHelp") : undefined}
            className="h-8 font-mono text-xs uppercase"
            aria-invalid={validation.some((issue) => issue.code === "invalid-symbol")}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-type`} className="text-xs text-muted-foreground">
            {t("paper.ticket.type")}
          </Label>
          <select
            id={`${id}-type`}
            value={orderType}
            onChange={(event) => chooseOrderType(event.target.value as ExecutionOrderType)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            {ORDER_TYPES.map((value) => (
              <option
                key={value}
                value={value}
                disabled={!executionOrderTypeSupported(adapter.capabilities, value)}
              >
                {t(`paper.ticket.orderTypes.${value}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-quantity`} className="text-xs text-muted-foreground">
            {t("paper.ticket.quantity")}
          </Label>
          <Input
            id={`${id}-quantity`}
            type="number"
            min="0"
            step={instrument.stepSize ?? "any"}
            inputMode="decimal"
            value={quantityInput}
            onChange={(event) => setQuantityInput(event.target.value)}
            className="h-8 font-mono text-xs tabular-nums"
            aria-invalid={validation.some((issue) => issue.code === "invalid-quantity")}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-price`} className="text-xs text-muted-foreground">
            {usesLimit ? t("paper.ticket.limitPrice") : t("paper.ticket.markPrice")}
          </Label>
          <Input
            id={`${id}-price`}
            type="number"
            min="0"
            step={instrument.tickSize ?? "any"}
            inputMode="decimal"
            value={usesLimit ? limitPriceInput : currentPrice?.toString() ?? ""}
            placeholder={usesLimit ? "0.00" : t("paper.ticket.waitingForPrice")}
            readOnly={!usesLimit}
            disabled={!usesLimit}
            onChange={(event) => setLimitPriceInput(event.target.value)}
            className="h-8 font-mono text-xs tabular-nums"
            aria-invalid={usesLimit && validation.some((issue) => issue.code === "invalid-price")}
          />
        </div>
      </div>

      {constraintFacts.length > 0 && (
        <p
          className="text-[10px] leading-snug text-muted-foreground"
          title={t("paper.ticket.venueConstraintsHelp")}
        >
          {constraintFacts.join(" · ")}
        </p>
      )}

      {usesTrigger && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-trigger`} className="text-xs text-muted-foreground">
            {t("paper.ticket.triggerPrice")}
          </Label>
          <Input
            id={`${id}-trigger`}
            type="number"
            min="0"
            step={instrument.tickSize ?? "any"}
            inputMode="decimal"
            value={triggerPriceInput}
            placeholder="0.00"
            onChange={(event) => setTriggerPriceInput(event.target.value)}
            className="h-8 font-mono text-xs tabular-nums"
            aria-invalid={validation.some((issue) => issue.code === "invalid-trigger-price")}
          />
        </div>
      )}

      {usesTrailing && (
        <div className="grid grid-cols-[7rem_1fr] gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-trail-mode`} className="text-xs text-muted-foreground">
              {t("paper.ticket.trailBy")}
            </Label>
            <select
              id={`${id}-trail-mode`}
              value={trailingMode}
              onChange={(event) => setTrailingMode(event.target.value as "percent" | "amount")}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="percent">{t("paper.ticket.percent")}</option>
              <option value="amount">{t("paper.ticket.amount")}</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-trail-value`} className="text-xs text-muted-foreground">
              {trailingMode === "percent"
                ? t("paper.ticket.trailingDistancePercent")
                : t("paper.ticket.trailingDistance")}
            </Label>
            <Input
              id={`${id}-trail-value`}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={trailingValueInput}
              onChange={(event) => setTrailingValueInput(event.target.value)}
              className="h-8 font-mono text-xs tabular-nums"
              aria-invalid={validation.some((issue) => issue.code === "invalid-trailing-offset")}
            />
          </div>
        </div>
      )}

      {isEntryOrderType && (
        <details className="rounded-md border border-border/70 bg-muted/20 px-2 py-1.5">
          <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
            {t("paper.ticket.bracketTitle")}
          </summary>
          <div className="mt-2 space-y-2 pb-1">
            <p className="text-[11px] leading-snug text-muted-foreground">
              {t("paper.ticket.bracketDescription")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor={`${id}-bracket-sl`} className="text-xs text-bear">
                  {t("paper.ticket.stopLoss")}
                </Label>
                <Input
                  id={`${id}-bracket-sl`}
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={stopLossInput}
                  onChange={(event) => setStopLossInput(event.target.value)}
                  className="h-8 font-mono text-xs tabular-nums text-bear"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${id}-bracket-tp`} className="text-xs text-bull">
                  {t("paper.ticket.takeProfit")}
                </Label>
                <Input
                  id={`${id}-bracket-tp`}
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={takeProfitInput}
                  onChange={(event) => setTakeProfitInput(event.target.value)}
                  className="h-8 font-mono text-xs tabular-nums text-bull"
                />
              </div>
            </div>
            {(risk != null || reward != null || rewardRisk != null) && (
              <div className="flex items-center justify-between rounded-sm bg-background/70 px-2 py-1 text-[11px] text-muted-foreground">
                <span>{t("paper.ticket.risk")} <b className="font-mono text-bear">{risk != null ? formatPrice(risk) : "—"}</b></span>
                <span>{t("paper.ticket.rrRatio")} <b className="font-mono text-foreground">{rewardRisk != null ? rewardRisk.toFixed(2) : "—"}</b></span>
                <span>{t("paper.ticket.reward")} <b className="font-mono text-bull">{reward != null ? formatPrice(reward) : "—"}</b></span>
              </div>
            )}
          </div>
        </details>
      )}

      <details className="rounded-md border border-border/70 bg-muted/20 px-2 py-1.5">
        <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          {t("paper.ticket.advancedOptions")}
        </summary>
        <div className="mt-2 space-y-2 pb-1">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-h-8 items-center gap-2 rounded-md bg-background/60 px-2 text-xs">
              <input
                type="checkbox"
                checked={reduceOnly}
                onChange={(event) => setReduceOnly(event.target.checked)}
                className="size-3.5 accent-primary"
              />
              {t("paper.ticket.reduceOnly")}
            </label>
            <label
              className="flex min-h-8 items-center gap-2 rounded-md bg-background/60 px-2 text-xs"
              title={t("paper.ticket.postOnlyHelp")}
            >
              <input
                type="checkbox"
                checked={postOnly}
                onChange={(event) => setPostOnly(event.target.checked)}
                disabled={!usesLimit}
                className="size-3.5 accent-primary"
              />
              {t("paper.ticket.postOnly")}
            </label>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="space-y-1">
              <Label htmlFor={`${id}-oco`} className="text-xs text-muted-foreground">
                {t("paper.ticket.ocoGroup")}
              </Label>
              <Input
                id={`${id}-oco`}
                value={ocoGroupInput}
                onChange={(event) => setOcoGroupInput(event.target.value)}
                placeholder={t("paper.ticket.ocoGroupPlaceholder")}
                autoComplete="off"
                disabled={bracketRequested}
                className="h-8 font-mono text-xs"
                aria-invalid={validation.some((issue) => issue.code === "invalid-oco-group")}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={bracketRequested}
                onClick={() => setOcoGroupInput(createOcoGroupId())}
              >
                {t("paper.ticket.new")}
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-parent`} className="text-xs text-muted-foreground">
              {t("paper.ticket.parentOrder")}
            </Label>
            <select
              id={`${id}-parent`}
              value={parentOrderInput}
              onChange={(event) => setParentOrderInput(event.target.value)}
              disabled={bracketRequested}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 dark:bg-input/30"
              aria-invalid={validation.some((issue) => issue.code === "invalid-parent-order")}
            >
              <option value="">{t("paper.ticket.noParentLink")}</option>
              {parentCandidates.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.side.toUpperCase()} {order.type.replaceAll("-", " ")} {order.quantity} · {order.id.slice(-8)}
                </option>
              ))}
            </select>
          </div>
          {postOnly && (
            <p className="text-[11px] leading-snug text-muted-foreground">
              {t("paper.ticket.postOnlyExplanation")}
            </p>
          )}
        </div>
      </details>

      <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
        <span>
          {t("paper.ticket.estimatedNotional")}{" "}
          <b className="font-mono font-medium text-foreground">
            {estimatedNotional != null ? formatMoney(estimatedNotional) : "—"}
          </b>
        </span>
        <span className="text-right">
          {t("paper.ticket.estimatedFee")}{" "}
          <b className="font-mono font-medium text-foreground">
            {estimatedFee != null ? formatMoney(estimatedFee) : "—"}
          </b>
        </span>
      </div>

      <Button
        type="submit"
        disabled={firstIssue != null || submitting}
        className={cn(
          "h-9 w-full font-semibold",
          side === "buy"
            ? "bg-bull text-bull-foreground hover:bg-bull/90"
            : "bg-bear text-bear-foreground hover:bg-bear/90",
        )}
      >
        {submitting
          ? t("paper.ticket.submitting")
          : t("paper.ticket.submit", {
              side: t(`paper.ticket.sides.${side}`),
              type: t(`paper.ticket.orderTypes.${orderType}`),
            })}
      </Button>

      <div aria-live="polite" className="min-h-4 space-y-1 text-xs">
        {bracketConfigurationError && <p className="text-bear">{bracketConfigurationError}</p>}
        {bracketIssue && <p className="text-bear">{bracketIssue}</p>}
        {!typeSupported && <p className="text-bear">{t("paper.ticket.unsupportedOrderType")}</p>}
        {validation.slice(0, 2).map((issue, index) => (
          <p key={`${issue.code}-${index}`} className="text-bear">{issue.message}</p>
        ))}
        {constraintIssues.slice(0, 2).map((issue) => (
          <p key={`venue-${issue.code}`} className="text-amber-500">
            {constraintMessage(issue.code, issue.limit)}
          </p>
        ))}
        {!firstIssue && feedback && (
          <p className={feedback.includes(t("paper.ticket.orderRejected")) ? "text-bear" : "text-muted-foreground"}>
            {feedback}
          </p>
        )}
      </div>
    </form>
  );
}
