import { INDICATOR_PARAMS } from "@/core/headless/data/indicators";
import { getCustomIndicatorParams } from "@/features/chart/utils/custom-indicators";
import type { IndicatorParamField } from "@/features/chart/utils/indicator-param-fields";

/**
 * Parameter schema visible to the terminal. Built-ins come from the headless
 * registry; app-registered custom indicators (VPVR) supply their own schema.
 */
export function getIndicatorParamSchema(indicatorName: string): IndicatorParamField[] {
  const builtIn = INDICATOR_PARAMS[indicatorName];
  if (builtIn) {
    return builtIn.params.map((field) => ({ ...field }));
  }
  return getCustomIndicatorParams(indicatorName).map((field) => ({
    ...field,
    options: field.options?.map((option) => ({ ...option })),
  }));
}

export function hasIndicatorParamSchema(indicatorName: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(INDICATOR_PARAMS, indicatorName) ||
    getCustomIndicatorParams(indicatorName).length > 0
  );
}
