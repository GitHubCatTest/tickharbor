import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  BACKTEST_SWEEP_METRICS,
  createParameterSweepCombinations,
  rerankBacktestSweepSummary,
  runBacktest,
  runBacktestParameterSweep,
  type BacktestOptions,
  type BacktestResult,
  type BacktestSweepMetric,
  type BacktestSweepParameter,
  type BacktestSweepSummary,
  type OhlcvCandle,
} from "@/features/backtesting/engine";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { BacktestingResultsPanel } from "./backtesting-results-panel";
import { ParameterSweepResults } from "./parameter-sweep-results";
import {
  BacktestLabValidationError,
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
type LabTranslate = (key: string, params?: Record<string, string | number>) => string;

interface LabFieldLabels {
  readonly initialCash: string;
  readonly feePct: string;
  readonly slippagePct: string;
  readonly positionSize: string;
}

interface ParsedLabConfiguration {
  readonly firstValues: Record<string, number>;
  readonly sweepParameters: BacktestSweepParameter[];
  readonly combinationCount: number;
  readonly totalCombinationCount: number;
  readonly invalidCombinationCount: number;
  readonly duplicateValueCount: number;
  readonly backtestOptions: BacktestOptions;
}

export function buildLabConfiguration(args: {
  strategyId: BacktestStrategyId;
  parameterText: ParameterTextState;
  initialCashInput: string;
  feePctInput: string;
  slippagePctInput: string;
  positionSizingInput: PositionSizingInput;
  positionSizeInput: string;
  allowShort: boolean;
  requireFirstValuesValid: boolean;
  fieldLabels: LabFieldLabels;
  parameterLabels: Readonly<Record<string, string>>;
}): ParsedLabConfiguration {
  const initialCash = parsePositiveField(
    args.initialCashInput,
    args.fieldLabels.initialCash,
    "initialCash",
  );
  const feePct = parseNonNegativeField(args.feePctInput, args.fieldLabels.feePct, "feePct");
  if (feePct > 25) {
    throw new BacktestLabValidationError(
      "bt.lab.errors.feeTooHigh",
      { max: 25 },
      "Fee percent must be at most 25%.",
      "feePct",
    );
  }
  const slippagePct = parseNonNegativeField(
    args.slippagePctInput,
    args.fieldLabels.slippagePct,
    "slippagePct",
  );
  if (slippagePct >= 100) {
    throw new BacktestLabValidationError(
      "bt.lab.errors.slippageTooHigh",
      {},
      "Slippage percent must be less than 100%.",
      "slippagePct",
    );
  }
  const positionSize = parsePositiveField(
    args.positionSizeInput,
    args.fieldLabels.positionSize,
    "positionSize",
  );
  if (args.positionSizingInput === "percent-of-equity" && positionSize > 100) {
    throw new BacktestLabValidationError(
      "bt.lab.errors.percentSizeTooHigh",
      { max: 100 },
      "Percent-of-equity position size must be at most 100%.",
      "positionSize",
    );
  }

  const definitions = STRATEGY_PARAMETER_DEFINITIONS[args.strategyId];
  const sweepParameters = definitions.map((definition) => {
    const localizedDefinition = {
      ...definition,
      label: args.parameterLabels[definition.key] ?? definition.label,
    };
    return {
      key: definition.key,
      label: localizedDefinition.label,
      values: parseParameterValues(
        args.parameterText[args.strategyId][definition.key] ?? definition.defaultText,
        localizedDefinition,
      ),
    };
  });

  const uniqueValueCounts = sweepParameters.map((parameter) => new Set(parameter.values).size);
  const duplicateValueCount = sweepParameters.reduce(
    (count, parameter) => count + parameter.values.length - new Set(parameter.values).size,
    0,
  );
  const candidateCount = uniqueValueCounts.reduce((product, count) => product * count, 1);
  if (candidateCount > MAX_SWEEP_COMBINATIONS) {
    throw new BacktestLabValidationError(
      "bt.lab.errors.sweepCap",
      { count: candidateCount, max: MAX_SWEEP_COMBINATIONS },
      `Parameter sweep would create ${candidateCount} combinations; the browser safety cap is ${MAX_SWEEP_COMBINATIONS}.`,
    );
  }

  const combinations = createParameterSweepCombinations(
    sweepParameters,
    MAX_SWEEP_COMBINATIONS,
  );
  const validCombinationCount = combinations.filter((combination) =>
    isValidStrategyParameterSet(args.strategyId, combination.values),
  ).length;
  const firstValues = Object.fromEntries(
    sweepParameters.map((parameter) => [parameter.key, parameter.values[0]]),
  );

  if (
    args.requireFirstValuesValid &&
    !isValidStrategyParameterSet(args.strategyId, firstValues)
  ) {
    const crossover = args.strategyId !== "rsi-mean-reversion";
    throw new BacktestLabValidationError(
      crossover ? "bt.lab.errors.crossoverOrder" : "bt.lab.errors.rsiThresholdOrder",
      {},
      crossover
        ? "Fast moving-average period must be smaller than the slow period."
        : "RSI thresholds must satisfy oversold < exit level < overbought.",
      crossover ? "fastPeriod" : "oversold",
    );
  }

  if (validCombinationCount === 0) {
    throw new BacktestLabValidationError(
      "bt.lab.errors.noValidCombinations",
      {},
      "No valid strategy parameter combinations remain after constraints are applied.",
    );
  }

  return {
    firstValues,
    sweepParameters,
    combinationCount: validCombinationCount,
    totalCombinationCount: combinations.length,
    invalidCombinationCount: combinations.length - validCombinationCount,
    duplicateValueCount,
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

function translateLabError(
  t: LabTranslate,
  cause: unknown,
  fallbackKey = "bt.lab.errors.invalidConfiguration",
): string {
  if (cause instanceof BacktestLabValidationError) {
    return t(cause.translationKey, cause.translationParams);
  }
  return t(fallbackKey);
}

/** Inputs that determine a report, excluding presentation-only language and ranking state. */
function fingerprintLabConfiguration(
  mode: "single" | "sweep",
  strategyId: BacktestStrategyId,
  configuration: ParsedLabConfiguration,
): string {
  return JSON.stringify({
    mode,
    strategyId,
    options: configuration.backtestOptions,
    values:
      mode === "sweep"
        ? configuration.sweepParameters.map((parameter) => [parameter.key, parameter.values])
        : configuration.firstValues,
  });
}

function formatLocalizedParameterSet(
  values: Readonly<Record<string, number>>,
  labels: Readonly<Record<string, string>>,
): string {
  return Object.entries(values)
    .map(([key, value]) => `${labels[key] ?? key}=${value}`)
    .join(", ");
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
  children: ReactNode;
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
  "h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30 disabled:cursor-not-allowed disabled:opacity-60";

const STRATEGY_LABEL_KEYS: Record<BacktestStrategyId, string> = {
  "sma-cross": "bt.lab.strategies.smaCross",
  "ema-cross": "bt.lab.strategies.emaCross",
  "rsi-mean-reversion": "bt.lab.strategies.rsiMeanReversion",
};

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
  const { t, i18n } = useChartT();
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
  const [singleRunParameters, setSingleRunParameters] = useState<Readonly<Record<string, number>> | null>(null);
  const [sweepSummary, setSweepSummary] = useState<BacktestSweepSummary | null>(null);
  const [selectedCombinationIndex, setSelectedCombinationIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resultFingerprint, setResultFingerprint] = useState<string | null>(null);
  const [runningMode, setRunningMode] = useState<"single" | "sweep" | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runSequenceRef = useRef(0);

  const fieldLabels = useMemo<LabFieldLabels>(
    () => ({
      initialCash: t("bt.lab.fields.initialCash"),
      feePct: t("bt.lab.fields.feePct"),
      slippagePct: t("bt.lab.fields.slippagePct"),
      positionSize:
        positionSizingInput === "fixed-quantity"
          ? t("bt.lab.quantity")
          : t("bt.lab.sizePctEquity"),
    }),
    [i18n.language, positionSizingInput, t],
  );
  const parameterLabels = useMemo<Record<string, string>>(
    () => ({
      fastPeriod: t("bt.lab.parameters.fastPeriod"),
      slowPeriod: t("bt.lab.parameters.slowPeriod"),
      period: t("bt.lab.parameters.period"),
      oversold: t("bt.lab.parameters.oversold"),
      exitLevel: t("bt.lab.parameters.exitLevel"),
      overbought: t("bt.lab.parameters.overbought"),
    }),
    [i18n.language, t],
  );

  const buildCurrentConfiguration = useCallback(
    (requireFirstValuesValid: boolean) =>
      buildLabConfiguration({
        strategyId,
        parameterText,
        initialCashInput,
        feePctInput,
        slippagePctInput,
        positionSizingInput,
        positionSizeInput,
        allowShort,
        requireFirstValuesValid,
        fieldLabels,
        parameterLabels,
      }),
    [
      allowShort,
      feePctInput,
      fieldLabels,
      initialCashInput,
      parameterLabels,
      parameterText,
      positionSizeInput,
      positionSizingInput,
      slippagePctInput,
      strategyId,
    ],
  );

  const preview = useMemo(() => {
    try {
      return {
        error: null,
        errorField: null,
        configuration: buildCurrentConfiguration(!optimize),
      };
    } catch (cause) {
      return {
        error: translateLabError(t, cause),
        errorField: cause instanceof BacktestLabValidationError ? (cause.field ?? null) : null,
        configuration: null,
      };
    }
  }, [buildCurrentConfiguration, i18n.language, optimize, t]);

  useEffect(() => {
    setSingleResult(null);
    setSingleRunParameters(null);
    setSweepSummary(null);
    setSelectedCombinationIndex(null);
    setProgress(null);
    setError(null);
    setNotice(null);
    setResultFingerprint(null);
  }, [resetKey]);

  useEffect(() => {
    setSingleResult(null);
    setSingleRunParameters(null);
    setSweepSummary(null);
    setSelectedCombinationIndex(null);
    setResultFingerprint(null);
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

  const changeMetric = useCallback((nextMetric: BacktestSweepMetric) => {
    setMetric(nextMetric);
    setSweepSummary((current) =>
      current ? rerankBacktestSweepSummary(current, nextMetric) : current,
    );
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
    setNotice(null);
    setProgress(mode === "sweep" ? { completed: 0, total: 0 } : null);
    try {
      const configuration = buildCurrentConfiguration(!optimize);
      let candles: OhlcvCandle[];
      try {
        candles = loadCandles();
      } catch {
        throw new BacktestLabValidationError(
          "bt.lab.errors.chartDataUnavailable",
          {},
          "Chart candles are not ready yet.",
        );
      }
      if (candles.length < 40) {
        throw new BacktestLabValidationError(
          "bt.lab.errors.minCandles",
          { count: 40 },
          "At least 40 loaded candles are recommended for a meaningful example backtest.",
        );
      }
      if (mode === "sweep") {
        setProgress({ completed: 0, total: configuration.combinationCount });
      }

      // Let the running state paint before the first deterministic slice.
      await browserYield();
      if (!isCurrentRun()) return;

      const createStrategy = (values: Readonly<Record<string, number>>) => {
        try {
          return createStrategyFromParameters(strategyId, values, allowShort);
        } catch {
          throw new BacktestLabValidationError(
            "bt.lab.errors.invalidParameterSet",
            { parameters: formatParameterSet(values) },
            `Invalid parameters (${formatParameterSet(values)}).`,
          );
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
        setSingleRunParameters({ ...configuration.firstValues });
        setSweepSummary(null);
        setSelectedCombinationIndex(null);
        setResultFingerprint(fingerprintLabConfiguration(mode, strategyId, configuration));
      } else {
        setSingleResult(null);
        setSingleRunParameters(null);
        setSweepSummary(null);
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
        setResultFingerprint(fingerprintLabConfiguration(mode, strategyId, configuration));
      }
    } catch (cause) {
      if (!isCurrentRun()) return;
      setSingleResult(null);
      setSingleRunParameters(null);
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setNotice(t("bt.lab.errors.sweepCancelled"));
      } else {
        setError(translateLabError(t, cause, "bt.lab.errors.runFailed"));
      }
    } finally {
      if (isCurrentRun()) {
        setRunningMode(null);
        abortRef.current = null;
      }
    }
  }, [
    allowShort,
    buildCurrentConfiguration,
    loadCandles,
    metric,
    optimize,
    runningMode,
    strategyId,
    t,
  ]);

  const selectedSweepRun = sweepSummary?.results.find(
    (runResult) => runResult.combinationIndex === selectedCombinationIndex,
  );
  const displayedResult = sweepSummary
    ? (selectedSweepRun ?? sweepSummary.best)?.result ?? null
    : singleResult;
  const displayedParameters = sweepSummary
    ? (selectedSweepRun ?? sweepSummary.best)?.parameters ?? null
    : singleRunParameters;
  const comparisonParameterSummary = displayedParameters
    ? formatLocalizedParameterSet(displayedParameters, parameterLabels)
    : undefined;
  const progressPct =
    progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;
  const currentFingerprint = preview.configuration
    ? fingerprintLabConfiguration(optimize ? "sweep" : "single", strategyId, preview.configuration)
    : null;
  const resultsStale =
    displayedResult != null &&
    resultFingerprint != null &&
    resultFingerprint !== currentFingerprint;
  const controlsDisabled = runningMode != null;
  const previewErrorId = `${id}-preview-error`;
  const parameterHelpId = `${id}-parameter-help`;
  const describedBy = (field: string, baseId?: string) =>
    [baseId, preview.errorField === field ? previewErrorId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <section
      className={cn("flex h-full min-h-0 flex-col bg-card text-card-foreground", className)}
      aria-label={t("bt.lab.workbench")}
      aria-busy={controlsDisabled}
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <Label htmlFor={`${id}-strategy`} className="text-xs text-muted-foreground">
          {t("bt.lab.strategy")}
        </Label>
        <select
          id={`${id}-strategy`}
          value={strategyId}
          onChange={(event) => setStrategyId(event.target.value as BacktestStrategyId)}
          disabled={controlsDisabled}
          className={cn(compactSelectClass, "h-7 w-40")}
        >
          {STRATEGY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>{t(STRATEGY_LABEL_KEYS[option.id])}</option>
          ))}
        </select>

        <Button
          type="button"
          size="sm"
          className="h-7"
          onClick={() => void run()}
          disabled={controlsDisabled || !preview.configuration}
        >
          {runningMode === "sweep"
            ? t("bt.lab.sweeping")
            : runningMode === "single"
              ? t("bt.lab.running")
              : optimize
                ? t("bt.lab.runSweep")
                : t("bt.lab.runBacktest")}
        </Button>
        {runningMode === "sweep" && (
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={cancelSweep}>
            {t("bt.lab.cancel")}
          </Button>
        )}

        <div className="flex items-center gap-1.5">
          <Switch
            id={`${id}-optimize`}
            size="sm"
            checked={optimize}
            onCheckedChange={setOptimize}
            disabled={controlsDisabled}
          />
          <Label htmlFor={`${id}-optimize`} className="text-xs text-muted-foreground">
            {t("bt.lab.optimize")}
          </Label>
        </div>
        <select
          aria-label={t("bt.lab.metric")}
          value={metric}
          onChange={(event) => changeMetric(event.target.value as BacktestSweepMetric)}
          disabled={!optimize || controlsDisabled}
          className={cn(compactSelectClass, "h-7 w-40")}
        >
          {(Object.entries(BACKTEST_SWEEP_METRICS) as Array<[
            BacktestSweepMetric,
            (typeof BACKTEST_SWEEP_METRICS)[BacktestSweepMetric],
          ]>).map(([value]) => (
            <option key={value} value={value}>{t(`bt.lab.metrics.${value}`)}</option>
          ))}
        </select>

        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {t("bt.lab.usesLoaded", { symbol, period })}
        </span>
        {!settingsOpen && preview.error && (
          <span className="min-w-0 truncate text-[11px] text-bear" role="alert">
            {preview.error}
          </span>
        )}
      </div>

      {runningMode === "sweep" && progress && (
        <div
          className="flex h-6 shrink-0 items-center gap-2 border-b border-border px-3 text-[11px] text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <div
            className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={Math.max(progress.total, 1)}
            aria-valuenow={progress.completed}
            aria-valuetext={t("bt.lab.progressValue", {
              completed: progress.completed,
              total: progress.total,
              percent: progressPct,
            })}
            aria-label={t("bt.lab.progress")}
          >
            <div className="h-full bg-primary transition-[width]" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="shrink-0 font-mono tabular-nums">
            {progress.completed}/{progress.total || "?"} · {progressPct}%
          </span>
        </div>
      )}

      <details
        open={settingsOpen}
        onToggle={(event) => setSettingsOpen(event.currentTarget.open)}
        className="shrink-0 border-b border-border bg-muted/10"
      >
        <summary className="cursor-pointer select-none px-3 py-1.5 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
          {t("bt.lab.settings")}
          <span className="ml-2 font-normal">{t("bt.lab.settingsHint")}</span>
        </summary>
        <div className="grid grid-cols-2 gap-2 px-3 py-2 sm:grid-cols-4 xl:grid-cols-8">
          <ControlField id={`${id}-cash`} label={t("bt.lab.fields.initialCash")}>
            <Input
              id={`${id}-cash`}
              type="number"
              min="0"
              step="any"
              value={initialCashInput}
              onChange={(event) => setInitialCashInput(event.target.value)}
              disabled={controlsDisabled}
              aria-invalid={preview.errorField === "initialCash"}
              aria-describedby={describedBy("initialCash")}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-fee`} label={t("bt.lab.fields.feePct")}>
            <Input
              id={`${id}-fee`}
              type="number"
              min="0"
              max="25"
              step="any"
              value={feePctInput}
              onChange={(event) => setFeePctInput(event.target.value)}
              disabled={controlsDisabled}
              aria-invalid={preview.errorField === "feePct"}
              aria-describedby={describedBy("feePct")}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-slippage`} label={t("bt.lab.fields.slippagePct")}>
            <Input
              id={`${id}-slippage`}
              type="number"
              min="0"
              max="99.999"
              step="any"
              value={slippagePctInput}
              onChange={(event) => setSlippagePctInput(event.target.value)}
              disabled={controlsDisabled}
              aria-invalid={preview.errorField === "slippagePct"}
              aria-describedby={describedBy("slippagePct")}
              className={compactInputClass}
            />
          </ControlField>
          <ControlField id={`${id}-sizing`} label={t("bt.lab.fields.sizingMode")}>
            <select
              id={`${id}-sizing`}
              value={positionSizingInput}
              onChange={(event) => setPositionSizingInput(event.target.value as PositionSizingInput)}
              disabled={controlsDisabled}
              className={compactSelectClass}
            >
              <option value="percent-of-equity">{t("bt.lab.percentEquity")}</option>
              <option value="fixed-quantity">{t("bt.lab.fixedQuantity")}</option>
            </select>
          </ControlField>
          <ControlField
            id={`${id}-size`}
            label={
              positionSizingInput === "fixed-quantity"
                ? t("bt.lab.quantity")
                : t("bt.lab.sizePctEquity")
            }
          >
            <Input
              id={`${id}-size`}
              type="number"
              min="0"
              max={positionSizingInput === "percent-of-equity" ? "100" : undefined}
              step="any"
              value={positionSizeInput}
              onChange={(event) => setPositionSizeInput(event.target.value)}
              disabled={controlsDisabled}
              aria-invalid={preview.errorField === "positionSize"}
              aria-describedby={describedBy("positionSize")}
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
                disabled={controlsDisabled}
              />
              <Label htmlFor={`${id}-short`} className="text-xs whitespace-nowrap">
                {t("bt.lab.allowShort")}
              </Label>
            </div>
          </div>

          {STRATEGY_PARAMETER_DEFINITIONS[strategyId].map((parameter) => (
            <ControlField
              key={parameter.key}
              id={`${id}-parameter-${parameter.key}`}
              label={parameterLabels[parameter.key] ?? parameter.label}
            >
              <Input
                id={`${id}-parameter-${parameter.key}`}
                value={parameterText[strategyId][parameter.key] ?? parameter.defaultText}
                onChange={(event) => updateParameter(parameter.key, event.target.value)}
                placeholder={parameter.defaultText}
                autoComplete="off"
                inputMode="decimal"
                disabled={controlsDisabled}
                aria-invalid={preview.errorField === parameter.key}
                aria-describedby={describedBy(parameter.key, parameterHelpId)}
                className={compactInputClass}
              />
            </ControlField>
          ))}
        </div>
        <p id={parameterHelpId} className="px-3 pb-1 text-[11px] text-muted-foreground">
          {t("bt.lab.parameterHelp")}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[11px] text-muted-foreground">
          <span>
            {preview.configuration
              ? t("bt.lab.validCombinations", {
                  valid: preview.configuration.combinationCount,
                  total: preview.configuration.totalCombinationCount,
                })
              : t("bt.lab.invalidConfiguration")}
          </span>
          {preview.configuration?.duplicateValueCount ? (
            <span>
              {t("bt.lab.duplicatesSkipped", {
                count: preview.configuration.duplicateValueCount,
              })}
            </span>
          ) : null}
          {preview.configuration?.invalidCombinationCount ? (
            <span className="text-warning-foreground dark:text-warning">
              {t("bt.lab.invalidSkipped", {
                count: preview.configuration.invalidCombinationCount,
              })}
              {" "}
              {strategyId === "rsi-mean-reversion"
                ? t("bt.lab.rsiConstraintHint")
                : t("bt.lab.crossoverConstraintHint")}
            </span>
          ) : null}
          <span>{t("bt.lab.sweepCapNote", { max: MAX_SWEEP_COMBINATIONS })}</span>
          {preview.error && (
            <span id={previewErrorId} className="text-bear">
              {preview.error}
            </span>
          )}
        </div>
      </details>

      {optimize && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warning/10 px-3 py-1.5 text-[11px] leading-snug text-warning-foreground dark:text-warning" role="status">
          <TriangleAlert className="size-3.5 shrink-0 text-warning" />
          {t("bt.lab.sweepWarning")}
        </div>
      )}
      {error && (
        <div className="shrink-0 border-b border-border px-3 py-2 text-xs text-bear" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="shrink-0 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground" role="status">
          {notice}
        </div>
      )}
      {resultsStale && (
        <div
          className="shrink-0 border-b border-border bg-warning/10 px-3 py-1.5 text-[11px] text-warning-foreground dark:text-warning"
          role="status"
        >
          {t("bt.lab.staleResults")}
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
              title={sweepSummary ? t("bt.sweepTitle") : undefined}
              comparisonContext={`${symbol} ${period}`}
              comparisonParameterSummary={comparisonParameterSummary}
            />
          ) : (
            <div
              className="flex h-full items-center justify-center p-6 text-center text-xs leading-6 text-muted-foreground"
              role="status"
            >
              {t("bt.lab.empty")}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
