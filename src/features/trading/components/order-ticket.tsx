import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, formatPrice } from "@/lib/utils";
import {
  PaperTradingEngine,
  PaperTradingError,
  type PaperOrderInput,
  type PaperOrderSide,
  type PaperOrderType,
} from "@/features/trading/engine";
import { formatMoney } from "./format";

function parsePositive(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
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
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (symbol) setSymbolInput(symbol);
  }, [symbol]);

  const quantity = parsePositive(quantityInput);
  const limitPrice = parsePositive(limitPriceInput);
  const input: PaperOrderInput = useMemo(
    () =>
      orderType === "market"
        ? {
            type: "market",
            symbol: symbolInput,
            side,
            quantity,
          }
        : {
            type: "limit",
            symbol: symbolInput,
            side,
            quantity,
            limitPrice,
          },
    [limitPrice, orderType, quantity, side, symbolInput],
  );

  const validation = useMemo(
    () => engine.validateOrder(input, currentPrice),
    [currentPrice, engine, input],
  );
  const firstIssue = validation[0]?.message ?? null;
  const config = engine.getConfig();
  const estimatedPrice = orderType === "market" ? currentPrice : limitPrice;
  const estimatedNotional =
    estimatedPrice != null && Number.isFinite(estimatedPrice) && Number.isFinite(quantity) && quantity > 0
      ? quantity * estimatedPrice
      : null;
  const estimatedFee = estimatedNotional != null ? estimatedNotional * config.feeRate : null;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    try {
      const order = engine.submitOrder(input, currentPrice);
      setFeedback(
        order.status === "filled"
          ? `Filled ${order.side.toUpperCase()} ${order.quantity} ${order.symbol} @ ${formatPrice(order.averageFillPrice)}`
          : `Resting ${order.side.toUpperCase()} limit order created for ${order.symbol}.`,
      );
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

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(["market", "limit"] as const).map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={orderType === candidate}
            onClick={() => setOrderType(candidate)}
            className={cn(
              "h-7 cursor-pointer rounded-md text-xs font-medium capitalize transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              orderType === candidate
                ? "bg-background text-foreground shadow-sm"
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
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${id}-price`} className="text-xs text-muted-foreground">
          {orderType === "limit" ? "Limit price" : "Market price"}
        </Label>
        <Input
          id={`${id}-price`}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          value={orderType === "limit" ? limitPriceInput : currentPrice?.toString() ?? ""}
          placeholder={orderType === "market" ? "Waiting for price" : "0.00"}
          readOnly={orderType === "market"}
          disabled={orderType === "market"}
          onChange={(event) => setLimitPriceInput(event.target.value)}
          className="h-8 font-mono text-xs tabular-nums"
          aria-invalid={validation.some((issue) => issue.code === "invalid-price")}
        />
      </div>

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
        {side === "buy" ? "Buy" : "Sell"} {orderType === "market" ? "at market" : "limit"}
      </Button>

      <div aria-live="polite" className="min-h-4 text-xs">
        {firstIssue ? (
          <p className="text-bear">{firstIssue}</p>
        ) : feedback ? (
          <p className={feedback.startsWith("Unable") || feedback.includes("Insufficient") ? "text-bear" : "text-muted-foreground"}>
            {feedback}
          </p>
        ) : null}
      </div>
    </form>
  );
}
