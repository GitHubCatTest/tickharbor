import { describe, expect, it } from "vitest";
import {
  BacktestLabValidationError,
  createStrategyFromParameters,
  isValidStrategyParameterSet,
  parseParameterValues,
} from "./backtesting-lab-config";

describe("backtesting lab parameter parsing", () => {
  it("parses comma and whitespace separated numeric sweep values in order", () => {
    expect(
      parseParameterValues("5, 10\n20", {
        key: "fastPeriod",
        label: "Fast period",
        defaultText: "10",
        integer: true,
      }),
    ).toEqual([5, 10, 20]);
  });

  it("rejects malformed, non-integer, and out-of-range values with clear labels", () => {
    const definition = {
      key: "period",
      label: "RSI period",
      defaultText: "14",
      integer: true,
      min: 2,
      max: 200,
    };
    expect(() => parseParameterValues("abc", definition)).toThrow("RSI period");
    expect(() => parseParameterValues("2.5", definition)).toThrow("integer");
    expect(() => parseParameterValues("1", definition)).toThrow("at least 2");
  });

  it("recognizes invalid crossover orderings before running a sweep", () => {
    expect(
      isValidStrategyParameterSet("sma-cross", { fastPeriod: 30, slowPeriod: 10 }),
    ).toBe(false);
    expect(
      isValidStrategyParameterSet("sma-cross", { fastPeriod: 10, slowPeriod: 30 }),
    ).toBe(true);
    expect(
      createStrategyFromParameters(
        "rsi-mean-reversion",
        { period: 14, oversold: 30, exitLevel: 50, overbought: 70 },
        false,
      ).name,
    ).toContain("RSI");
  });

  it("carries localizable error keys, interpolation params, and target fields", () => {
    const definition = {
      key: "oversold",
      label: "Oversold",
      defaultText: "30",
      min: 1,
    };

    try {
      parseParameterValues("abc", definition);
      expect.unreachable("non-numeric input should throw");
    } catch (cause) {
      expect(cause).toBeInstanceOf(BacktestLabValidationError);
      const error = cause as BacktestLabValidationError;
      expect(error.translationKey).toBe("bt.lab.errors.nonNumericValue");
      expect(error.translationParams).toEqual({ label: "Oversold", value: "abc" });
      expect(error.field).toBe("oversold");
      // The English fallback remains useful in logs and existing callers.
      expect(error.message).toContain("Oversold");
    }
  });
});
