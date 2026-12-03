import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useKlinechartsUISettings } from "@/core/headless";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { useChartCandleTypes } from "@/features/chart/hooks/use-chart-candle-types";
import {
  INTERFACE_DENSITIES,
  useInterfaceDensity,
} from "@/features/chart/hooks/use-interface-density";
import { CandleTypeIcon } from "@/features/chart/components/chart-candle-type-icons";
import {
  type AdvancedChartTypeConfigs,
  type AdvancedChartTypeKey,
} from "@/features/chart/lib/chart-types";
import { LANGUAGE_OPTIONS } from "@/features/chart/components/ChartLanguageSwitcher";
import { useLanguage } from "@/hooks/use-language";
import type { SupportedLanguage } from "@/i18n";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type LabelledControlProps = { "aria-labelledby"?: string };

function Row({ label, children }: { label: string; children: ReactNode }) {
  const labelId = useId();
  const control = Children.only(children);

  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <span id={labelId} className="text-sm">
        {label}
      </span>
      {isValidElement(control)
        ? cloneElement(control as ReactElement<LabelledControlProps>, {
            "aria-labelledby": labelId,
          })
        : children}
    </div>
  );
}

function NativeSelect<T extends string>({
  value,
  options,
  onChange,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
  "aria-labelledby"?: string;
}) {
  return (
    <select
      value={value}
      aria-labelledby={ariaLabelledBy}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        "h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
      )}
    >
      {options.map((o) => (
        <option key={o.key} value={o.key} className="bg-popover text-popover-foreground">
          {o.label}
        </option>
      ))}
    </select>
  );
}

function NumberConfigInput({
  value,
  integer = false,
  onCommit,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: number;
  integer?: boolean;
  onCommit: (value: number) => void;
  "aria-labelledby"?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  const parse = (raw: string): number | null => {
    if (raw.trim() === "") return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    if (integer && !Number.isSafeInteger(parsed)) return null;
    return parsed;
  };

  const commit = (raw: string, fallbackToValue: boolean) => {
    const parsed = parse(raw);
    if (parsed === null) {
      if (fallbackToValue) setDraft(String(value));
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <Input
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      value={draft}
      aria-labelledby={ariaLabelledBy}
      aria-invalid={parse(draft) === null || undefined}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        commit(event.target.value, false);
      }}
      onBlur={(event) => {
        focusedRef.current = false;
        commit(event.target.value, true);
        if (parse(event.target.value) !== null) setDraft(String(parse(event.target.value)));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className="h-8 w-24 px-2 text-right font-mono text-sm tabular-nums"
    />
  );
}

function updateBoxSize(
  type: AdvancedChartTypeKey,
  boxSize: number,
  update: ChartTypeConfigUpdater,
): void {
  if (type === "renko") update("renko", { boxSize });
  if (type === "point_figure") update("point_figure", { boxSize });
}

function updateReversalAmount(
  type: AdvancedChartTypeKey,
  reversalAmount: number,
  update: ChartTypeConfigUpdater,
): void {
  if (type === "renko") update("renko", { reversalAmount });
  if (type === "line_break") update("line_break", { reversalAmount });
  if (type === "kagi") update("kagi", { reversalAmount });
  if (type === "point_figure") update("point_figure", { reversalAmount });
}

type ChartTypeConfigUpdater = <K extends AdvancedChartTypeKey>(
  type: K,
  patch: Partial<AdvancedChartTypeConfigs[K]>,
) => void;

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const s = useKlinechartsUISettings();
  const {
    selectedType,
    candleTypes,
    setChartType,
    advancedType,
    chartTypeConfigs,
    updateChartTypeConfig,
    resetChartTypeConfigs,
  } = useChartCandleTypes();
  const { t } = useChartT();
  const { currentLanguage, changeLanguage } = useLanguage();
  const [density, setDensity] = useInterfaceDensity();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[65vh]" viewportClassName="pe-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.interface")}
          </h3>
          <Row label={t("settings.language")}>
            <NativeSelect
              value={currentLanguage}
              options={LANGUAGE_OPTIONS.map((l) => ({
                key: l.value,
                label: `${l.flag} ${l.label}`,
              }))}
              onChange={(v) => changeLanguage(v as SupportedLanguage)}
            />
          </Row>
          <Row label={t("settings.density")}>
            <NativeSelect
              value={density}
              options={INTERFACE_DENSITIES.map((key) => ({
                key,
                label: t(`density.${key}`),
              }))}
              onChange={setDensity}
            />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.candles")}
          </h3>
          <p className="mb-2 text-sm">{t("settings.type")}</p>
          <div className="grid grid-cols-3 gap-2 pb-1">
            {candleTypes.map((c) => {
              const active = selectedType === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setChartType(c.key)}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-md border px-2 py-2 text-center transition-colors",
                    active
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <CandleTypeIcon type={c.key} className="size-5" />
                  <span className="text-[11px] leading-tight">{t(`candle.${c.key}`)}</span>
                </button>
              );
            })}
          </div>
          {advancedType && (
            <div className="mb-3 rounded-md border border-dashed border-border/80 bg-muted/20 px-2 py-1.5">
              <div className="flex items-start justify-between gap-2 pb-1">
                <p className="max-w-72 text-[11px] leading-snug text-muted-foreground">
                  {t("settings.nonTimeNote")}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={resetChartTypeConfigs}
                  className="shrink-0"
                >
                  {t("settings.resetChartTypes")}
                </Button>
              </div>
              {(advancedType === "renko" || advancedType === "point_figure") && (
                <Row label={t("settings.boxSize")}>
                  <NumberConfigInput
                    value={chartTypeConfigs[advancedType].boxSize}
                    onCommit={(boxSize) =>
                      updateBoxSize(advancedType, boxSize, updateChartTypeConfig)
                    }
                  />
                </Row>
              )}
              <Row
                label={
                  advancedType === "line_break"
                    ? t("settings.reversalLines")
                    : t("settings.reversalAmount")
                }
              >
                <NumberConfigInput
                  integer={advancedType !== "kagi"}
                  value={chartTypeConfigs[advancedType].reversalAmount}
                  onCommit={(reversalAmount) =>
                    updateReversalAmount(advancedType, reversalAmount, updateChartTypeConfig)
                  }
                />
              </Row>
            </div>
          )}
          <Row label={t("settings.upColor")}>
            <input
              type="color"
              value={s.candleUpColor}
              onChange={(e) => s.setCandleUpColor(e.target.value)}
              className="h-7 w-12 cursor-pointer rounded border border-input bg-transparent"
            />
          </Row>
          <Row label={t("settings.downColor")}>
            <input
              type="color"
              value={s.candleDownColor}
              onChange={(e) => s.setCandleDownColor(e.target.value)}
              className="h-7 w-12 cursor-pointer rounded border border-input bg-transparent"
            />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.priceAxis")}
          </h3>
          <Row label={t("settings.scaleType")}>
            <NativeSelect
              value={s.priceAxisType}
              options={s.priceAxisTypes.map((c) => ({ key: c.key, label: t(`axis.${c.key}`) }))}
              onChange={s.setPriceAxisType}
            />
          </Row>
          <Row label={t("settings.position")}>
            <NativeSelect
              value={s.yAxisPosition}
              options={s.yAxisPositions.map((c) => ({ key: c.key, label: t(`ypos.${c.key}`) }))}
              onChange={s.setYAxisPosition}
            />
          </Row>
          <Row label={t("settings.axisInside")}>
            <Switch checked={s.yAxisInside} onCheckedChange={s.setYAxisInside} />
          </Row>
          <Row label={t("settings.reverse")}>
            <Switch checked={s.reverseCoordinate} onCheckedChange={s.setReverseCoordinate} />
          </Row>
          <Row label={t("settings.priceAxisLabels")}>
            <Switch checked={s.showPriceAxisLabels} onCheckedChange={s.setShowPriceAxisLabels} />
          </Row>
          <Row label={t("settings.barCountdown")}>
            <Switch checked={s.showBarCountdown} onCheckedChange={s.setShowBarCountdown} />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.timeAxis")}
          </h3>
          <Row label={t("settings.timeAxis")}>
            <Switch checked={s.showTimeAxis} onCheckedChange={s.setShowTimeAxis} />
          </Row>
          <Row label={t("settings.timeAxisLabels")}>
            <Switch
              checked={s.showTimeAxisLabels}
              disabled={!s.showTimeAxis}
              onCheckedChange={s.setShowTimeAxisLabels}
            />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.crosshair")}
          </h3>
          <Row label={t("settings.crosshair")}>
            <Switch checked={s.showCrosshair} onCheckedChange={s.setShowCrosshair} />
          </Row>
          <Row label={t("settings.crosshairHorizontalLine")}>
            <Switch
              checked={s.showCrosshairHorizontalLine}
              disabled={!s.showCrosshair}
              onCheckedChange={s.setShowCrosshairHorizontalLine}
            />
          </Row>
          <Row label={t("settings.crosshairVerticalLine")}>
            <Switch
              checked={s.showCrosshairVerticalLine}
              disabled={!s.showCrosshair}
              onCheckedChange={s.setShowCrosshairVerticalLine}
            />
          </Row>
          <Row label={t("settings.crosshairPriceLabel")}>
            <Switch
              checked={s.showCrosshairPriceLabel}
              disabled={!s.showCrosshair}
              onCheckedChange={s.setShowCrosshairPriceLabel}
            />
          </Row>
          <Row label={t("settings.crosshairTimeLabel")}>
            <Switch
              checked={s.showCrosshairTimeLabel}
              disabled={!s.showCrosshair}
              onCheckedChange={s.setShowCrosshairTimeLabel}
            />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.interaction")}
          </h3>
          <Row label={t("settings.scrollEnabled")}>
            <Switch checked={s.scrollEnabled} onCheckedChange={s.setScrollEnabled} />
          </Row>
          <Row label={t("settings.zoomEnabled")}>
            <Switch checked={s.zoomEnabled} onCheckedChange={s.setZoomEnabled} />
          </Row>
          <Row label={t("settings.zoomAnchorMode")}>
            <NativeSelect
              value={s.zoomAnchor}
              options={s.zoomAnchors.map((anchor) => ({
                key: anchor.key,
                label: t(`settings.zoomAnchorValues.${anchor.key}`),
              }))}
              onChange={s.setZoomAnchor}
            />
          </Row>

          <Separator className="my-3" />
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("settings.sec.display")}
          </h3>
          <Row label={t("settings.lastPrice")}>
            <Switch checked={s.showLastPrice} onCheckedChange={s.setShowLastPrice} />
          </Row>
          <Row label={t("settings.lastPriceLine")}>
            <Switch checked={s.showLastPriceLine} onCheckedChange={s.setShowLastPriceLine} />
          </Row>
          <Row label={t("settings.highLow")}>
            <Switch
              checked={s.showHighPrice && s.showLowPrice}
              onCheckedChange={(v) => {
                s.setShowHighPrice(v);
                s.setShowLowPrice(v);
              }}
            />
          </Row>
          <Row label={t("settings.grid")}>
            <Switch checked={s.showGrid} onCheckedChange={s.setShowGrid} />
          </Row>
          <Row label={t("settings.horizontalGrid")}>
            <Switch
              checked={s.showHorizontalGrid}
              disabled={!s.showGrid}
              onCheckedChange={s.setShowHorizontalGrid}
            />
          </Row>
          <Row label={t("settings.verticalGrid")}>
            <Switch
              checked={s.showVerticalGrid}
              disabled={!s.showGrid}
              onCheckedChange={s.setShowVerticalGrid}
            />
          </Row>
          <Row label={t("settings.candleTooltip")}>
            <Switch checked={s.showCandleTooltip} onCheckedChange={s.setShowCandleTooltip} />
          </Row>
          <Row label={t("settings.indicatorTooltip")}>
            <Switch
              checked={s.showIndicatorTooltip}
              onCheckedChange={s.setShowIndicatorTooltip}
            />
          </Row>
          <Row label={t("settings.tooltipRule")}>
            <NativeSelect
              value={s.tooltipShowRule}
              options={s.tooltipShowRules.map((c) => ({ key: c.key, label: t(`trule.${c.key}`) }))}
              onChange={s.setTooltipShowRule}
            />
          </Row>
        </ScrollArea>

        <div className="flex justify-end pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              s.resetToDefaults();
              setDensity("default");
              resetChartTypeConfigs();
            }}
          >
            {t("settings.reset")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
