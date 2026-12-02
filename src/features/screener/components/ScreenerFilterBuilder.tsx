import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { cn } from "@/lib/utils";
import { LIVE_SOURCE_META } from "../market-data";
import {
  SCREENER_NUMERIC_FILTER_FIELDS,
  createDefaultScreenerAdvancedFilters,
  createScreenerNumericFilterRule,
  deserializeScreenerFilterState,
  supportsScreenerRankOperators,
} from "../screener-filters";
import type {
  ScreenerAdvancedFilterState,
  ScreenerFilterPreset,
  ScreenerFilterState,
  ScreenerNumericFilterOperator,
  ScreenerNumericFilterRule,
} from "../types";

const COMPARISON_OPERATORS: readonly ScreenerNumericFilterOperator[] = [
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
];

const inputClass =
  "h-6 rounded border border-input bg-transparent px-1.5 text-[11px] text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30";
const selectClass =
  "h-6 rounded border border-input bg-transparent px-1 text-[11px] text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30";

function makeRuleId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rule-${crypto.randomUUID()}`;
  }
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function numberInputValue(value: number | undefined): string {
  return value == null || !Number.isFinite(value) ? "" : String(value);
}

function parseNumberInput(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function operatorLabel(
  operator: ScreenerNumericFilterOperator,
  t: (key: string) => string,
): string {
  switch (operator) {
    case "gt":
      return ">";
    case "gte":
      return "≥";
    case "lt":
      return "<";
    case "lte":
      return "≤";
    case "between":
      return t("screener.filters.op.between");
    case "topN":
      return t("screener.filters.op.topN");
    case "bottomN":
      return t("screener.filters.op.bottomN");
  }
}

function NumericRuleEditor({
  rule,
  index,
  onChange,
  onRemove,
}: {
  rule: ScreenerNumericFilterRule;
  index: number;
  onChange: (rule: ScreenerNumericFilterRule) => void;
  onRemove: () => void;
}) {
  const { t } = useChartT();
  const rankable = supportsScreenerRankOperators(rule.field);
  const operators = rankable
    ? [...COMPARISON_OPERATORS, "topN" as const, "bottomN" as const]
    : COMPARISON_OPERATORS;

  const patch = (next: Partial<ScreenerNumericFilterRule>) => {
    onChange({ ...rule, ...next });
  };

  return (
    <div className="space-y-1 rounded-md border border-border/70 bg-background/50 p-1.5">
      <div className="flex min-w-0 items-center gap-1">
        <input
          type="checkbox"
          checked={rule.enabled}
          onChange={(event) => patch({ enabled: event.target.checked })}
          aria-label={t("screener.filters.enableRule", { index: index + 1 })}
          className="size-3 shrink-0 accent-primary"
        />
        <select
          value={rule.field}
          onChange={(event) => {
            const field = event.target.value as ScreenerNumericFilterRule["field"];
            const operator =
              (rule.operator === "topN" || rule.operator === "bottomN") &&
              !supportsScreenerRankOperators(field)
                ? "gte"
                : rule.operator;
            patch({ field, operator });
          }}
          aria-label={t("screener.filters.field")}
          className={cn(selectClass, "min-w-0 flex-1")}
        >
          {SCREENER_NUMERIC_FILTER_FIELDS.map((field) => (
            <option key={field} value={field}>
              {t(`screener.col.${field}`)}
            </option>
          ))}
        </select>
        <select
          value={rule.operator}
          onChange={(event) => {
            const operator = event.target.value as ScreenerNumericFilterOperator;
            const next: Partial<ScreenerNumericFilterRule> = { operator };
            if (operator === "between") {
              next.min = rule.min ?? rule.value ?? 0;
              next.max = rule.max ?? rule.value ?? 0;
            } else if (operator === "topN" || operator === "bottomN") {
              next.count = rule.count ?? 10;
            } else {
              next.value = rule.value ?? rule.min ?? 0;
            }
            patch(next);
          }}
          aria-label={t("screener.filters.operator")}
          className={cn(selectClass, "w-[4.7rem] shrink-0")}
        >
          {operators.map((operator) => (
            <option key={operator} value={operator}>
              {operatorLabel(operator, t)}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("screener.filters.removeRule", { index: index + 1 })}
          onClick={onRemove}
        >
          <X className="size-3" />
        </Button>
      </div>

      <div className="flex items-center gap-1 pl-4">
        {rule.operator === "between" ? (
          <>
            <Input
              type="number"
              step="any"
              value={numberInputValue(rule.min)}
              onChange={(event) => patch({ min: parseNumberInput(event.target.value) })}
              aria-label={t("screener.filters.min")}
              placeholder={t("screener.filters.min")}
              className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
            />
            <span className="text-[10px] text-muted-foreground">–</span>
            <Input
              type="number"
              step="any"
              value={numberInputValue(rule.max)}
              onChange={(event) => patch({ max: parseNumberInput(event.target.value) })}
              aria-label={t("screener.filters.max")}
              placeholder={t("screener.filters.max")}
              className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
            />
          </>
        ) : rule.operator === "topN" || rule.operator === "bottomN" ? (
          <Input
            type="number"
            min={1}
            max={1000}
            step={1}
            value={numberInputValue(rule.count)}
            onChange={(event) => patch({ count: parseNumberInput(event.target.value) })}
            aria-label={t("screener.filters.count")}
            placeholder={t("screener.filters.count")}
            className="h-6 w-24 px-1.5 text-[11px]"
          />
        ) : (
          <Input
            type="number"
            step="any"
            value={numberInputValue(rule.value)}
            onChange={(event) => patch({ value: parseNumberInput(event.target.value) })}
            aria-label={t("screener.filters.value")}
            placeholder={t("screener.filters.value")}
            className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
          />
        )}
      </div>
    </div>
  );
}

export function ScreenerFilterBuilder({
  value,
  serializedState,
  presets,
  syntheticAvailable,
  onChange,
  onApplyState,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
}: {
  value: ScreenerAdvancedFilterState;
  serializedState: string;
  presets: readonly ScreenerFilterPreset[];
  syntheticAvailable: boolean;
  onChange: (value: ScreenerAdvancedFilterState) => void;
  onApplyState: (state: ScreenerFilterState) => void;
  onSavePreset: (name: string) => boolean;
  onApplyPreset: (preset: ScreenerFilterPreset) => void;
  onDeletePreset: (presetId: string) => void;
}) {
  const { t } = useChartT();
  const [presetName, setPresetName] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState(false);
  const [copied, setCopied] = useState(false);
  const serializedRef = useRef<HTMLInputElement>(null);

  const rules = Array.isArray(value.numericRules) ? value.numericRules : [];
  const sources = Array.isArray(value.sources) ? value.sources : [];
  const exchangesText = useMemo(
    () => (Array.isArray(value.exchanges) ? value.exchanges.join(", ") : ""),
    [value.exchanges],
  );

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1_600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const updateRule = (id: string, nextRule: ScreenerNumericFilterRule) => {
    onChange({
      ...value,
      numericRules: rules.map((rule) => (rule.id === id ? nextRule : rule)),
    });
  };

  const toggleSource = (source: string, checked: boolean) => {
    const next = checked
      ? [...new Set([...sources, source])]
      : sources.filter((item) => item !== source);
    onChange({ ...value, sources: next });
  };

  const copySerialized = async () => {
    serializedRef.current?.select();
    try {
      await navigator.clipboard.writeText(serializedState);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const applyImport = () => {
    const parsed = deserializeScreenerFilterState(importText.trim());
    if (!parsed) {
      setImportError(true);
      return;
    }
    setImportError(false);
    setImportText("");
    onApplyState(parsed);
  };

  return (
    <section
      className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2"
      aria-label={t("screener.filters.title")}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t("screener.filters.title")}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-5 px-1.5 text-[10px]"
          onClick={() => onChange(createDefaultScreenerAdvancedFilters())}
        >
          <RotateCcw className="size-3" />
          {t("screener.filters.reset")}
        </Button>
      </div>

      <div className="space-y-1.5">
        {rules.map((rule, index) => (
          <NumericRuleEditor
            key={rule.id}
            rule={rule}
            index={index}
            onChange={(nextRule) => updateRule(rule.id, nextRule)}
            onRemove={() =>
              onChange({
                ...value,
                numericRules: rules.filter((item) => item.id !== rule.id),
              })
            }
          />
        ))}
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-6 w-full text-[11px]"
          disabled={rules.length >= 12}
          onClick={() =>
            onChange({
              ...value,
              numericRules: [
                ...rules,
                createScreenerNumericFilterRule(makeRuleId()),
              ],
            })
          }
        >
          <Plus className="size-3" />
          {t("screener.filters.addRule")}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="min-w-0">
          <span className="mb-0.5 block text-[10px] text-muted-foreground">
            {t("screener.filters.includeText")}
          </span>
          <Input
            value={value.includeText ?? ""}
            onChange={(event) => onChange({ ...value, includeText: event.target.value })}
            placeholder={t("screener.filters.includeTextPh")}
            className="h-6 px-1.5 text-[11px]"
          />
        </label>
        <label className="min-w-0">
          <span className="mb-0.5 block text-[10px] text-muted-foreground">
            {t("screener.filters.excludeText")}
          </span>
          <Input
            value={value.excludeText ?? ""}
            onChange={(event) => onChange({ ...value, excludeText: event.target.value })}
            placeholder={t("screener.filters.excludeTextPh")}
            className="h-6 px-1.5 text-[11px]"
          />
        </label>
      </div>

      <fieldset className="min-w-0">
        <legend className="mb-1 text-[10px] text-muted-foreground">
          {t("screener.filters.sources")}
        </legend>
        <div className="flex flex-wrap gap-1">
          {LIVE_SOURCE_META.map((source) => {
            const checked = sources.includes(source.id);
            return (
              <label
                key={source.id}
                className={cn(
                  "flex h-5 cursor-pointer items-center gap-1 rounded border border-border px-1.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground",
                  checked && "border-primary/50 bg-primary/10 text-foreground",
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => toggleSource(source.id, event.target.checked)}
                  className="size-2.5 accent-primary"
                />
                {source.label}
              </label>
            );
          })}
          {syntheticAvailable && (
            <label
              className={cn(
                "flex h-5 cursor-pointer items-center gap-1 rounded border border-border px-1.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground",
                sources.includes("synthetic") && "border-primary/50 bg-primary/10 text-foreground",
              )}
            >
              <input
                type="checkbox"
                checked={sources.includes("synthetic")}
                onChange={(event) => toggleSource("synthetic", event.target.checked)}
                className="size-2.5 accent-primary"
              />
              {t("screener.synthetic")}
            </label>
          )}
        </div>
      </fieldset>

      <label className="block min-w-0">
        <span className="mb-0.5 block text-[10px] text-muted-foreground">
          {t("screener.filters.exchanges")}
        </span>
        <Input
          value={exchangesText}
          onChange={(event) =>
            onChange({
              ...value,
              exchanges: event.target.value
                .split(",")
                .map((item) => item.trim().toLowerCase())
                .filter(Boolean),
            })
          }
          placeholder={t("screener.filters.exchangesPh")}
          className="h-6 px-1.5 text-[11px]"
        />
      </label>

      <div className="space-y-1.5 border-t border-border/70 pt-2">
        <div className="flex items-center gap-1">
          <select
            value={selectedPresetId}
            onChange={(event) => setSelectedPresetId(event.target.value)}
            aria-label={t("screener.filters.presets")}
            className={cn(selectClass, "min-w-0 flex-1")}
          >
            <option value="">{t("screener.filters.presets")}</option>
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!selectedPresetId}
            aria-label={t("screener.filters.applyPreset")}
            title={t("screener.filters.applyPreset")}
            onClick={() => {
              const preset = presets.find((item) => item.id === selectedPresetId);
              if (preset) onApplyPreset(preset);
            }}
          >
            <Check className="size-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!selectedPresetId}
            aria-label={t("screener.filters.deletePreset")}
            title={t("screener.filters.deletePreset")}
            onClick={() => {
              if (!selectedPresetId) return;
              onDeletePreset(selectedPresetId);
              setSelectedPresetId("");
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (onSavePreset(presetName)) setPresetName("");
          }}
        >
          <Input
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
            placeholder={t("screener.filters.presetNamePh")}
            aria-label={t("screener.filters.presetNamePh")}
            className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon-xs"
            disabled={!presetName.trim()}
            aria-label={t("screener.filters.savePreset")}
            title={t("screener.filters.savePreset")}
          >
            <Save className="size-3" />
          </Button>
        </form>
      </div>

      <div className="space-y-1 border-t border-border/70 pt-2">
        <div className="min-w-0">
          <span className="mb-0.5 block text-[10px] text-muted-foreground">
            {t("screener.filters.exportState")}
          </span>
          <div className="flex items-center gap-1">
            <input
              ref={serializedRef}
              readOnly
              value={serializedState}
              onFocus={(event) => event.currentTarget.select()}
              aria-label={t("screener.filters.exportState")}
              className={cn(inputClass, "min-w-0 flex-1 font-mono text-[10px]")}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("screener.filters.copyState")}
              title={t("screener.filters.copyState")}
              onClick={() => void copySerialized()}
            >
              {copied ? <Check className="size-3 text-bull" /> : <Copy className="size-3" />}
            </Button>
          </div>
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            applyImport();
          }}
        >
          <Input
            value={importText}
            onChange={(event) => {
              setImportText(event.target.value);
              setImportError(false);
            }}
            placeholder={t("screener.filters.importStatePh")}
            aria-label={t("screener.filters.importState")}
            aria-invalid={importError}
            className="h-6 min-w-0 flex-1 px-1.5 font-mono text-[10px]"
          />
          <Button
            type="submit"
            variant="outline"
            size="xs"
            className="h-6 px-1.5 text-[10px]"
            disabled={!importText.trim()}
          >
            {t("screener.filters.applyImport")}
          </Button>
        </form>
        {importError && (
          <p className="text-[10px] text-destructive" role="alert">
            {t("screener.filters.importInvalid")}
          </p>
        )}
      </div>
    </section>
  );
}
