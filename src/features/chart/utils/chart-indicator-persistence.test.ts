import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadPersistedIndicators,
  savePersistedIndicatorLists,
  savePersistedIndicatorParams,
  savePersistedIndicatorVisibility,
} from "./chart-indicator-persistence";

const KEY = "tickharbor:chart:indicators";

function installStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  } as Storage;
}

let storage: Storage;

describe("chart indicator persistence", () => {
  beforeEach(() => {
    storage = installStorage();
    vi.stubGlobal("localStorage", storage);
  });

  it("uses defaults only when no durable state exists", () => {
    expect(loadPersistedIndicators()).toEqual({ main: ["MA"], sub: ["VOL"], params: {} });
  });

  it("preserves deliberately empty main and sub indicator lists", () => {
    savePersistedIndicatorLists([], []);
    expect(loadPersistedIndicators()).toEqual({ main: [], sub: [], params: {} });
  });

  it("sanitizes malformed names, duplicate entries, and non-finite params from corrupt storage", () => {
    storage.setItem(KEY, JSON.stringify({
      main: ["MA", "", "MA", 42, "EMA"],
      sub: "not-an-array",
      params: {
        MA: [20, 30],
        bad: [Number.NaN],
        missing: "x",
        __proto__: [1],
      },
    }));
    const loaded = loadPersistedIndicators();
    expect(loaded.main).toEqual(["MA", "EMA"]);
    expect(loaded.sub).toEqual(["VOL"]);
    expect(loaded.params).toEqual({ MA: [20, 30] });
    expect(Object.prototype.polluted).toBeUndefined();
  });

  it("round trips params and stores defensive copies", () => {
    savePersistedIndicatorParams("RSI_TV", [14, 14]);
    expect(loadPersistedIndicators().params.RSI_TV).toEqual([14, 14]);
    storage.setItem(KEY, JSON.stringify({ main: [], sub: [], params: { RSI_TV: [14, 14] } }));
    const loaded = loadPersistedIndicators();
    loaded.params.RSI_TV.push(99);
    expect(loadPersistedIndicators().params.RSI_TV).toEqual([14, 14]);
  });

  it("round trips sparse visibility overrides without disturbing other fields", () => {
    savePersistedIndicatorParams("MA", [20]);
    savePersistedIndicatorVisibility({ sub_RSI: false, main_MA: false });
    const loaded = loadPersistedIndicators();
    expect(loaded.visibility).toEqual({ sub_RSI: false, main_MA: false });
    expect(loaded.params).toEqual({ MA: [20] });

    // Un-hiding everything removes the optional key entirely.
    savePersistedIndicatorVisibility({});
    expect(loadPersistedIndicators().visibility).toBeUndefined();
    expect(loadPersistedIndicators().params).toEqual({ MA: [20] });
  });

  it("drops malformed visibility entries and true defaults from corrupt storage", () => {
    storage.setItem(KEY, JSON.stringify({
      main: ["MA"],
      sub: ["VOL"],
      params: {},
      visibility: {
        sub_VOL: false,
        main_MA: true,
        VOL: false,
        "sub_": false,
        sub_RSI: "hidden",
      },
    }));
    const loaded = loadPersistedIndicators();
    expect(loaded.visibility).toEqual({ sub_VOL: false });
    expect(Object.prototype.polluted).toBeUndefined();
  });

  it("omits the visibility key for legacy persisted state that predates it", () => {
    storage.setItem(KEY, JSON.stringify({ main: ["MA"], sub: ["VOL"], params: {} }));
    expect(loadPersistedIndicators().visibility).toBeUndefined();
  });
});
