import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, formatPrice } from "@/lib/utils";
import {
  PaperTradingEngine,
  PaperTradingError,
  orderTypeUsesLimitPrice,
  orderTypeUsesTriggerPrice,
  type PaperOrderInput,
  type PaperOrderSide,
  type PaperOrderType,
} from "@/features/trading/engine";
import { formatMoney } from "./format";

function parsePositive(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

const ORDER_TYPE_LABELS: Record<PaperOrderType, string> = {
  market: "Market",
  limit: "Limit",
  "stop-market": "Stop market",
  "stop-limit": "Stop limit",
  "take-profit-market": "Take-profit market",
  "take-profit-limit": "Take-profit limit",
  "trailing-stop-market": "Trailing stop market",
};

function createOcoGroupId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `oco-${random}`;
}

export function PaperOrderTicket({
  engine,
  symbol,
  currentPrice,
  className,
}: {
  engine: PaperTradingEngine;
  symbol?: string;
  currentPrice?: number;
  className?: string;
}) {
  const id = useId();
  const [symbolInput, setSymbolInput] = useState(symbol ?? "BTCUSDT");
  const [side, setSide] = useState<PaperOrderSide>("buy");
  const [orderType, setOrderType] = useState<PaperOrderType>("market");
  const [quantityInput, setQuantityInput] = useState("0.01");
  const [limitPriceInput, setLimitPriceInput] = useState("");
  const [triggerPriceInput, setTriggerPriceInput] = useState("");
  const [trailingMode, setTrailingMode] = useState<"percent" | "amount">("percent");
  const [trailingValueInput, setTrailingValueInput] = useState("2");
  const [reduceOnly, setReduceOnly] = useState(false);
  const [postOnly, setPostOnly] = useState(false);
  const [ocoGroupInput, setOcoGroupInput] = useState("");
  const [parentOrderInput, setParentOrderInput] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (symbol) setSymbolInput(symbol);
  }, [symbol]);

  const quantity = parsePositive(quantityInput);
  const limitPrice = parsePositive(limitPriceInput);
  const triggerPrice = parsePositive(triggerPriceInput);
  const trailingValue = parsePositive(trailingValueInput);
  const input: PaperOrderInput = useMemo(() => {
    const common = {
      symbol: symbolInput,
      side,
      quantity,
      reduceOnly,
      postOnly: orderTypeUsesLimitPrice(orderType) ? postOnly : false,
      ocoGroupId: ocoGroupInput.trim() || undefined,
      parentOrderId: parentOrderInput.trim() || undefined,
    };
    switch (orderType) {
      case "market":
        return { ...common, type: "market" };
      case "limit":
        return { ...common, type: "limit", limitPrice };
      case "stop-market":
        return { ...common, type: "stop-market", triggerPrice };
      case "stop-limit":
        return { ...common, type: "stop-limit", triggerPrice, limitPrice };
      case "take-profit-market":
        return { ...common, type: "take-profit-market", triggerPrice };
      case "take-profit-limit":
        return { ...common, type: "take-profit-limit", triggerPrice, limitPrice };
      case "trailing-stop-market":
        return trailingMode === "percent"
          ? {
              ...common,
              type: "trailing-stop-market",
              trailingPercent: trailingValue / 100,
            }
          : {
              ...common,
              type: "trailing-stop-market",
              trailingAmount: trailingValue,
            };
    }
  }, [
    limitPrice,
    ocoGroupInput,
    orderType,
    parentOrderInput,
    postOnly,
    quantity,
    reduceOnly,
    side,
    symbolInput,
    trailingMode,
    trailingValue,
    triggerPrice,
  ]);

  const validation = useMemo(
    () => engine.validateOrder(input, currentPrice),
    [currentPrice, engine, input],
  );
  const firstIssue = validation[0]?.message ?? null;
  const config = engine.getConfig();
  const usesLimit = orderTypeUsesLimitPrice(orderType);
  const usesTrigger = orderTypeUsesTriggerPrice(orderType);
  const usesTrailing = orderType === "trailing-stop-market";
  const estimatedPrice =
    orderType === "market" || usesTrailing
      ? currentPrice
      : usesLimit
        ? limitPrice
        : triggerPrice;
  const estimatedNotional =
    estimatedPrice != null && Number.isFinite(estimatedPrice) && Number.isFinite(quantity) && quantity > 0
      ? quantity * estimatedPrice
      : null;
  const estimatedFee = estimatedNotional != null ? estimatedNotional * config.feeRate : null;

  const chooseOrderType = (nextType: PaperOrderType) => {
    setOrderType(nextType);
    if (!orderTypeUsesLimitPrice(nextType)) setPostOnly(false);
    if (
      currentPrice != null &&
      Number.isFinite(currentPrice) &&
      currentPrice > 0 &&
      triggerPriceInput.trim() === "" &&
      (nextType === "stop-market" ||
        nextType === "stop-limit" ||
        nextType === "take-profit-market" ||
        nextType === "take-profit-limit")
    ) {
      setTriggerPriceInput(currentPrice.toString());
    }
    if (
      currentPrice != null &&
      Number.isFinite(currentPrice) &&
      currentPrice > 0 &&
      limitPriceInput.trim() === "" &&
      (nextType === "limit" || nextType === "stop-limit" || nextType === "take-profit-limit")
    ) {
      setLimitPriceInput(currentPrice.toString());
    }
  };

  const parentCandidates = engine.getOpenOrders(symbolInput);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    try {
      const order = engine.submitOrder(input, currentPrice);
      if (order.status === "filled") {
        setFeedback(
          `Filled ${order.side.toUpperCase()} ${order.quantity} ${order.symbol} @ ${formatPrice(order.averageFillPrice)}`,
        );
      } else if (order.status === "rejected") {
        setFeedback(order.rejectionReason ?? "Order was rejected by local paper validation.");
      } else {
        setFeedback(
          `Resting ${ORDER_TYPE_LABELS[order.type].toLowerCase()} ${order.side.toUpperCase()} order created for ${order.symbol}.`,
        );
      }
    } catch (error) {
      if (error instanceof PaperTradingError) {
        setFeedback(error.issues[0]?.message ?? error.message);
      } else if (error instanceof Error) {
        setFeedback(error.message);
      } else {
        setFeedback("Unable to submit paper order.");
      }
    }
  };

  return (
    <form
      onSubmit={submit}
      className={cn("space-y-2 border-b border-border px-3 py-3", className)}
    >
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(["buy", "sell"] as const).map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={side === candidate}
            onClick={() => setSide(candidate)}
            className={cn(
              "h-7 cursor-pointer rounded-md text-xs font-semibold uppercase tracking-wide transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              side === candidate
                ? candidate === "buy"
                  ? "bg-bull text-white shadow-sm"
                  : "bg-bear text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {candidate}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-symbol`} className="text-xs text-muted-foreground">
            Symbol
          </Label>
          <Input
            id={`${id}-symbol`}
            value={symbolInput}
            onChange={(event) => setSymbolInput(event.target.value.toUpperCase())}
            autoComplete="off"
            readOnly={symbol != null}
            title={symbol != null ? "Paper orders use the active chart symbol so the mark price is unambiguous." : undefined}
            className="h-8 font-mono text-xs uppercase"
            aria-invalid={validation.some((issue) => issue.code === "invalid-symbol")}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-type`} className="text-xs text-muted-foreground">
            Type
          </Label>
          <select
            id={`${id}-type`}
            value={orderType}
            onChange={(event) => chooseOrderType(event.target.value as PaperOrderType)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            {Object.entries(ORDER_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-quantity`} className="text-xs text-muted-foreground">
            Quantity
          </Label>
          <Input
            id={`${id}-quantity`}
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={quantityInput}
            onChange={(event) => setQuantityInput(event.target.value)}
            className="h-8 font-mono text-xs tabular-nums"
            aria-invalid={validation.some((issue) => issue.code === "invalid-quantity")}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-price`} className="text-xs text-muted-foreground">
            {usesLimit ? "Limit price" : "Mark price"}
          </Label>
          <Input
            id={`${id}-price`}
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={usesLimit ? limitPriceInput : currentPrice?.toString() ?? ""}
            placeholder={usesLimit ? "0.00" : "Waiting for price"}
            readOnly={!usesLimit}
            disabled={!usesLimit}
            onChange={(event) => setLimitPriceInput(event.target.value)}
            className="h-8 font-mono text-xs tabular-nums"
            aria-invalid={usesLimit && validation.some((issue) => issue.code === "invalid-price")}
          />
        </div>
      </div>

      {usesTrigger && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-trigger`} className="text-xs text-muted-foreground">
            Trigger price
          </Label>
          <Input
            id={`${id}-trigger`}
            type="number"
            min="0"
            step="any"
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
              Trail by
            </Label>
            <select
              id={`${id}-trail-mode`}
              value={trailingMode}
              onChange={(event) => setTrailingMode(event.target.value as "percent" | "amount")}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="percent">Percent</option>
              <option value="amount">Amount</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-trail-value`} className="text-xs text-muted-foreground">
              {trailingMode === "percent" ? "Trailing distance %" : "Trailing distance"}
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

      <details className="rounded-md border border-border/70 bg-muted/20 px-2 py-1.5">
        <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          Advanced order options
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
              Reduce-only
            </label>
            <label
              className="flex min-h-8 items-center gap-2 rounded-md bg-background/60 px-2 text-xs"
              title="Local simulation validation only. TickHarbor does not model exchange order-book queueing or venue enforcement."
            >
              <input
                type="checkbox"
                checked={postOnly}
                onChange={(event) => setPostOnly(event.target.checked)}
                disabled={!usesLimit}
                className="size-3.5 accent-primary"
              />
              Post-only (local)
            </label>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="space-y-1">
              <Label htmlFor={`${id}-oco`} className="text-xs text-muted-foreground">
                OCO group (optional)
              </Label>
              <Input
                id={`${id}-oco`}
                value={ocoGroupInput}
                onChange={(event) => setOcoGroupInput(event.target.value)}
                placeholder="shared-group-name"
                autoComplete="off"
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
                onClick={() => setOcoGroupInput(createOcoGroupId())}
              >
                New
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-parent`} className="text-xs text-muted-foreground">
              Parent order (optional bracket link)
            </Label>
            <select
              id={`${id}-parent`}
              value={parentOrderInput}
              onChange={(event) => setParentOrderInput(event.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30"
              aria-invalid={validation.some((issue) => issue.code === "invalid-parent-order")}
            >
              <option value="">No parent link</option>
              {parentCandidates.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.side.toUpperCase()} {order.type.replaceAll("-", " ")} {order.quantity} · {order.id.slice(-8)}
                </option>
              ))}
            </select>
          </div>
          {postOnly && (
            <p className="text-[11px] leading-snug text-muted-foreground">
              Post-only is a local paper-validation approximation, not exchange enforcement
              or order-book queue simulation.
            </p>
          )}
        </div>
      </details>

      <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
        <span>
          Est. notional{" "}
          <b className="font-mono font-medium text-foreground">
            {estimatedNotional != null ? formatMoney(estimatedNotional) : "—"}
          </b>
        </span>
        <span className="text-right">
          Est. fee{" "}
          <b className="font-mono font-medium text-foreground">
            {estimatedFee != null ? formatMoney(estimatedFee) : "—"}
          </b>
        </span>
      </div>

      <Button
        type="submit"
        disabled={firstIssue != null}
        className={cn(
          "h-9 w-full font-semibold",
          side === "buy"
            ? "bg-bull text-white hover:bg-bull/90"
            : "bg-bear text-white hover:bg-bear/90",
        )}
      >
        {side === "buy" ? "Buy" : "Sell"} {ORDER_TYPE_LABELS[orderType]}
      </Button>

      <div aria-live="polite" className="min-h-4 space-y-1 text-xs">
        {validation.slice(0, 2).map((issue, index) => (
          <p key={`${issue.code}-${index}`} className="text-bear">{issue.message}</p>
        ))}
        {!firstIssue && feedback && (
          <p className={feedback.startsWith("Unable") || feedback.includes("Insufficient") || feedback.includes("rejected") ? "text-bear" : "text-muted-foreground"}>
            {feedback}
          </p>
        )}
      </div>
    </form>
  );
}
