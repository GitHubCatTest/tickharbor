import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SHARE_CHART_SETTINGS,
  SHARE_STATE_VERSION,
  buildShareUrl,
  type ShareState,
} from "./share-state";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "@/features/chart/lib/chart-types";
import { DEFAULT_WORKSPACE_SYNC_SETTINGS } from "@/features/workspace/workspace-layout";
import { registerLiveDrawingCollector } from "@/core/headless/utils/liveDrawingRegistry";

const PREFIX = "tickharbor:chart:";

let shareLink: typeof import("./share-link");

beforeAll(async () => {
  // klinecharts inspects window.navigator at module evaluation time, even in
  // Node-backed tests. Install the minimal browser global before dynamically
  // importing the persistence adapter under test.
  vi.stubGlobal("window", { navigator: { userAgent: "vitest" } });
  shareLink = await import("./share-link");
});


class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  clear() {
    this.data.clear();
  }
}

function fixture(): ShareState {
  return {
    version: SHARE_STATE_VERSION,
    chart: {
      symbol: { source: "bybit", ticker: "ETHUSDT" },
      period: "1H",
      chartType: "renko",
      chartTypeConfigs: DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
      indicators: { main: ["EMA"], sub: ["RSI"], params: { EMA: [21], RSI: [14] } },
      settings: {
        ...DEFAULT_SHARE_CHART_SETTINGS,
        candleUpColor: "#109968",
        compareRule: "previous_close",
        showGrid: false,
        priceAxisType: "logarithm",
        tooltipShowRule: "follow_cross",
      },
      // The current chart state is explicit even when empty: sharing a chart
      // with no compare series must clear, rather than preserve, the receiver's.
      compareSeries: [],
    },
    workspace: {
      layout: "2x1",
      cells: [
        {
          id: "chart-1",
          symbol: { source: "bybit", ticker: "ETHUSDT" },
          period: { span: 1, type: "hour", label: "1H" },
        },
      ],
      sync: { ...DEFAULT_WORKSPACE_SYNC_SETTINGS, symbol: true },
      ratios: { "2x1": { columns: [0.5, 0.5], rows: [1] } },
    },
  };
}

describe("share link persistence", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("collects durable chart and workspace state into a shareable URL", () => {
    const state = fixture();
    shareLink.applyShareState(state);
    const collected = shareLink.collectShareState();
    expect(collected).toEqual(state);
    const url = shareLink.createCurrentShareUrl("https://terminal.test/chart");
    expect(url).toContain("#s=");
    expect(url).toContain("symbol=BYBIT%3AETHUSDT");
  });

  it("carries hidden indicator visibility end to end through browser storage", () => {
    const state = fixture();
    state.chart.indicators.visibility = { sub_RSI: false };
    shareLink.applyShareState(state);

    const stored = JSON.parse(storage.getItem(`${PREFIX}indicators`)!) as {
      visibility?: Record<string, boolean>;
    };
    expect(stored.visibility).toEqual({ sub_RSI: false });

    const collected = shareLink.collectShareState();
    expect(collected).toEqual(state);
    expect(collected?.chart.indicators.visibility).toEqual({ sub_RSI: false });
  });

  it("consumes a valid shared hash, writes validated state, and removes the hash", () => {
    const state = fixture();
    const sharedUrl = buildShareUrl("https://terminal.test/chart", state);
    const url = new URL(sharedUrl);
    const replaceState = vi.fn((_state: unknown, _title: string, nextUrl: URL) => {
      url.hash = nextUrl.hash;
    });
    vi.stubGlobal("window", {
      location: { href: sharedUrl, hash: url.hash },
      history: { replaceState },
    });

    const errors = shareLink.consumeShareStateFromLocation();
    expect(errors).toEqual([]);
    expect(replaceState).toHaveBeenCalledOnce();
    expect(replaceState.mock.calls[0][2].hash).toBe("");
    expect(storage.getItem(`${PREFIX}symbol`)).toBe(JSON.stringify(state.chart.symbol));
    expect(storage.getItem(`${PREFIX}period`)).toBe(JSON.stringify("1H"));
    expect(storage.getItem(`${PREFIX}settings`)).toBe(JSON.stringify(state.chart.settings));
    expect(storage.getItem(`${PREFIX}workspace.layout`)).toBe(JSON.stringify("2x1"));
  });

  it("merges missing persisted settings over defaults and omits unknown future keys", () => {
    const state = fixture();
    shareLink.applyShareState(state);
    storage.setItem(
      `${PREFIX}settings`,
      JSON.stringify({ showGrid: false, reverseCoordinate: true, futureSetting: "ignored" }),
    );

    const collected = shareLink.collectShareState();
    expect(collected).not.toBeNull();
    expect(collected?.chart.settings).toEqual({
      ...DEFAULT_SHARE_CHART_SETTINGS,
      showGrid: false,
      reverseCoordinate: true,
    });
  });

  it("fails closed instead of sharing malformed persisted settings", () => {
    const state = fixture();
    shareLink.applyShareState(state);
    storage.setItem(`${PREFIX}settings`, JSON.stringify({ showGrid: "not-a-boolean" }));

    expect(shareLink.collectShareState()).toBeNull();
    expect(shareLink.createCurrentShareUrl("https://terminal.test/chart")).toBeNull();
  });

  it("does not overwrite existing settings when consuming a migrated v1 link", () => {
    const state = fixture();
    const sharedUrl = buildShareUrl("https://terminal.test/chart", state);
    const encoded = new URL(sharedUrl).hash.slice(3);
    const bytes = Uint8Array.from(
      atob(encoded.replaceAll("-", "+").replaceAll("_", "/")),
      (char) => char.charCodeAt(0),
    );
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    payload.v = 1;
    delete payload.cs;
    delete payload.cmp;
    const legacyEncoded = btoa(JSON.stringify(payload))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    const legacyUrl = sharedUrl.replace(encoded, legacyEncoded);

    const existingSettings = {
      ...DEFAULT_SHARE_CHART_SETTINGS,
      showCrosshair: false,
      candleDownColor: "#AA3355",
    };
    storage.setItem(`${PREFIX}settings`, JSON.stringify(existingSettings));
    const url = new URL(legacyUrl);
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { href: legacyUrl, hash: url.hash },
      history: { replaceState },
    });

    const errors = shareLink.consumeShareStateFromLocation();
    expect(errors).toEqual([]);
    expect(storage.getItem(`${PREFIX}symbol`)).toBe(JSON.stringify(state.chart.symbol));
    expect(storage.getItem(`${PREFIX}settings`)).toBe(JSON.stringify(existingSettings));
  });

  it("does not mutate storage for malformed shared hashes", () => {
    const href = "https://terminal.test/chart#s=not***base64";
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { href, hash: "#s=not***base64" },
      history: { replaceState },
    });

    const errors = shareLink.consumeShareStateFromLocation();
    expect(errors.length).toBeGreaterThan(0);
    expect(replaceState).toHaveBeenCalledOnce();
    expect(storage.getItem(`${PREFIX}symbol`)).toBeNull();
    expect(storage.getItem(`${PREFIX}workspace.layout`)).toBeNull();
  });

  it("collects exact registered live drawings into the share state", () => {
    const state = fixture();
    shareLink.applyShareState(state);
    const drawings = [
      {
        name: "segment",
        points: [
          { timestamp: 1_700_000_000_000, dataIndex: 10, value: 100 },
          { timestamp: 1_700_000_600_000, dataIndex: 20, value: 120 },
        ],
        styles: { line: { color: "#fff", size: 2 } },
        visible: true,
      },
    ];
    const unregister = registerLiveDrawingCollector(
      { ticker: "ETHUSDT", source: "bybit", period: { label: "1H" } },
      () => drawings,
    );
    try {
      expect(shareLink.collectShareState()?.chart.drawings).toEqual(drawings);
    } finally {
      unregister();
    }
  });

  it("writes a context-bound one-shot drawing handoff when applying a share", () => {
    const state = fixture();
    state.chart.drawings = [
      {
        name: "horizontalRayLine",
        points: [{ timestamp: 1_700_000_000_000, dataIndex: 10, value: 100 }],
        lock: true,
      },
    ];
    shareLink.applyShareState(state);
    const handoff = JSON.parse(storage.getItem(`${PREFIX}share.drawings`) ?? "null");
    expect(handoff).toMatchObject({
      version: 1,
      ticker: "ETHUSDT",
      source: "bybit",
      period: "1H",
      drawings: state.chart.drawings,
    });
  });

});
