import { notifyListeners, removeLatestListener } from "./ws";
import type {
  DataSource,
  DepthLevel,
  DepthSnapshot,
  KLineData,
  PartialSymbolInfo,
  SymbolInfo,
  TerminalPeriod,
} from "./types";

/**
 * Offline synthetic source — deterministic random-walk candles plus a live
 * tick generator. Demonstrates the registry's ability to host more than one
 * source and provides a fully offline fallback (prefixed with "SIM:").
 */
const SYMBOLS: PartialSymbolInfo[] = [
  {
    ticker: "SIM:TREND",
    name: "Simulated Uptrend",
    pricePrecision: 2,
    volumePrecision: 2,
    metadata: { baseAsset: "SIM", quoteAsset: "USD", marketType: "spot", tickSize: 0.01, stepSize: 0.01, venueSymbol: "SIM:TREND", status: "trading" },
  },
  {
    ticker: "SIM:RANGE",
    name: "Simulated Range",
    pricePrecision: 2,
    volumePrecision: 2,
    metadata: { baseAsset: "SIM", quoteAsset: "USD", marketType: "spot", tickSize: 0.01, stepSize: 0.01, venueSymbol: "SIM:RANGE", status: "trading" },
  },
  {
    ticker: "SIM:VOLATILE",
    name: "Simulated Volatile",
    pricePrecision: 2,
    volumePrecision: 2,
    metadata: { baseAsset: "SIM", quoteAsset: "USD", marketType: "spot", tickSize: 0.01, stepSize: 0.01, venueSymbol: "SIM:VOLATILE", status: "trading" },
  },
];

function periodMs(period: TerminalPeriod): number {
  const unit: Record<string, number> = {
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 604_800_000,
    month: 2_592_000_000,
    year: 31_536_000_000,
  };
  return (unit[period.type] ?? 86_400_000) * period.span;
}

function seedFor(ticker: string): { base: number; drift: number; vol: number } {
  switch (ticker) {
    case "SIM:TREND":
      return { base: 100, drift: 0.0008, vol: 0.012 };
    case "SIM:VOLATILE":
      return { base: 500, drift: 0, vol: 0.05 };
    default:
      return { base: 250, drift: 0, vol: 0.018 };
  }
}

export class SyntheticDataSource implements DataSource {
  readonly id = "synthetic";
  readonly label = "Simulated";

  private streams = new Map<
    string,
    {
      timer: ReturnType<typeof setInterval>;
      callbacks: Set<(data: KLineData) => void>;
      refCount: number;
    }
  >();
  private last = new Map<string, KLineData>();

  async listFilteredSymbols(search: string): Promise<PartialSymbolInfo[]> {
    const q = search.trim().toUpperCase();
    return q ? SYMBOLS.filter((s) => s.ticker.includes(q)) : SYMBOLS;
  }

  async searchSymbols(search: string): Promise<PartialSymbolInfo[]> {
    return this.listFilteredSymbols(search);
  }

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    from: number,
    to: number,
  ): Promise<KLineData[]> {
    const step = periodMs(period);
    const { base, drift, vol } = seedFor(symbol.ticker);
    const count = 800;
    const out: KLineData[] = [];
    let price = base;

    const startTs = to - count * step;
    for (let i = 0; i < count; i++) {
      const timestamp = startTs + i * step;
      const open = price;
      const shock = (Math.random() - 0.5) * 2 * vol;
      const close = Math.max(0.01, open * (1 + drift + shock));
      const high = Math.max(open, close) * (1 + Math.random() * vol * 0.6);
      const low = Math.min(open, close) * (1 - Math.random() * vol * 0.6);
      const volume = 500 + Math.random() * 5000;
      out.push({ timestamp, open, high, low, close, volume, turnover: volume * close });
      price = close;
    }
    this.last.set(symbol.ticker, out[out.length - 1]);
    return out.filter(
      (bar) => bar.timestamp < to && (from <= 0 || bar.timestamp >= from),
    );
  }

  private streamKey(symbol: SymbolInfo, period: TerminalPeriod): string {
    return `${symbol.ticker}|${periodMs(period)}`;
  }

  subscribe(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    callback: (data: KLineData) => void,
  ): void {
    const key = this.streamKey(symbol, period);
    const existing = this.streams.get(key);
    if (existing) {
      existing.callbacks.add(callback);
      existing.refCount += 1;
      return;
    }

    const callbacks = new Set<(data: KLineData) => void>([callback]);
    const step = periodMs(period);
    const { vol } = seedFor(symbol.ticker);

    const timer = setInterval(() => {
      const prev = this.last.get(symbol.ticker);
      if (!prev) return;
      const now = Date.now();
      const barStart = Math.floor(now / step) * step;
      const isNewBar = barStart > prev.timestamp;
      const shock = (Math.random() - 0.5) * 2 * vol * 0.3;
      const close = Math.max(0.01, prev.close * (1 + shock));
      const bar: KLineData = isNewBar
        ? {
            timestamp: barStart,
            open: prev.close,
            high: Math.max(prev.close, close),
            low: Math.min(prev.close, close),
            close,
            volume: 100 + Math.random() * 500,
            turnover: 0,
          }
        : {
            ...prev,
            close,
            high: Math.max(prev.high, close),
            low: Math.min(prev.low, close),
            volume: (prev.volume ?? 0) + Math.random() * 50,
          };
      this.last.set(symbol.ticker, bar);
      notifyListeners(callbacks, bar);
    }, 1000);

    this.streams.set(key, { timer, callbacks, refCount: 1 });
  }

  unsubscribe(symbol: SymbolInfo, period: TerminalPeriod): void {
    const key = this.streamKey(symbol, period);
    const stream = this.streams.get(key);
    if (!stream) return;
    stream.refCount -= 1;
    if (stream.refCount > 0) {
      removeLatestListener(stream.callbacks);
      return;
    }
    clearInterval(stream.timer);
    this.streams.delete(key);
  }

  subscribeDepth(
    symbol: SymbolInfo,
    callback: (depth: DepthSnapshot) => void,
  ): () => void {
    const tick = () => {
      const mid = this.last.get(symbol.ticker)?.close ?? 100;
      const step = mid * 0.0004;
      const bids: DepthLevel[] = [];
      const asks: DepthLevel[] = [];
      let bp = mid;
      let ap = mid;
      for (let i = 0; i < 20; i++) {
        bp -= step * (0.5 + Math.random());
        ap += step * (0.5 + Math.random());
        const size = () => Number((Math.random() * 8 + 0.4).toFixed(3));
        bids.push([Number(bp.toFixed(2)), size()]);
        asks.push([Number(ap.toFixed(2)), size()]);
      }
      callback({ bids, asks });
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }
}
