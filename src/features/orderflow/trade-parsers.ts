import type { TradePrint, TradeSide } from "./types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeSide(value: unknown): TradeSide | null {
  if (typeof value !== "string") return null;
  const side = value.toLowerCase();
  return side === "buy" || side === "sell" ? side : null;
}

function printOf(
  id: unknown,
  priceValue: unknown,
  sizeValue: unknown,
  side: TradeSide | null,
  timestampValue: unknown,
  fallbackId: string,
): TradePrint | null {
  const price = finiteNumber(priceValue);
  const size = finiteNumber(sizeValue);
  const timestamp = finiteNumber(timestampValue);
  if (!side || price == null || size == null || timestamp == null) return null;
  if (price <= 0 || size <= 0 || timestamp < 0) return null;
  return {
    id: id == null ? fallbackId : String(id),
    price,
    size,
    side,
    timestamp,
  };
}

function sameTicker(actual: unknown, expected: string): boolean {
  return typeof actual !== "string" || actual.toUpperCase() === expected.toUpperCase();
}

function sameText(actual: unknown, expected: string): boolean {
  return typeof actual === "string" && actual.toUpperCase() === expected.toUpperCase();
}

export function parseBinanceAggTrade(raw: unknown, ticker: string): TradePrint[] {
  let message = asRecord(raw);
  const nested = asRecord(message?.data);
  if (nested && typeof message?.stream === "string") message = nested;
  if (!message || message.e !== "aggTrade" || !sameTicker(message.s, ticker)) return [];

  const timestamp = finiteNumber(message.T);
  const print = printOf(
    message.a,
    message.p,
    message.q,
    message.m === true ? "sell" : message.m === false ? "buy" : null,
    timestamp,
    `binance-${timestamp ?? "0"}`,
  );
  return print ? [print] : [];
}

export function parseBybitPublicTrade(raw: unknown, ticker: string): TradePrint[] {
  const message = asRecord(raw);
  if (!message || !sameText(message.topic, `publicTrade.${ticker}`) || !Array.isArray(message.data)) {
    return [];
  }

  return message.data.flatMap((item, index) => {
    const trade = asRecord(item);
    if (!trade) return [];
    const timestamp = finiteNumber(trade.T);
    const print = printOf(
      trade.i,
      trade.p,
      trade.v,
      normalizeSide(trade.S),
      timestamp,
      `bybit-${timestamp ?? "0"}-${index}`,
    );
    return print ? [print] : [];
  });
}

export function parseOkxTrade(raw: unknown, ticker: string): TradePrint[] {
  const message = asRecord(raw);
  const arg = asRecord(message?.arg);
  if (
    !message ||
    arg?.channel !== "trades" ||
    !sameText(arg.instId, ticker) ||
    !Array.isArray(message.data)
  ) {
    return [];
  }

  return message.data.flatMap((item, index) => {
    const trade = asRecord(item);
    if (!trade) return [];
    const timestamp = finiteNumber(trade.ts);
    const print = printOf(
      trade.tradeId,
      trade.px,
      trade.sz,
      normalizeSide(trade.side),
      timestamp,
      `okx-${timestamp ?? "0"}-${index}`,
    );
    return print ? [print] : [];
  });
}


export function parseKrakenTrade(raw: unknown, ticker: string): TradePrint[] {
  const message = asRecord(raw);
  if (!message || message.channel !== "trade" || !Array.isArray(message.data)) {
    return [];
  }

  return message.data.flatMap((item, index) => {
    const trade = asRecord(item);
    if (!trade || !sameTicker(trade.symbol, ticker)) return [];
    const timestampValue = trade.timestamp;
    const timestamp =
      typeof timestampValue === "string"
        ? Date.parse(timestampValue)
        : finiteNumber(timestampValue);
    const print = printOf(
      trade.trade_id,
      trade.price,
      trade.qty,
      normalizeSide(trade.side),
      timestamp,
      `kraken-${timestamp ?? "0"}-${index}`,
    );
    return print ? [print] : [];
  });
}

export function parseHyperliquidTrade(raw: unknown, coin: string): TradePrint[] {
  const message = asRecord(raw);
  if (!message || message.channel !== "trades" || !Array.isArray(message.data)) {
    return [];
  }

  return message.data.flatMap((item, index) => {
    const trade = asRecord(item);
    if (!trade || !sameText(trade.coin, coin)) return [];
    const timestamp = finiteNumber(trade.time);
    const tid = trade.tid == null ? null : String(trade.tid);
    const fallbackId = tid == null
      ? `hyperliquid-${timestamp ?? "0"}-${index}`
      : `hyperliquid-${timestamp ?? "0"}-${coin}-${tid}`;
    const print = printOf(
      fallbackId,
      trade.px,
      trade.sz,
      trade.side === "B" ? "buy" : trade.side === "A" ? "sell" : null,
      timestamp,
      fallbackId,
    );
    return print ? [print] : [];
  });
}

export function parseBitgetTrade(raw: unknown, ticker: string): TradePrint[] {
  const message = asRecord(raw);
  const arg = asRecord(message?.arg);
  if (
    !message ||
    arg?.channel !== "trade" ||
    !sameText(arg.instId, ticker) ||
    !Array.isArray(message.data)
  ) {
    return [];
  }

  return message.data.flatMap((item, index) => {
    const trade = asRecord(item);
    if (!trade) return [];
    const timestamp = finiteNumber(trade.ts);
    const print = printOf(
      trade.tradeId,
      trade.price ?? trade.px,
      trade.size ?? trade.sz,
      normalizeSide(trade.side),
      timestamp,
      `bitget-${timestamp ?? "0"}-${index}`,
    );
    return print ? [print] : [];
  });
}
