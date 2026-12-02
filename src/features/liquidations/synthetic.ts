import type { LiquidationEvent, LiquidationOrderSide } from "./types";

interface SyntheticSymbol {
  symbol: string;
  price: number;
  quantityPrecision: number;
}

export interface SyntheticLiquidationFeedOptions {
  intervalMs?: number;
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function quantityFor(notional: number, price: number, precision: number): number {
  return Number((notional / price).toFixed(precision));
}

/**
 * Clearly-labelled offline feed used only when the user explicitly selects
 * demo mode. It never mutates events into looking like exchange data.
 */
export function startSyntheticLiquidationFeed(
  onEvent: (event: LiquidationEvent) => void,
  options: SyntheticLiquidationFeedOptions = {},
): () => void {
  const random = mulberry32(options.seed ?? 42);
  const symbols: SyntheticSymbol[] = [
    { symbol: "BTCUSDT", price: 96_500, quantityPrecision: 3 },
    { symbol: "ETHUSDT", price: 3_650, quantityPrecision: 2 },
    { symbol: "SOLUSDT", price: 214, quantityPrecision: 1 },
    { symbol: "BNBUSDT", price: 705, quantityPrecision: 2 },
    { symbol: "XRPUSDT", price: 2.2, quantityPrecision: 0 },
    { symbol: "DOGEUSDT", price: 0.32, quantityPrecision: 0 },
  ];
  let sequence = 0;
  let stopped = false;

  const emitOne = () => {
    const item = symbols[Math.floor(random() * symbols.length)] ?? symbols[0];
    item.price *= 1 + (random() - 0.5) * 0.006;
    const orderSide: LiquidationOrderSide = random() < 0.54 ? "SELL" : "BUY";
    const heavyTail = random() ** 3;
    const targetNotional = 600 + heavyTail * 180_000 + (random() > 0.975 ? 650_000 * random() : 0);
    const quantity = quantityFor(targetNotional, item.price, item.quantityPrecision);
    const notional = quantity * item.price;
    const now = Date.now();
    sequence += 1;
    onEvent({
      id: `synthetic:${now}:${sequence}`,
      source: "synthetic",
      symbol: item.symbol,
      orderSide,
      positionSide: orderSide === "SELL" ? "LONG" : "SHORT",
      status: "FILLED",
      price: Number(item.price.toFixed(item.price > 10 ? 2 : 5)),
      averagePrice: Number(item.price.toFixed(item.price > 10 ? 2 : 5)),
      quantity,
      filledQuantity: quantity,
      notional,
      eventTime: now,
      tradeTime: now,
      synthetic: true,
    });
  };

  const tick = () => {
    if (stopped) return;
    emitOne();
    if (random() > 0.72) emitOne();
  };

  tick();
  const timer = setInterval(tick, options.intervalMs ?? 900);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
