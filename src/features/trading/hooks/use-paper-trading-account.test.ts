import { describe, expect, it } from "vitest";
import { getSharedPaperTradingAccount } from "./use-paper-trading-account";

describe("shared paper trading account", () => {
  it("returns one engine and adapter pair for a persistent account key", () => {
    const key = `test-shared-${Math.random().toString(36).slice(2)}`;
    const first = getSharedPaperTradingAccount({ persistenceKey: key });
    const second = getSharedPaperTradingAccount({ persistenceKey: key });
    expect(second.engine).toBe(first.engine);
    expect(second.adapter).toBe(first.adapter);
    expect(first.adapter.descriptor.venue).toBe("paper");
  });

  it("does not share explicitly non-persistent accounts", () => {
    const first = getSharedPaperTradingAccount({ persist: false });
    const second = getSharedPaperTradingAccount({ persist: false });
    expect(second.engine).not.toBe(first.engine);
    expect(second.adapter).not.toBe(first.adapter);
  });
});
