import { describe, expect, it } from "vitest";
import { buildLabConfiguration } from "./backtesting-lab";
import {
  BacktestLabValidationError,
  createDefaultParameterTextState,
} from "./backtesting-lab-config";

type BuildArgs = Parameters<typeof buildLabConfiguration>[0];

function makeArgs(overrides: Partial<BuildArgs> = {}): BuildArgs {
  return {
    strategyId: "sma-cross",
    parameterText: createDefaultParameterTextState(),
    initialCashInput: "10000",
    feePctInput: "0.05",
    slippagePctInput: "0.02",
    positionSizingInput: "percent-of-equity",
    positionSizeInput: "95",
    allowShort: true,
    requireFirstValuesValid: false,
    fieldLabels: {
      initialCash: "Initial cash",
      feePct: "Fee %",
      slippagePct: "Slippage %",
      positionSize: "Position size",
    },
    parameterLabels: {
      fastPeriod: "Fast MA",
      slowPeriod: "Slow MA",
      period: "RSI period",
      oversold: "Oversold",
      exitLevel: "Exit level",
      overbought: "Overbought",
    },
    ...overrides,
  };
}

function captureValidationError(build: () => unknown): BacktestLabValidationError {
  try {
    build();
  } catch (cause) {
    expect(cause).toBeInstanceOf(BacktestLabValidationError);
    return cause as BacktestLabValidationError;
  }
  throw new Error("Expected configuration validation to fail.");
}

describe("buildLabConfiguration", () => {
  it("counts unique sweep candidates, duplicates, and constraint-filtered combinations", () => {
    const parameterText = createDefaultParameterTextState();
    parameterText["sma-cross"] = {
      fastPeriod: "10, 10, 20",
      slowPeriod: "30, 40",
    };

    const configuration = buildLabConfiguration(makeArgs({ parameterText }));
    expect(configuration.totalCombinationCount).toBe(4);
    expect(configuration.combinationCount).toBe(4);
    expect(configuration.invalidCombinationCount).toBe(0);
    expect(configuration.duplicateValueCount).toBe(1);
  });

  it("reports the browser sweep cap as a localizable validation error", () => {
    const values = Array.from({ length: 12 }, (_, index) => String(index + 2)).join(",");
    const parameterText = createDefaultParameterTextState();
    parameterText["sma-cross"] = { fastPeriod: values, slowPeriod: values };

    const error = captureValidationError(() =>
      buildLabConfiguration(makeArgs({ parameterText })),
    );
    expect(error.translationKey).toBe("bt.lab.errors.sweepCap");
    expect(error.translationParams).toEqual({ count: 144, max: 100 });
  });

  it("caps percent-of-equity sizing at 100% in the simplified local simulator", () => {
    const error = captureValidationError(() =>
      buildLabConfiguration(makeArgs({ positionSizeInput: "101" })),
    );
    expect(error.translationKey).toBe("bt.lab.errors.percentSizeTooHigh");
    expect(error.field).toBe("positionSize");
  });

  it("explains invalid first-value crossover ordering for single runs", () => {
    const parameterText = createDefaultParameterTextState();
    parameterText["sma-cross"] = { fastPeriod: "30", slowPeriod: "10" };

    const error = captureValidationError(() =>
      buildLabConfiguration(makeArgs({ parameterText, requireFirstValuesValid: true })),
    );
    expect(error.translationKey).toBe("bt.lab.errors.crossoverOrder");
    expect(error.field).toBe("fastPeriod");
  });
});
