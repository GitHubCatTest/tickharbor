import { useEffect, useId, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { useKlinechartsUI, useAlerts, useDrawingTools, isChartTypeRendererIndicator } from "@/core/headless";
import type { Alert, AlertCondition } from "@/core/headless/provider/featureTypes";
import { isAlertChannelCondition } from "@/core/headless/provider/featureTypes";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  applyAlertTemplate,
  buildAlertSpec,
  createAlertDraft,
  type AlertDraft,
  type AlertEditorTargetKind,
  type AlertTemplateId,
} from "./alertEditorModel";

interface AlertEditorProps {
  editingAlert: Alert | null;
  initialPrice?: number | null;
  onCancelEdit: () => void;
  onSaved: () => void;
}

interface IndicatorOption {
  id: string;
  label: string;
  figures: string[];
}

const selectClass =
  "h-8 w-full rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = "grid gap-1 text-[11px] font-medium text-muted-foreground";

const CROSSING_CONDITIONS: AlertCondition[] = ["crossing_up", "crossing_down", "crossing"];
const CHANNEL_CONDITIONS: AlertCondition[] = ["entering_channel", "leaving_channel"];
const EDGE_CONDITIONS: AlertCondition[] = ["greater_than", "less_than"];
const ALERT_LINE_DRAWING_NAMES = new Set([
  "horizontalStraightLine",
  "horizontalRayLine",
  "horizontalSegment",
  "priceLine",
  "straightLine",
  "rayLine",
  "segment",
  "ray",
]);

function conditionLabelKey(condition: AlertCondition): string {
  switch (condition) {
    case "crossing_up": return "al.crossingUp";
    case "crossing_down": return "al.crossingDown";
    case "crossing": return "al.crossing";
    case "greater_than": return "al.greaterThan";
    case "less_than": return "al.lessThan";
    case "entering_channel": return "al.enteringChannel";
    case "leaving_channel": return "al.leavingChannel";
  }
}

function validationFallback(code: string): string {
  switch (code) {
    case "price_finite": return "Enter a finite threshold.";
    case "condition_invalid": return "Choose a valid alert condition.";
    case "frequency_invalid": return "Choose a valid alert frequency.";
    case "target_invalid": return "The alert target is invalid.";
    case "channel_required": return "Channel alerts need lower and upper bounds.";
    case "channel_invalid": return "Channel lower bound must be below the upper bound.";
    case "channel_unexpected": return "A channel is only valid for channel conditions.";
    case "channel_target_invalid": return "Channels are available for price and indicator targets.";
    case "comparison_required": return "Choose the comparison indicator and figure.";
    case "comparison_invalid": return "The comparison series is invalid.";
    case "comparison_unexpected": return "A moving comparison cannot be combined with a channel condition.";
    case "comparison_target_invalid": return "A moving comparison cannot be combined with a drawing target.";
    case "indicator_required": return "Choose an indicator and figure.";
    case "lookback_invalid": return "Lookback must be a whole number of bars.";
    case "drawing_required": return "Choose a horizontal or trend line drawing.";
    case "evaluation_invalid": return "Choose a valid evaluation timing.";
    case "expiration_invalid": return "Choose a valid expiration date, or leave it open-ended.";
    case "volume_threshold_range": return "Volume threshold is outside the supported range.";
    case "percent_threshold_range": return "Percentage threshold is outside the supported range.";
    default: return "The alert definition is invalid.";
  }
}

export function AlertEditor({
  editingAlert,
  initialPrice,
  onCancelEdit,
  onSaved,
}: AlertEditorProps) {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const { addAlert, updateAlert } = useAlerts();
  const { overlays: drawingOverlays } = useDrawingTools();
  const [draft, setDraft] = useState<AlertDraft>(() => createAlertDraft(editingAlert, initialPrice));
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const idPrefix = useId();
  const editingId = editingAlert?.id ?? null;

  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  useEffect(() => {
    setDraft(createAlertDraft(editingAlert, initialPrice));
    setFormErrors([]);
    // Reset only when another alert is selected for editing (or edit mode is
    // closed); trigger-history updates must not erase half-typed edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, initialPrice]);

  const indicatorOptions = useMemo<IndicatorOption[]>(() => {
    const seen = new Set<string>();
    const indicators = state.chart?.getIndicators() ?? [];
    return indicators.flatMap((indicator) => {
      if (isChartTypeRendererIndicator(indicator)) return [];
      if (!indicator.id || seen.has(indicator.id)) return [];
      seen.add(indicator.id);
      const figures = [
        ...new Set(
          (indicator.figures ?? [])
            .map((figure) => figure.key)
            .filter((key): key is string => typeof key === "string" && key.length > 0),
        ),
      ];
      return [{
        id: indicator.id,
        label: `${indicator.shortName || indicator.name} · ${indicator.id}`,
        figures,
      }];
    });
  }, [state.chart, state.mainIndicators, state.subIndicators]);

  const selectedIndicator = indicatorOptions.find((option) => option.id === draft.indicatorId);
  const figureOptions = selectedIndicator?.figures ?? [];
  const selectedComparisonIndicator = indicatorOptions.find(
    (option) => option.id === draft.comparisonIndicatorId,
  );
  const comparisonFigureOptions = selectedComparisonIndicator?.figures ?? [];
  const channelCondition = isAlertChannelCondition(draft.condition);
  const candleTarget = draft.targetKind === "percent_move" || draft.targetKind === "volume";
  const lineTarget = draft.targetKind === "drawing";
  const comparisonSupported = !channelCondition && !lineTarget;
  const dynamicComparison = comparisonSupported && draft.comparisonKind === "indicator";
  const conditionOptions = candleTarget || lineTarget
    ? [...CROSSING_CONDITIONS, ...EDGE_CONDITIONS]
    : [...CROSSING_CONDITIONS, ...EDGE_CONDITIONS, ...CHANNEL_CONDITIONS];
  const drawingOptions = drawingOverlays.filter((overlay) =>
    ALERT_LINE_DRAWING_NAMES.has(overlay.name),
  );

  const patchDraft = (patch: Partial<AlertDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFormErrors([]);
  };

  const changeCondition = (condition: AlertCondition) => {
    patchDraft({
      condition,
      ...(isAlertChannelCondition(condition) ? { comparisonKind: "fixed" as const } : {}),
    });
  };

  const changeComparisonKind = (comparisonKind: AlertDraft["comparisonKind"]) => {
    const first = indicatorOptions[0];
    patchDraft({
      comparisonKind,
      comparisonIndicatorId:
        comparisonKind === "indicator"
          ? draft.comparisonIndicatorId || first?.id || ""
          : draft.comparisonIndicatorId,
      comparisonFigureKey:
        comparisonKind === "indicator"
          ? draft.comparisonFigureKey || first?.figures[0] || ""
          : draft.comparisonFigureKey,
    });
  };

  const applyTemplate = (template: AlertTemplateId) => {
    setDraft((current) => applyAlertTemplate(current, template, indicatorOptions));
    setFormErrors([]);
  };

  const changeTargetKind = (targetKind: AlertEditorTargetKind) => {
    const first = indicatorOptions[0];
    setDraft((current) => ({
      ...current,
      targetKind,
      condition:
        (targetKind === "percent_move" || targetKind === "volume" || targetKind === "drawing") &&
        isAlertChannelCondition(current.condition)
          ? "crossing_up"
          : current.condition,
      comparisonKind:
        targetKind === "drawing" ? "fixed" : current.comparisonKind,
      indicatorId:
        targetKind === "indicator"
          ? current.indicatorId || first?.id || ""
          : current.indicatorId,
      figureKey:
        targetKind === "indicator"
          ? current.figureKey || first?.figures[0] || ""
          : current.figureKey,
    }));
    setFormErrors([]);
  };

  const validationText = (code: string) =>
    tt(`al.validation.${code}`, validationFallback(code));

  const submit = () => {
    const built = buildAlertSpec(draft);
    if (!built.ok) {
      setFormErrors(built.errors);
      return;
    }
    const { spec } = built;
    const ok = editingAlert
      ? updateAlert(editingAlert.id, {
          price: spec.price,
          condition: spec.condition,
          frequency: spec.frequency,
          evaluation: spec.evaluation,
          expiresAt: spec.expiresAt,
          enabled: spec.enabled,
          message: spec.message,
          target: spec.target,
          comparison: spec.comparison,
          channel: spec.channel,
        })
      : addAlert(
          spec.price,
          spec.condition,
          spec.message,
          undefined,
          spec.target,
          {
            frequency: spec.frequency,
            evaluation: spec.evaluation,
            expiresAt: spec.expiresAt,
            enabled: spec.enabled,
            comparison: spec.comparison,
            channel: spec.channel,
          },
        ) !== "";
    if (!ok) {
      setFormErrors(["definition_rejected"]);
      return;
    }
    setFormErrors([]);
    onSaved();
  };

  const thresholdLabel =
    draft.targetKind === "percent_move"
      ? tt("al.percentThreshold", "Move %")
      : draft.targetKind === "volume"
        ? tt("al.volumeThreshold", "Volume")
        : tt("al.pricePh", "Price");

  return (
    <form
      className="space-y-2 rounded-md border border-border bg-muted/20 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <label className={cn(labelClass, "sm:max-w-64 sm:flex-1")} htmlFor={`${idPrefix}-template`}>
          {tt("al.template", "Template")}
          <select
            id={`${idPrefix}-template`}
            value=""
            onChange={(event) => {
              if (event.target.value) applyTemplate(event.target.value as AlertTemplateId);
            }}
            className={selectClass}
          >
            <option value="" className="bg-popover">{tt("al.chooseTemplate", "Choose a preset…")}</option>
            <option value="price_breakout" className="bg-popover">{tt("al.templatePriceBreakout", "Price breakout")}</option>
            <option value="price_breakdown" className="bg-popover">{tt("al.templatePriceBreakdown", "Price breakdown")}</option>
            <option value="rsi_overbought" className="bg-popover">{tt("al.templateRsiOverbought", "RSI overbought")}</option>
            <option value="rsi_oversold" className="bg-popover">{tt("al.templateRsiOversold", "RSI oversold")}</option>
            <option value="macd_cross" className="bg-popover">{tt("al.templateMacdCross", "MACD / signal crossover")}</option>
          </select>
        </label>
        <p className="max-w-xl text-[10px] leading-snug text-muted-foreground">
          {tt("al.templateHelp", "Templates only prefill this local form; review the values before saving.")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className={labelClass} htmlFor={`${idPrefix}-target`}>
          {tt("al.target", "Target")}
          <select
            id={`${idPrefix}-target`}
            value={draft.targetKind}
            onChange={(event) => changeTargetKind(event.target.value as AlertEditorTargetKind)}
            className={selectClass}
          >
            <option value="price" className="bg-popover">{tt("al.targetPrice", "Price")}</option>
            <option value="indicator" className="bg-popover">{tt("al.targetIndicator", "Indicator")}</option>
            <option value="drawing" className="bg-popover">{tt("al.targetDrawing", "Drawing line")}</option>
            <option value="percent_move" className="bg-popover">{tt("al.targetPercentMove", "Candle move %")}</option>
            <option value="volume" className="bg-popover">{tt("al.targetVolume", "Candle volume")}</option>
          </select>
        </label>

        <label className={labelClass} htmlFor={`${idPrefix}-condition`}>
          {tt("al.condition", "Condition")}
          <select
            id={`${idPrefix}-condition`}
            value={draft.condition}
            onChange={(event) => changeCondition(event.target.value as AlertCondition)}
            className={selectClass}
          >
            {conditionOptions.map((condition) => (
              <option key={condition} value={condition} className="bg-popover">
                {tt(conditionLabelKey(condition), condition)}
              </option>
            ))}
          </select>
        </label>

        {channelCondition ? (
          <>
            <label className={labelClass} htmlFor={`${idPrefix}-channel-lower`}>
              {tt("al.channelLower", "Channel lower")}
              <Input
                id={`${idPrefix}-channel-lower`}
                type="number"
                step="any"
                value={draft.channelLower}
                onChange={(event) => patchDraft({ channelLower: event.target.value })}
                className="h-8 text-xs"
              />
            </label>
            <label className={labelClass} htmlFor={`${idPrefix}-channel-upper`}>
              {tt("al.channelUpper", "Channel upper")}
              <Input
                id={`${idPrefix}-channel-upper`}
                type="number"
                step="any"
                value={draft.channelUpper}
                onChange={(event) => patchDraft({ channelUpper: event.target.value })}
                className="h-8 text-xs"
              />
            </label>
          </>
        ) : lineTarget ? (
          <label className={labelClass} htmlFor={`${idPrefix}-drawing`}>
            {tt("al.drawingLine", "Drawing line")}
            <select
              id={`${idPrefix}-drawing`}
              value={draft.drawingOverlayId}
              onChange={(event) => patchDraft({ drawingOverlayId: event.target.value })}
              className={selectClass}
            >
              <option value="" className="bg-popover">{tt("al.selectDrawing", "Select drawing")}</option>
              {drawingOptions.map((overlay) => (
                <option key={overlay.id} value={overlay.id} className="bg-popover">
                  {overlay.name} · {overlay.id.slice(-6)}
                </option>
              ))}
              {draft.drawingOverlayId && !drawingOptions.some((overlay) => overlay.id === draft.drawingOverlayId) && (
                <option value={draft.drawingOverlayId} className="bg-popover">
                  {tt("al.missingDrawing", "Missing drawing")} · {draft.drawingOverlayId.slice(-6)}
                </option>
              )}
            </select>
          </label>
        ) : (
          <label className={labelClass} htmlFor={`${idPrefix}-threshold`}>
            {thresholdLabel}
            <Input
              id={`${idPrefix}-threshold`}
              type="number"
              step="any"
              value={draft.threshold}
              onChange={(event) => patchDraft({ threshold: event.target.value })}
              className="h-8 text-xs"
              disabled={dynamicComparison}
              aria-invalid={formErrors.length > 0 || undefined}
            />
            {dynamicComparison && (
              <span className="text-[10px] font-normal">
                {tt("al.fixedThresholdIgnored", "Ignored while a moving comparison is selected.")}
              </span>
            )}
          </label>
        )}

        {comparisonSupported && (
          <label className={labelClass} htmlFor={`${idPrefix}-comparison-kind`}>
            {tt("al.compareWith", "Compare with")}
            <select
              id={`${idPrefix}-comparison-kind`}
              value={dynamicComparison ? "indicator" : "fixed"}
              onChange={(event) => changeComparisonKind(event.target.value as AlertDraft["comparisonKind"])}
              className={selectClass}
            >
              <option value="fixed" className="bg-popover">{tt("al.fixedValue", "Fixed value")}</option>
              <option value="indicator" className="bg-popover">{tt("al.indicatorFigure", "Indicator figure")}</option>
            </select>
          </label>
        )}

        <label className={labelClass} htmlFor={`${idPrefix}-frequency`}>
          {tt("al.frequency", "Frequency")}
          <select
            id={`${idPrefix}-frequency`}
            value={draft.frequency}
            onChange={(event) => patchDraft({ frequency: event.target.value as AlertDraft["frequency"] })}
            className={selectClass}
          >
            <option value="once" className="bg-popover">{tt("al.once", "Once")}</option>
            <option value="once_per_bar" className="bg-popover">{tt("al.oncePerBar", "Once per bar")}</option>
            <option value="repeating" className="bg-popover">{tt("al.repeating", "Repeating")}</option>
          </select>
        </label>

        <label className={labelClass} htmlFor={`${idPrefix}-evaluation`}>
          {tt("al.evaluation", "Evaluate")}
          <select
            id={`${idPrefix}-evaluation`}
            value={draft.evaluation}
            onChange={(event) => patchDraft({ evaluation: event.target.value as AlertDraft["evaluation"] })}
            className={selectClass}
          >
            <option value="intrabar" className="bg-popover">{tt("al.intrabar", "Intrabar")}</option>
            <option value="bar_close" className="bg-popover">{tt("al.barClose", "Once per bar close")}</option>
          </select>
        </label>

        <label className={labelClass} htmlFor={`${idPrefix}-expiration`}>
          {tt("al.expiration", "Expiration")}
          <Input
            id={`${idPrefix}-expiration`}
            type="datetime-local"
            value={draft.expiresAtLocal}
            onChange={(event) => patchDraft({ expiresAtLocal: event.target.value })}
            className="h-8 text-xs"
            aria-describedby={`${idPrefix}-expiration-help`}
          />
          <span id={`${idPrefix}-expiration-help`} className="text-[10px] font-normal">
            {tt("al.expirationOpenEnded", "Empty means open-ended.")}
          </span>
        </label>
      </div>

      {draft.targetKind === "indicator" && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className={labelClass} htmlFor={`${idPrefix}-indicator`}>
            {tt("al.indicator", "Indicator")}
            {indicatorOptions.length > 0 ? (
              <select
                id={`${idPrefix}-indicator`}
                value={draft.indicatorId}
                onChange={(event) => {
                  const next = indicatorOptions.find((option) => option.id === event.target.value);
                  patchDraft({
                    indicatorId: event.target.value,
                    figureKey: next?.figures[0] ?? draft.figureKey,
                  });
                }}
                className={selectClass}
              >
                {!indicatorOptions.some((option) => option.id === draft.indicatorId) && (
                  <option value={draft.indicatorId} className="bg-popover">
                    {draft.indicatorId || tt("al.selectIndicator", "Select indicator")}
                  </option>
                )}
                {indicatorOptions.map((option) => (
                  <option key={option.id} value={option.id} className="bg-popover">
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${idPrefix}-indicator`}
                value={draft.indicatorId}
                onChange={(event) => patchDraft({ indicatorId: event.target.value })}
                placeholder="sub_RSI_TV"
                className="h-8 font-mono text-xs"
              />
            )}
          </label>
          <label className={labelClass} htmlFor={`${idPrefix}-figure`}>
            {tt("al.figure", "Figure")}
            {figureOptions.length > 0 ? (
              <select
                id={`${idPrefix}-figure`}
                value={draft.figureKey}
                onChange={(event) => patchDraft({ figureKey: event.target.value })}
                className={selectClass}
              >
                {!figureOptions.includes(draft.figureKey) && (
                  <option value={draft.figureKey} className="bg-popover">
                    {draft.figureKey || tt("al.selectFigure", "Select figure")}
                  </option>
                )}
                {figureOptions.map((figure) => (
                  <option key={figure} value={figure} className="bg-popover">{figure}</option>
                ))}
              </select>
            ) : (
              <Input
                id={`${idPrefix}-figure`}
                value={draft.figureKey}
                onChange={(event) => patchDraft({ figureKey: event.target.value })}
                placeholder="rsi"
                className="h-8 font-mono text-xs"
              />
            )}
          </label>
        </div>
      )}

      {dynamicComparison && (
        <div className="grid grid-cols-1 gap-2 rounded-md border border-border/60 bg-background/40 p-2 sm:grid-cols-2">
          <label className={labelClass} htmlFor={`${idPrefix}-comparison-indicator`}>
            {tt("al.comparisonIndicator", "Comparison indicator")}
            {indicatorOptions.length > 0 ? (
              <select
                id={`${idPrefix}-comparison-indicator`}
                value={draft.comparisonIndicatorId}
                onChange={(event) => {
                  const next = indicatorOptions.find((option) => option.id === event.target.value);
                  patchDraft({
                    comparisonIndicatorId: event.target.value,
                    comparisonFigureKey: next?.figures[0] ?? draft.comparisonFigureKey,
                  });
                }}
                className={selectClass}
              >
                {!indicatorOptions.some((option) => option.id === draft.comparisonIndicatorId) && (
                  <option value={draft.comparisonIndicatorId} className="bg-popover">
                    {draft.comparisonIndicatorId || tt("al.selectIndicator", "Select indicator")}
                  </option>
                )}
                {indicatorOptions.map((option) => (
                  <option key={option.id} value={option.id} className="bg-popover">
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${idPrefix}-comparison-indicator`}
                value={draft.comparisonIndicatorId}
                onChange={(event) => patchDraft({ comparisonIndicatorId: event.target.value })}
                placeholder="sub_MA"
                className="h-8 font-mono text-xs"
              />
            )}
          </label>
          <label className={labelClass} htmlFor={`${idPrefix}-comparison-figure`}>
            {tt("al.comparisonFigure", "Comparison figure")}
            {comparisonFigureOptions.length > 0 ? (
              <select
                id={`${idPrefix}-comparison-figure`}
                value={draft.comparisonFigureKey}
                onChange={(event) => patchDraft({ comparisonFigureKey: event.target.value })}
                className={selectClass}
              >
                {!comparisonFigureOptions.includes(draft.comparisonFigureKey) && (
                  <option value={draft.comparisonFigureKey} className="bg-popover">
                    {draft.comparisonFigureKey || tt("al.selectFigure", "Select figure")}
                  </option>
                )}
                {comparisonFigureOptions.map((figure) => (
                  <option key={figure} value={figure} className="bg-popover">{figure}</option>
                ))}
              </select>
            ) : (
              <Input
                id={`${idPrefix}-comparison-figure`}
                value={draft.comparisonFigureKey}
                onChange={(event) => patchDraft({ comparisonFigureKey: event.target.value })}
                placeholder="ma"
                className="h-8 font-mono text-xs"
              />
            )}
          </label>
        </div>
      )}

      {candleTarget && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <label className={labelClass} htmlFor={`${idPrefix}-candle-source`}>
            {tt("al.candleSource", "Candle")}
            <select
              id={`${idPrefix}-candle-source`}
              value={draft.candleSource}
              onChange={(event) => patchDraft({ candleSource: event.target.value as AlertDraft["candleSource"] })}
              className={selectClass}
            >
              <option value="live" className="bg-popover">{tt("al.liveCandle", "Live / forming")}</option>
              <option value="completed" className="bg-popover">{tt("al.completedCandle", "Latest completed")}</option>
            </select>
          </label>
          {draft.targetKind === "percent_move" && (
            <label className={labelClass} htmlFor={`${idPrefix}-lookback`}>
              {tt("al.lookback", "Lookback bars")}
              <Input
                id={`${idPrefix}-lookback`}
                type="number"
                min={1}
                step={1}
                value={draft.lookbackBars}
                onChange={(event) => patchDraft({ lookbackBars: event.target.value })}
                className="h-8 text-xs"
              />
            </label>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className={cn(labelClass, "flex-1")} htmlFor={`${idPrefix}-message`}>
          {tt("al.msgPh", "Message (optional)")}
          <Input
            id={`${idPrefix}-message`}
            value={draft.message}
            onChange={(event) => patchDraft({ message: event.target.value })}
            className="h-8 text-xs"
            maxLength={500}
            placeholder="{{ticker}} {{close}}"
          />
          <span className="text-[10px] font-normal">
            {tt("al.placeholdersHelp", "Placeholders: {{ticker}}, {{close}}, {{time}}, {{value}}, {{figure}}, {{comparison}}. Missing values are blank.")}
          </span>
        </label>
        <label className="flex h-8 items-center gap-2 text-xs text-muted-foreground" htmlFor={`${idPrefix}-enabled`}>
          <Switch
            id={`${idPrefix}-enabled`}
            size="sm"
            checked={draft.enabled}
            onCheckedChange={(enabled) => patchDraft({ enabled })}
          />
          {tt("al.enabled", "Enabled")}
        </label>
        {editingAlert && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancelEdit}>
            <X className="size-3.5" /> {tt("al.cancelEdit", "Cancel")}
          </Button>
        )}
        <Button type="submit" size="sm">
          <Check className="size-3.5" />
          {editingAlert ? tt("al.saveAlert", "Save alert") : tt("al.addAlert", "Add alert")}
        </Button>
      </div>

      {formErrors.length > 0 && (
        <div role="alert" className="space-y-0.5 text-xs text-destructive">
          {formErrors.map((error) => (
            <div key={error}>{validationText(error)}</div>
          ))}
        </div>
      )}
    </form>
  );
}
