import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildShareUrl, type ShareState } from "./share-state";
import { DEFAULT_ADVANCED_CHART_TYPE_CONFIGS } from "@/features/chart/lib/chart-types";
import { DEFAULT_WORKSPACE_SYNC_SETTINGS } from "@/features/workspace/workspace-layout";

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
    version: 1,
    chart: {
      symbol: { source: "bybit", ticker: "ETHUSDT" },
      period: "1H",
      chartType: "renko",
      chartTypeConfigs: DEFAULT_ADVANCED_CHART_TYPE_CONFIGS,
      indicators: { main: ["EMA"], sub: ["RSI"], params: { EMA: [21], RSI: [14] } },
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
    expect(storage.getItem(`${PREFIX}workspace.layout`)).toBe(JSON.stringify("2x1"));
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
});
