import { memo } from "react";
import { cn, formatPrice } from "@/lib/utils";
import { formatOrderflowSize } from "../format";
import type { LadderModel, LadderRow, OrderBookSide } from "../types";
import type { OrderflowCopy } from "../copy";

interface LadderLabels {
  price: string;
  size: string;
  total: string;
  spread: string;
}

interface RowLineProps {
  row: LadderRow;
  side: OrderBookSide;
  model: LadderModel;
  pricePrecision: number;
  sizePrecision: number;
  sideLabel: string;
  priceLabel: string;
  sizeLabel: string;
  totalLabel: string;
}

const RowLine = memo(function RowLine({
  row,
  side,
  model,
  pricePrecision,
  sizePrecision,
  sideLabel,
  priceLabel,
  sizeLabel,
  totalLabel,
}: RowLineProps) {
  const totalWidth = model.maxTotal > 0 ? Math.min(100, (row.total / model.maxTotal) * 100) : 0;
  const sizeWidth = model.maxSize > 0 ? Math.min(100, (row.size / model.maxSize) * 100) : 0;
  const price = formatPrice(row.price, pricePrecision);
  const size = formatOrderflowSize(row.size, sizePrecision);
  const total = formatOrderflowSize(row.total, sizePrecision);

  return (
    <div
      role="listitem"
      aria-label={`${sideLabel} ${priceLabel} ${price}, ${sizeLabel} ${size}, ${totalLabel} ${total}`}
      className="relative z-0 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 overflow-hidden px-2 py-[3px] font-mono text-xs tabular-nums"
    >
      <div
        aria-hidden="true"
        className={cn("absolute inset-y-0 end-0", side === "ask" ? "bg-bear/10" : "bg-bull/10")}
        style={{ width: `${totalWidth}%` }}
      />
      <div
        aria-hidden="true"
        className={cn("absolute inset-y-0 end-0", side === "ask" ? "bg-bear/20" : "bg-bull/20")}
        style={{ width: `${sizeWidth}%` }}
      />
      <span className={cn("relative z-10 truncate", side === "ask" ? "text-bear" : "text-bull")}>
        <span className="sr-only">{sideLabel} </span>
        {price}
      </span>
      <span className="relative z-10 text-end text-foreground/90">{size}</span>
      <span className="relative z-10 w-16 text-end text-muted-foreground">{total}</span>
    </div>
  );
});

export const DepthLadder = memo(function DepthLadder({
  model,
  pricePrecision,
  sizePrecision,
  labels,
  copy,
}: {
  model: LadderModel;
  pricePrecision: number;
  sizePrecision: number;
  labels: LadderLabels;
  copy: OrderflowCopy;
}) {
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={copy.ladder}>
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-2 border-b border-border px-2 py-1 text-[10px] uppercase text-muted-foreground">
        <span>{labels.price}</span>
        <span className="text-end">{labels.size}</span>
        <span className="w-16 text-end">{labels.total}</span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {/* Asks: best ask sits just above the spread row; scroll up for depth. */}
        <div
          role="list"
          aria-label={copy.asks}
          className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar]:w-1.5"
        >
          {model.asks.map((row) => (
            <RowLine
              key={`ask-${row.price}`}
              row={row}
              side="ask"
              model={model}
              pricePrecision={pricePrecision}
              sizePrecision={sizePrecision}
              sideLabel={copy.sell}
              priceLabel={labels.price}
              sizeLabel={labels.size}
              totalLabel={labels.total}
            />
          ))}
        </div>

        <div className="flex shrink-0 items-baseline justify-between gap-2 border-y border-border bg-muted/30 px-2 py-1.5">
          <span className="font-mono text-sm font-semibold tabular-nums">
            {model.mid != null ? formatPrice(model.mid, pricePrecision) : "—"}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {labels.spread}{" "}
            <span className="font-mono tabular-nums">
              {model.spread != null ? formatPrice(model.spread, pricePrecision) : "—"}
              {model.spreadPct != null && ` · ${model.spreadPct.toFixed(3)}%`}
            </span>
          </span>
        </div>

        <div
          role="list"
          aria-label={copy.bids}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar]:w-1.5"
        >
          {model.bids.map((row) => (
            <RowLine
              key={`bid-${row.price}`}
              row={row}
              side="bid"
              model={model}
              pricePrecision={pricePrecision}
              sizePrecision={sizePrecision}
              sideLabel={copy.buy}
              priceLabel={labels.price}
              sizeLabel={labels.size}
              totalLabel={labels.total}
            />
          ))}
        </div>
      </div>
    </section>
  );
});
