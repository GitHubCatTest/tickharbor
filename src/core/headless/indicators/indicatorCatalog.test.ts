import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { IndicatorTemplate } from "klinecharts";
import {
  INDICATOR_PARAMS,
  MAIN_INDICATORS,
  SUB_INDICATORS,
} from "../data/indicators";
import * as registered from "./index";
import { constantBars, figureKeys, runCalc } from "./indicatorTestUtils";

const FIRST_MAIN_NAMES = [
  "BOLL_TV",
  "Ichimoku",
  "SuperTrend",
  "HMA",
  "VWAP",
  "PivotPoints",
  "MA_Ribbon",
];
const FIRST_SUB_NAMES = ["MACD_TV", "RSI_TV", "CCI_TV", "Stochastic"];
const MAIN_NAMES = [
  ...FIRST_MAIN_NAMES,
  "WMA",
  "VWMA",
  "DEMA",
  "TEMA",
  "KAMA",
  "ALMA",
  "ZLEMA",
  "McGinley",
  "Donchian",
  "Keltner",
  "LinearRegression",
  "LinearRegressionChannel",
  "ATRTrailingStop",
  "ATRBands",
  "Envelope",
  "ChandelierExit",
];
const SUB_NAMES = [
  ...FIRST_SUB_NAMES,
  "ATR",
  "ADX_DMI",
  "Aroon",
  "CMF",
  "ChaikinOscillator",
  "ADL",
  "MFI",
  "UltimateOscillator",
  "StdDev",
  "Variance",
  "VolumeOscillator",
  "PriceOscillator",
  "BalanceOfPower",
  "ElderForceIndex",
  "FisherTransform",
  "StochasticRSI",
  "TrueStrengthIndex",
  "ChandeMomentumOscillator",
  "ConnorsRSI",
  "BollingerPercentB",
  "BollingerBandWidth",
  "HistoricalVolatility",
  "VortexIndicator",
  "MassIndex",
  "SqueezeMomentum",
];
const NEW_NAMES = [...MAIN_NAMES, ...SUB_NAMES];
const BUILT_IN_NAMES = new Set([
  "MA",
  "EMA",
  "SMA",
  "BOLL",
  "SAR",
  "BBI",
  "MACD",
  "KDJ",
  "RSI",
  "BIAS",
  "BRAR",
  "CCI",
  "DMI",
  "CR",
  "PSY",
  "DMA",
  "TRIX",
  "OBV",
  "VR",
  "WR",
  "MTM",
  "EMV",
  "ROC",
  "PVT",
  "AO",
  "VOL",
  "AVP",
]);

const templates = Object.values(registered).filter(
  (value): value is IndicatorTemplate =>
    typeof value === "object" && value !== null && "calc" in value && "name" in value,
);
const byName = new Map(templates.map((template) => [template.name, template]));

function finiteOrNull(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "number" && Number.isFinite(value));
}

describe("expanded indicator registration and catalog", () => {
  it("exports and registers every new template exactly once without built-in collisions", () => {
    expect(new Set(NEW_NAMES).size).toBe(NEW_NAMES.length);
    for (const name of NEW_NAMES) {
      expect(BUILT_IN_NAMES.has(name), `${name} must not overwrite a built-in`).toBe(false);
      expect(byName.has(name), `${name} exported from indicators/index.ts`).toBe(true);
    }
    const names = templates.map((template) => template.name);
    expect(new Set(names).size).toBe(names.length);
    expect(Object.values(registered).every((value) => typeof value === "object" && value !== null && "calc" in value)).toBe(true);
  });

  it("places overlays in the main catalog and oscillators in the sub-pane catalog", () => {
    for (const name of MAIN_NAMES) {
      expect(MAIN_INDICATORS).toContain(name);
      expect(SUB_INDICATORS).not.toContain(name);
      expect(byName.get(name)?.series).toBe("price");
    }
    for (const name of SUB_NAMES) {
      expect(SUB_INDICATORS).toContain(name);
      expect(MAIN_INDICATORS).not.toContain(name);
      expect(byName.get(name)?.series).not.toBe("price");
    }
  });

  it("keeps the second-batch figure sets fixed and tooltip-compatible", () => {
    const expectedFigures: Record<string, string[]> = {
      StochasticRSI: ["k", "d"],
      TrueStrengthIndex: ["tsi", "signal"],
      ChandeMomentumOscillator: ["cmo"],
      ConnorsRSI: ["crsi"],
      BollingerPercentB: ["percentB"],
      BollingerBandWidth: ["bandwidth"],
      HistoricalVolatility: ["hv"],
      VortexIndicator: ["plusVi", "minusVi"],
      MassIndex: ["mass"],
      Envelope: ["upper", "middle", "lower"],
      ChandelierExit: ["longStop", "shortStop"],
      SqueezeMomentum: ["momentum", "squeeze"],
    };
    for (const [name, keys] of Object.entries(expectedFigures)) {
      expect(figureKeys(byName.get(name)!), `${name} figure keys`).toEqual(keys);
      for (const figure of byName.get(name)?.figures ?? []) {
        expect(typeof figure.title).toBe("string");
        expect(figure.title?.length ?? 0).toBeGreaterThan(0);
      }
    }
  });

  it("catalog parameter defaults exactly match template calcParams", () => {
    for (const name of NEW_NAMES) {
      const definition = INDICATOR_PARAMS[name];
      const template = byName.get(name);
      expect(definition, `${name} catalog definition`).toBeTruthy();
      expect(template, `${name} template`).toBeTruthy();
      expect(definition.params.map((param) => param.defaultValue)).toEqual(template?.calcParams);
    }
  });

  it("has localized catalog descriptions and parameter labels in en/vi/zh", () => {
    for (const language of ["en", "vi", "zh"]) {
      const locale = JSON.parse(
        readFileSync(new URL(`../../../../public/locales/${language}/chart.json`, import.meta.url), "utf8"),
      );
      for (const name of NEW_NAMES) {
        expect(locale.ind.descriptions[name], `${language} description for ${name}`).toBeTruthy();
        // Acronym-only first-generation/built-in indicators are displayed by
        // their stable names and intentionally have no locale-specific names.
        // The named expanded indicators do require translations.
        if (!FIRST_MAIN_NAMES.includes(name) && !FIRST_SUB_NAMES.includes(name)) {
          expect(locale.ind.names[INDICATOR_PARAMS[name].localeKey], `${language} display name for ${name}`).toBeTruthy();
        }
        for (const param of INDICATOR_PARAMS[name].params) {
          const label =
            locale.ind.paramLabels[param.label] ?? locale.ind.paramLabels[name]?.[param.label];
          expect(label, `${language} parameter ${name}.${param.label}`).toBeTruthy();
        }
      }
    }
  });

  it("returns empty output for empty input", () => {
    for (const name of NEW_NAMES) {
      expect(runCalc(byName.get(name)!, [])).toEqual([]);
    }
  });

  it("invalid zero periods produce null figures rather than NaN or exceptions", () => {
    const bars = constantBars(8);
    for (const name of NEW_NAMES) {
      const template = byName.get(name)!;
      if (template.calcParams.length === 0) continue;
      const params = [...template.calcParams];
      params[0] = 0;
      const result = runCalc(template, bars, params);
      for (const row of result) {
        for (const key of figureKeys(template)) expect(row[key]).toBeNull();
      }
    }
  });

  it("constant prices and zero-volume edge inputs never produce NaN or Infinity", () => {
    for (const volume of [100, 0]) {
      const bars = constantBars(42, 10, volume);
      for (const name of NEW_NAMES) {
        const template = byName.get(name)!;
        const result = runCalc(template, bars);
        expect(result).toHaveLength(bars.length);
        for (const row of result) {
          for (const key of figureKeys(template)) {
            expect(finiteOrNull(row[key]), `${name}.${key} with volume ${volume}`).toBe(true);
          }
        }
      }
    }
  });
});
