import { describe, expect, it } from "vitest";
import { DEFAULT_PERIODS } from "@/core/headless/data/periods";
import { binancePeriodPlan } from "./binance";
import { bitgetPeriodPlan } from "./bitget";
import { bybitPeriodPlan } from "./bybit";
import { hyperliquidPeriodPlan } from "./hyperliquid";
import { krakenPeriodPlan } from "./kraken";
import { okxPeriodPlan } from "./okx";
import type { CandleBucket } from "./candles";
import type { NativePeriodPlan } from "./period-plan";
import type { TerminalPeriod } from "./types";

/**
 * Venue timeframe governance: every canonical terminal period must be exactly
 * representable on every integrated venue — either through a documented
 * venue-native interval or through deterministic client aggregation of a
 * documented native base. A plan may never name an invented native interval
 * nor silently substitute a different timeframe.
 */

interface VenueSpec {
  id: string;
  plan: (period: TerminalPeriod) => NativePeriodPlan<unknown>;
  /** Documented native REST interval identifiers for this venue. */
  nativeRest: ReadonlySet<unknown>;
  /** Documented native websocket interval identifiers for this venue. */
  nativeWs: ReadonlySet<unknown>;
}

const VENUES: VenueSpec[] = [
  {
    id: "binance",
    plan: binancePeriodPlan,
    // https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market
    nativeRest: new Set(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"]),
    nativeWs: new Set(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"]),
  },
  {
    id: "bybit",
    plan: bybitPeriodPlan,
    // https://bybit-exchange.github.io/docs/v5/market/kline
    nativeRest: new Set(["1", "3", "5", "15", "30", "60", "120", "240", "360", "720", "D", "W", "M"]),
    nativeWs: new Set(["1", "3", "5", "15", "30", "60", "120", "240", "360", "720", "D", "W", "M"]),
  },
  {
    id: "bitget",
    plan: bitgetPeriodPlan,
    // https://www.bitget.com/docs/catalog/classic-spot-market/classic-spot-market
    nativeRest: new Set(["1min", "3min", "5min", "15min", "30min", "1h", "4h", "6h", "12h", "1day", "1week", "1M"]),
    nativeWs: new Set(["candle1m", "candle3m", "candle5m", "candle15m", "candle30m", "candle1H", "candle4H", "candle6H", "candle12H", "candle1D", "candle1W", "candle1M"]),
  },
  {
    id: "okx",
    plan: okxPeriodPlan,
    // https://www.okx.com/docs-v5/en/ (candlesticks; UTC-aligned variants only)
    nativeRest: new Set(["1m", "3m", "5m", "15m", "30m", "1H", "2H", "4H", "6Hutc", "12Hutc", "1Dutc", "1Wutc", "1Mutc"]),
    nativeWs: new Set(["candle1m", "candle3m", "candle5m", "candle15m", "candle30m", "candle1H", "candle2H", "candle4H", "candle6Hutc", "candle12Hutc", "candle1Dutc", "candle1Wutc", "candle1Mutc"]),
  },
  {
    id: "kraken",
    plan: krakenPeriodPlan,
    // https://docs.kraken.com/api-reference/market-data/get-ohlc-data
    // 21600 (15 days) is deliberately absent: it is not a calendar month.
    nativeRest: new Set([1, 5, 15, 30, 60, 240, 1440, 10080]),
    nativeWs: new Set([1, 5, 15, 30, 60, 240, 1440, 10080]),
  },
  {
    id: "hyperliquid",
    plan: hyperliquidPeriodPlan,
    // https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint
    nativeRest: new Set(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "8h", "12h", "1d", "3d", "1w", "1M"]),
    nativeWs: new Set(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "8h", "12h", "1d", "3d", "1w", "1M"]),
  },
];

function periodMinutes(period: TerminalPeriod): number | null {
  switch (period.type) {
    case "minute":
      return period.span;
    case "hour":
      return period.span * 60;
    case "day":
      return period.span * 1440;
    default:
      return null;
  }
}

describe("venue timeframe governance", () => {
  it("covers every canonical terminal period on every venue without throwing", () => {
    for (const venue of VENUES) {
      for (const period of DEFAULT_PERIODS) {
        expect(() => venue.plan(period), `${venue.id} ${period.label}`).not.toThrow();
      }
    }
  });

  it("only ever requests documented native base intervals", () => {
    for (const venue of VENUES) {
      for (const period of DEFAULT_PERIODS) {
        const plan = venue.plan(period);
        expect(
          venue.nativeRest.has(plan.rest),
          `${venue.id} REST base ${String(plan.rest)} for ${period.label} is not a documented native interval`,
        ).toBe(true);
        expect(
          venue.nativeWs.has(plan.ws),
          `${venue.id} WS base ${String(plan.ws)} for ${period.label} is not a documented native interval`,
        ).toBe(true);
      }
    }
  });

  it("aggregation buckets exactly match the requested period width", () => {
    for (const venue of VENUES) {
      for (const period of DEFAULT_PERIODS) {
        const plan = venue.plan(period);
        if (!plan.bucket) continue;
        const minutes = periodMinutes(period);
        if (minutes !== null) {
          // Fixed targets: the bucket must be exactly the requested width and
          // the base must evenly divide it (no straddling base candles).
          expect(plan.bucket.kind, `${venue.id} ${period.label}`).toBe("fixed");
          const bucket = plan.bucket as Extract<CandleBucket, { kind: "fixed" }>;
          expect(bucket.intervalMs, `${venue.id} ${period.label}`).toBe(minutes * 60_000);
          expect(
            bucket.intervalMs % plan.baseMs,
            `${venue.id} ${period.label} base does not evenly divide its bucket`,
          ).toBe(0);
        } else {
          // Calendar targets must never be emulated with fixed-width buckets.
          expect(plan.bucket.kind, `${venue.id} ${period.label}`).toBe("calendar");
        }
      }
    }
  });

  it("marks native periods as bucketless only when the venue truly serves them", () => {
    // 45m and 3h are native on none of the integrated venues; if any plan
    // claims them natively, it is silently substituting a wrong timeframe.
    const neverNative: TerminalPeriod[] = [
      { span: 45, type: "minute", label: "45m" },
      { span: 10, type: "minute", label: "10m" },
      { span: 3, type: "hour", label: "3H" },
      { span: 1, type: "year", label: "Y" },
    ];
    for (const venue of VENUES) {
      for (const period of neverNative) {
        const plan = venue.plan(period);
        expect(
          plan.bucket,
          `${venue.id} claims ${period.label} is venue-native, but no integrated venue documents it`,
        ).toBeDefined();
      }
    }
  });

  it("aggregates calendar months only from day-or-finer fixed bases", () => {
    for (const venue of VENUES) {
      const monthPlan = venue.plan({ span: 1, type: "month", label: "M" });
      if (!monthPlan.bucket) continue;
      expect(monthPlan.bucket).toEqual({ kind: "calendar", unit: "month" });
      expect(monthPlan.baseMs).toBeLessThanOrEqual(86_400_000);
    }
  });
});
