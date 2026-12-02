import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  BACKTEST_SWEEP_METRICS,
  createParameterSweepCombinations,
  runBacktest,
  runBacktestParameterSweep,
  type BacktestOptions,
  type BacktestResult,
  type BacktestSweepMetric,
  type BacktestSweepParameter,
  type BacktestSweepSummary,
  type OhlcvCandle,
} from "@/features/backtesting/engine";
import { BacktestingResultsPanel } from "./backtesting-results-panel";
import { ParameterSweepResults } from "./parameter-sweep-results";
import {
  createDefaultParameterTextState,
  createStrategyFromParameters,
  formatParameterSet,
  isValidStrategyParameterSet,
  parseNonNegativeField,
  parseParameterValues,
  parsePositiveField,
  STRATEGY_OPTIONS,
  STRATEGY_PARAMETER_DEFINITIONS,
  type BacktestStrategyId,
  type ParameterTextState,
} from "./backtesting-lab-config";

const MAX_SWEEP_COMBINATIONS = 100;

type PositionSizingInput = "percent-of-equity" | "fixed-quantity";

interface ParsedLabConfiguration {
  readonly firstValues: Record<string, number>;
  readonly sweepParameters: BacktestSweepParameter[];
  readonly combinationCount: number;
  readonly backtestOptions: BacktestOptions;
}

function buildLabConfiguration(args: {
  strategyId: BacktestStrategyId;
  parameterText: ParameterTextState;
  initialCashInput: string;
  feePctInput: string;
  slippagePctInput: string;
  positionSizingInput: PositionSizingInput;
  positionSizeInput: string;
  allowShort: boolean;
}): ParsedLabConfiguration {
  const initialCash = parsePositiveField(args.initialCashInput, "Initial cash");
  const feePct = parseNonNegativeField(args.feePctInput, "Fee percent");
  if (feePct > 25) throw new Error("Fee percent must be at most 25%.");
  const slippagePct = parseNonNegativeField(args.slippagePctInput, "Slippage percent");
  if (slippagePct >= 100) throw new Error("Slippage percent must be less than 100%.");
  const positionSize = parsePositiveField(args.positionSizeInput, "Position size");

  const definitions = STRATEGY_PARAMETER_DEFINITIONS[args.strategyId];
  const sweepParameters = definitions.map((definition) => ({
    key: definition.key,
    label: definition.label,
    values: parseParameterValues(
      args.parameterText[args.strategyId][definition.key] ?? definition.defaultText,
      definition,
    ),
  }));
  const combinations = createParameterSweepCombinations(
    sweepParameters,
    MAX_SWEEP_COMBINATIONS,
  );
  const validCombinationCount = combinations.filter((combination) =>
    isValidStrategyParameterSet(args.strategyId, combination.values),
  ).length;
  if (validCombinationCount === 0) {
    throw new Error("No valid strategy parameter combinations remain after constraints are applied.");
  }

  return {
    firstValues: Object.fromEntries(
      sweepParameters.map((parameter) => [parameter.key, parameter.values[0]]),
    ),
    sweepParameters,
    combinationCount: validCombinationCount,
    backtestOptions: {
      initialCash,
      feeRate: feePct / 100,
      slippageRate: slippagePct / 100,
      positionSizing:
        args.positionSizingInput === "fixed-quantity"
          ? { type: "fixed-quantity", quantity: positionSize }
          : { type: "percent-of-equity", fraction: positionSize / 100 },
      allowShort: args.allowShort,
      closeOnEnd: true,
    },
  };
}

function browserYield(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function ControlField({
  id,
  label,
  children,
  className,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <Label htmlFor={id} className="block truncate text-[11px] text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

const compactInputClass = "h-8 px-2 font-mono text-xs tabular-nums";
const compactSelectClass =
  "h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30";

export interface BacktestingLabPanelProps {
  /** Return the currently loaded chart candles at invocation time. */
  readonly loadCandles: () => OhlcvCandle[];
  readonly symbol: string;
  readonly period: string;
  /** Change this key when the underlying chart data identity changes. */
  readonly resetKey: string;
  readonly className?: string;
}

/**
 * Interactive local backtesting workbench. Sweeps intentionally run in small
 * deterministic browser slices and are educational in-sample simulations, not
 * a promise of future performance.
 */
export function BacktestingLabPanel({
  loadCandles,
  symbol,
  period,
  resetKey,
  className,
}: BacktestingLabPanelProps) {
  const id = useId();
  const [strategyId, setStrategyId] = useState<BacktestStrategyId>("sma-cross");
  const [parameterText, setParameterText] = useState<ParameterTextState>(() =>
    createDefaultParameterTextState(),
  );
  const [initialCashInput, setInitialCashInput] = useState("10000");
  const [feePctInput, setFeePctInput] = useState("0.05");
  const [slippagePctInput, setSlippagePctInput] = useState("0.02");
  const [positionSizingInput, setPositionSizingInput] =
    useState<PositionSizingInput>("percent-of-equity");
  const [positionSizeInput, setPositionSizeInput] = useState("95");
  const [allowShort, setAllowShort] = useState(true);
  const [optimize, setOptimize] = useState(false);
  const [metric, setMetric] = useState<BacktestSweepMetric>("netProfit");
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [singleResult, setSingleResult] = useState<BacktestResult | null>(null);
  const [sweepSummary, setSweepSummary] = useState<BacktestSweepSummary | null>(null);
  const [selectedCombinationIndex, setSelectedCombinationIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runningMode, setRunningMode] = useState<"single" | "sweep" | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runSequenceRef = useRef(0);

  const preview = useMemo(() => {
    try {
      return {
        error: null,
        configuration: buildLabConfiguration({
          strategyId,
          parameterText,
          initialCashInput,
          feePctInput,
          slippagePctInput,
          positionSizingInput,
          positionSizeInput,
          allowShort,
        }),
      };
    } catch (cause) {
      return {
        error: cause instanceof Error ? cause.message : "Invalid backtest configuration.",
        configuration: null,
      };
    }
  }, [
    allowShort,
    feePctInput,
    initialCashInput,
    parameterText,
    positionSizeInput,
    positionSizingInput,
    slippagePctInput,
    strategyId,
  ]);

  useEffect(() => {
    setSingleResult(null);
    setSweepSummary(null);
    setSelectedCombinationIndex(null);
    setProgress(null);
    setError(null);
  }, [resetKey]);

  useEffect(() => {
    setSingleResult(null);
    setSweepSummary(null);
    setSelectedCombinationIndex(null);
  }, [strategyId]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const updateParameter = useCallback(
    (key: string, value: string) => {
      setParameterText((current) => ({
        ...current,
        [strategyId]: {
          ...current[strategyId],
          [key]: value,
        },
      }));
    },
    [strategyId],
  );

  const cancelSweep = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const run = useCallback(async () => {
    if (runningMode) return;
    const mode = optimize ? "sweep" : "single";
    const runSequence = runSequenceRef.current + 1;
    runSequenceRef.current = runSequence;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrentRun = () => runSequenceRef.current === runSequence;

    setRunningMode(mode);
    setError(null);
    setProgress(mode === "sweep" ? { completed: 0, total: 0 } : null);
    try {
      const configuration = buildLabConfiguration({
        strategyId,
        parameterText,
        initialCashInput,
        feePctInput,
        slippagePctInput,
        positionSizingInput,
        positionSizeInput,
        allowShort,
      });
      const candles = loadCandles();
      if (candles.length < 40) {
        throw new Error("At least 40 loaded candles are recommended for a meaningful example backtest.");
      }

      // Let the running state paint before the first deterministic slice.
      await browserYield();
      if (!isCurrentRun()) return;

      const createStrategy = (values: Readonly<Record<string, number>>) => {
        try {
          return createStrategyFromParameters(strategyId, values, allowShort);
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : "invalid strategy parameters";
          throw new Error(`Invalid parameters (${formatParameterSet(values)}): ${detail}`);
        }
      };

      if (mode === "single") {
        const result = runBacktest(
          candles,
          createStrategy(configuration.firstValues),
          configuration.backtestOptions,
        );
        if (!isCurrentRun()) return;
        setSingleResult(result);
        setSweepSummary(null);
        setSelectedCombinationIndex(null);
      } else {
        setSingleResult(null);
        setSweepSummary(null);
        setProgress({ completed: 0, total: configuration.combinationCount });
        const summary = await runBacktestParameterSweep({
          candles,
          parameters: configuration.sweepParameters,
          createStrategy,
          backtestOptions: configuration.backtestOptions,
          metric,
          maxCombinations: MAX_SWEEP_COMBINATIONS,
          sliceSize: 2,
          includeCombination: (values) => isValidStrategyParameterSet(strategyId, values),
          signal: controller.signal,
          onProgress: ({ completed, total }) => {
            if (isCurrentRun()) setProgress({ completed, total });
          },
        });
        if (!isCurrentRun()) return;
        setSweepSummary(summary);
        setSelectedCombinationIndex(summary.best?.combinationIndex ?? null);
      }
    } catch (cause) {
      if (!isCurrentRun()) return;
      setSingleResult(null);
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setError("Parameter sweep cancelled.");
      } else {
        setError(cause instanceof Error ? cause.message : "Unable to run backtest.");
      }
    } finally {
      if (isCurrentRun()) {
        setRunningMode(null);
        abortRef.current = null;
      }
    }
  }, [
    allowShort,
    feePctInput,
    initialCashInput,
    loadCandles,
    metric,
    optimize,
    parameterText,
    positionSizeInput,
    positionSizingInput,
    runningMode,
    slippagePctInput,
    strategyId,
  ]);

  const selectedSweepRun = sweepSummary?.results.find(
    (runResult) => runResult.combinationIndex === selectedCombinationIndex,
  );
  const displayedResult = sweepSummary
    ? (selectedSweepRun ?? sweepSummary.best)?.result ?? null
    : singleResult;
  const progressPct =
    progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <section
      className={cn("flex h-full min-h-0 flex-col bg-card text-card-foreground", className)}
      aria-label="Backtesting workbench"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <Label htmlFor={`${id}-strategy`} className="text-xs text-muted-foreground">
          Strategy
        </Label>
        <select
          id={`${id}-strategy`}
          value={strategyId}
          onChange={(event) => setStrategyId(event.target.value as BacktestStrategyId)}
          disabled={runningMode != null}
          className={cn(compactSelectClass, "h-7 w-40")}
        >
          {STRATEGY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>

        <Button
          type="button"
          size="sm"
          className="h-7"
          onClick={() => void run()}
          disabled={runningMode != null}
        >
          {runningMode === "sweep"
            ? "Sweeping…"
            : runningMode === "single"
              ? "Running…"
              : optimize
                ? "Run sweep"
                : "Run backtest"}
        </Button>
        {runningMode === "sweep" && (
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={cancelSweep}>
            Cancel
          </Button>
        )}

        <div className="flex items-center gap-1.5">
          <Switch
            id={`${id}-optimize`}
            size="sm"
            checked={optimize}
            onCheckedChange={setOptimize}
            disabled={runningMode != null}
          />
          <Label htmlFor={`${id}-optimize`} className="text-xs text-muted-foreground">
            Optimize
          </Label>
        </div>
        <select
          aria-label="Sweep ranking metric"
          value={metric}
          onChange={(event) => setMetric(event.target.value as BacktestSweepMetric)}
          disabled={!optimize || runningMode != null}
          className={cn(compactSelectClass, "h-7 w-40")}
        >
          {(Object.entries(BACKTEST_SWEEP_METRICS) as Array<[
            BacktestSweepMetric,
            (typeof BACKTEST_SWEEP_METRICS)[BacktestSweepMetric],
          ]>).map(([value, definition]) => (
            <option key={value} value={value}>{definition.label}</option>
          ))}
        </select>

        <span className="min-w-0 truncate text-xs text-muted-foreground">
          Uses loaded {symbol} {period}; signals execute at the next candle open.
        </span>
      </div>

      {runningMode === "sweep" && progress && (
        <div className="flex h-6 shrink-0 items-center gap-2 border-b border-border px-3 text-[11px] text-muted-foreground">
          <div
            className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.completed}
            aria-label="Parameter sweep progress"
          >
            <div className="h-full bg-primary transition-[width]" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="shrink-0 font-mono tabular-nums">
            {progress.completed}/{progress.total || "?"}
          </span>
        </div>
      )}

      <details
        open={settingsOpen}
        onToggle={(event) => setSettingsOpen(event.currentTarget.open)}
        className="shrink-0 border-b border-border bg-muted/10"
      >
        <summary className="cursor-pointer select-none px-3 py-1.5 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          Simulation and strategy parameters
          <span className="ml-2 font-normal">
            comma-separated values sweep; a single run uses the first value
          </span>
        </summary>
        <div className="grid grid-cols-2 gap-2 px-3 py-2 sm:grid-cols-4 xl:grid-cols-8">
          <ControlField id={`${id}-cash`} label="Initial cash">
            <Input
              id={`${id}-cash`}
              type="number"
              min="0"
              step="any"
              value={initialCashInput}
              onChange={(event) => setInitialCashInput(event.target.value)}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-fee`} label="Fee %">
            <Input
              id={`${id}-fee`}
              type="number"
              min="0"
              step="any"
              value={feePctInput}
              onChange={(event) => setFeePctInput(event.target.value)}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-slippage`} label="Slippage %">
            <Input
              id={`${id}-slippage`}
              type="number"
              min="0"
              step="any"
              value={slippagePctInput}
              onChange={(event) => setSlippagePctInput(event.target.value)}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-sizing`} label="Sizing mode">
            <select
              id={`${id}-sizing`}
              value={positionSizingInput}
              onChange={(event) => setPositionSizingInput(event.target.value as PositionSizingInput)}
              className={compactSelectClass}
            >
              <option value="percent-of-equity">% equity</option>
              <option value="fixed-quantity">Fixed quantity</option>
            </select>
          </ControlField>
          <ControlField
            id={`${id}-size`}
            label={positionSizingInput === "fixed-quantity" ? "Quantity" : "Size % equity"}
          >
            <Input
              id={`${id}-size`}
              type="number"
              min="0"
              step="any"
              value={positionSizeInput}
              onChange={(event) => setPositionSizeInput(event.target.value)}
              className={compactInputClass}
            />
          </ControlField>
          <div className="flex min-h-12 items-end pb-1">
            <div className="flex items-center gap-2">
              <Switch
                id={`${id}-short`}
                size="sm"
                checked={allowShort}
                onCheckedChange={setAllowShort}
              />
              <Label htmlFor={`${id}-short`} className="text-xs whitespace-nowrap">
                Allow short
              </Label>
            </div>
          </div>

          {STRATEGY_PARAMETER_DEFINITIONS[strategyId].map((parameter) => (
            <ControlField
              key={parameter.key}
              id={`${id}-parameter-${parameter.key}`}
              label={parameter.label}
            >
              <Input
                id={`${id}-parameter-${parameter.key}`}
                value={parameterText[strategyId][parameter.key] ?? parameter.defaultText}
                onChange={(event) => updateParameter(parameter.key, event.target.value)}
                placeholder={parameter.defaultText}
                autoComplete="off"
                className={compactInputClass}
              />
            </ControlField>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-muted-foreground">
          <span>
            {preview.configuration
              ? `${preview.configuration.combinationCount} deterministic combination${preview.configuration.combinationCount === 1 ? "" : "s"}`
              : "Invalid configuration"}
          </span>
          {preview.error && <span className="text-bear">{preview.error}</span>}
        </div>
      </details>

      {optimize && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warning/10 px-3 py-1.5 text-[11px] leading-snug text-warning-foreground dark:text-warning" role="status">
          <TriangleAlert className="size-3.5 shrink-0 text-warning" />
          Parameter sweeps rank only the loaded in-sample data and are prone to overfitting.
          Use out-of-sample validation and treat results as educational simulations.
        </div>
      )}
      <div aria-live="polite" className="sr-only">{error}</div>
      {error && (
        <div className="shrink-0 border-b border-border px-3 py-2 text-xs text-bear" role="alert">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        {sweepSummary && (
          <ParameterSweepResults
            summary={sweepSummary}
            selectedCombinationIndex={selectedCombinationIndex ?? undefined}
            onSelectRun={setSelectedCombinationIndex}
            className="shrink-0"
          />
        )}
        <div className="min-h-0 flex-1">
          {displayedResult ? (
            <BacktestingResultsPanel
              result={displayedResult}
              className="border-0"
              title={sweepSummary ? "Selected Sweep Backtest" : "Backtest Results"}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-center text-xs leading-6 text-muted-foreground">
              Configure the local simulation, then run it against candles currently loaded in
              this chart. Results are educational and not investment advice.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
