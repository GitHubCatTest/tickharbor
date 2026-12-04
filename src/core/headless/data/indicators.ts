export interface IndicatorParamConfig {
  label: string;
  defaultValue: number;
}

export interface IndicatorDefinition {
  name: string;
  localeKey: string;
  params: IndicatorParamConfig[];
}

export const MAIN_INDICATORS: string[] = [
  "MA",
  "EMA",
  "SMA",
  "BOLL",
  "SAR",
  "BBI",
  "BOLL_TV",
  "Ichimoku",
  "SuperTrend",
  "HMA",
  "VWAP",
  "PivotPoints",
  "MA_Ribbon",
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

export const SUB_INDICATORS: string[] = [
  "MA",
  "EMA",
  "VOL",
  "MACD",
  "BOLL",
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
  "SAR",
  "SMA",
  "ROC",
  "PVT",
  "BBI",
  "AO",
  "MACD_TV",
  "RSI_TV",
  "CCI_TV",
  "Stochastic",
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

export const INDICATOR_PARAMS: Record<string, IndicatorDefinition> = {
  // Built-in MA/EMA/RSI were missing even though they appear in the
  // MAIN_/SUB_INDICATORS lists, so the params editor couldn't cover them.
  // Defaults mirror the klinecharts built-in calcParams.
  MA: {
    name: "MA",
    localeKey: "ma",
    params: [
      { label: "params_1", defaultValue: 5 },
      { label: "params_2", defaultValue: 10 },
      { label: "params_3", defaultValue: 30 },
      { label: "params_4", defaultValue: 60 },
    ],
  },
  EMA: {
    name: "EMA",
    localeKey: "ema",
    params: [
      { label: "params_1", defaultValue: 6 },
      { label: "params_2", defaultValue: 12 },
      { label: "params_3", defaultValue: 20 },
    ],
  },
  RSI: {
    name: "RSI",
    localeKey: "rsi",
    params: [
      { label: "params_1", defaultValue: 6 },
      { label: "params_2", defaultValue: 12 },
      { label: "params_3", defaultValue: 24 },
    ],
  },
  SMA: {
    name: "SMA",
    localeKey: "sma",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 2 },
    ],
  },
  BOLL: {
    name: "BOLL",
    localeKey: "boll",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "standard_deviation", defaultValue: 2 },
    ],
  },
  SAR: {
    name: "SAR",
    localeKey: "sar",
    params: [
      { label: "params_1", defaultValue: 2 },
      { label: "params_2", defaultValue: 2 },
      { label: "params_3", defaultValue: 20 },
    ],
  },
  BBI: {
    name: "BBI",
    localeKey: "bbi",
    params: [
      { label: "params_1", defaultValue: 3 },
      { label: "params_2", defaultValue: 6 },
      { label: "params_3", defaultValue: 12 },
      { label: "params_4", defaultValue: 24 },
    ],
  },
  MACD: {
    name: "MACD",
    localeKey: "macd",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 26 },
      { label: "params_3", defaultValue: 9 },
    ],
  },
  KDJ: {
    name: "KDJ",
    localeKey: "kdj",
    params: [
      { label: "params_1", defaultValue: 9 },
      { label: "params_2", defaultValue: 3 },
      { label: "params_3", defaultValue: 3 },
    ],
  },
  BRAR: {
    name: "BRAR",
    localeKey: "brar",
    params: [{ label: "params_1", defaultValue: 26 }],
  },
  BIAS: {
    name: "BIAS",
    localeKey: "bias",
    params: [
      { label: "params_1", defaultValue: 6 },
      { label: "params_2", defaultValue: 12 },
      { label: "params_3", defaultValue: 24 },
    ],
  },
  WR: {
    name: "WR",
    localeKey: "wr",
    params: [
      { label: "params_1", defaultValue: 6 },
      { label: "params_2", defaultValue: 10 },
      { label: "params_3", defaultValue: 14 },
    ],
  },
  VOL: {
    name: "VOL",
    localeKey: "vol",
    params: [
      { label: "params_1", defaultValue: 5 },
      { label: "params_2", defaultValue: 10 },
      { label: "params_3", defaultValue: 20 },
    ],
  },
  CCI: {
    name: "CCI",
    localeKey: "cci",
    params: [{ label: "params_1", defaultValue: 20 }],
  },
  DMI: {
    name: "DMI",
    localeKey: "dmi",
    params: [
      { label: "params_1", defaultValue: 14 },
      { label: "params_2", defaultValue: 6 },
    ],
  },
  CR: {
    name: "CR",
    localeKey: "cr",
    params: [
      { label: "params_1", defaultValue: 26 },
      { label: "params_2", defaultValue: 10 },
      { label: "params_3", defaultValue: 20 },
      { label: "params_4", defaultValue: 40 },
      { label: "params_5", defaultValue: 60 },
    ],
  },
  PSY: {
    name: "PSY",
    localeKey: "psy",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 6 },
    ],
  },
  DMA: {
    name: "DMA",
    localeKey: "dma",
    params: [
      { label: "params_1", defaultValue: 10 },
      { label: "params_2", defaultValue: 50 },
      { label: "params_3", defaultValue: 10 },
    ],
  },
  TRIX: {
    name: "TRIX",
    localeKey: "trix",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 9 },
    ],
  },
  OBV: {
    name: "OBV",
    localeKey: "obv",
    params: [{ label: "params_1", defaultValue: 30 }],
  },
  VR: {
    name: "VR",
    localeKey: "vr",
    params: [
      { label: "params_1", defaultValue: 26 },
      { label: "params_2", defaultValue: 6 },
    ],
  },
  MTM: {
    name: "MTM",
    localeKey: "mtm",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 6 },
    ],
  },
  EMV: {
    name: "EMV",
    localeKey: "emv",
    params: [
      { label: "params_1", defaultValue: 14 },
      { label: "params_2", defaultValue: 9 },
    ],
  },
  ROC: {
    name: "ROC",
    localeKey: "roc",
    params: [
      { label: "params_1", defaultValue: 12 },
      { label: "params_2", defaultValue: 6 },
    ],
  },
  PVT: {
    name: "PVT",
    localeKey: "pvt",
    params: [],
  },
  AO: {
    name: "AO",
    localeKey: "ao",
    params: [
      { label: "params_1", defaultValue: 5 },
      { label: "params_2", defaultValue: 34 },
    ],
  },
  BOLL_TV: {
    name: "BOLL_TV",
    localeKey: "boll_tv",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  Ichimoku: {
    name: "Ichimoku",
    localeKey: "ichimoku",
    params: [
      { label: "tenkan", defaultValue: 9 },
      { label: "kijun", defaultValue: 26 },
      { label: "senkou_b", defaultValue: 52 },
      { label: "offset", defaultValue: 26 },
    ],
  },
  SuperTrend: {
    name: "SuperTrend",
    localeKey: "super_trend",
    params: [
      { label: "period", defaultValue: 10 },
      { label: "factor", defaultValue: 3 },
    ],
  },
  HMA: {
    name: "HMA",
    localeKey: "hma",
    params: [{ label: "period", defaultValue: 9 }],
  },
  VWAP: {
    name: "VWAP",
    localeKey: "vwap",
    params: [],
  },
  PivotPoints: {
    name: "PivotPoints",
    localeKey: "pivot_points",
    params: [],
  },
  MA_Ribbon: {
    name: "MA_Ribbon",
    localeKey: "ma_ribbon",
    params: [
      { label: "period_1", defaultValue: 10 },
      { label: "period_2", defaultValue: 20 },
      { label: "period_3", defaultValue: 30 },
      { label: "period_4", defaultValue: 40 },
    ],
  },
  MACD_TV: {
    name: "MACD_TV",
    localeKey: "macd_tv",
    params: [
      { label: "fast", defaultValue: 12 },
      { label: "slow", defaultValue: 26 },
      { label: "signal", defaultValue: 9 },
    ],
  },
  RSI_TV: {
    name: "RSI_TV",
    localeKey: "rsi_tv",
    params: [
      { label: "rsi_period", defaultValue: 14 },
      { label: "ma_period", defaultValue: 14 },
    ],
  },
  CCI_TV: {
    name: "CCI_TV",
    localeKey: "cci_tv",
    params: [{ label: "period", defaultValue: 20 }],
  },
  Stochastic: {
    name: "Stochastic",
    localeKey: "stochastic",
    params: [
      { label: "period", defaultValue: 14 },
      { label: "smooth_k", defaultValue: 3 },
      { label: "smooth_d", defaultValue: 3 },
    ],
  },
  WMA: {
    name: "WMA",
    localeKey: "wma",
    params: [{ label: "period", defaultValue: 20 }],
  },
  VWMA: {
    name: "VWMA",
    localeKey: "vwma",
    params: [{ label: "period", defaultValue: 20 }],
  },
  DEMA: {
    name: "DEMA",
    localeKey: "dema",
    params: [{ label: "period", defaultValue: 20 }],
  },
  TEMA: {
    name: "TEMA",
    localeKey: "tema",
    params: [{ label: "period", defaultValue: 20 }],
  },
  KAMA: {
    name: "KAMA",
    localeKey: "kama",
    params: [
      { label: "er_period", defaultValue: 10 },
      { label: "fast", defaultValue: 2 },
      { label: "slow", defaultValue: 30 },
    ],
  },
  ALMA: {
    name: "ALMA",
    localeKey: "alma",
    params: [
      { label: "period", defaultValue: 9 },
      { label: "sigma", defaultValue: 6 },
      { label: "offset", defaultValue: 0.85 },
    ],
  },
  ZLEMA: {
    name: "ZLEMA",
    localeKey: "zlema",
    params: [{ label: "period", defaultValue: 20 }],
  },
  McGinley: {
    name: "McGinley",
    localeKey: "mcginley",
    params: [{ label: "period", defaultValue: 14 }],
  },
  Donchian: {
    name: "Donchian",
    localeKey: "donchian",
    params: [{ label: "period", defaultValue: 20 }],
  },
  Keltner: {
    name: "Keltner",
    localeKey: "keltner",
    params: [
      { label: "ema_period", defaultValue: 20 },
      { label: "atr_period", defaultValue: 10 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  LinearRegression: {
    name: "LinearRegression",
    localeKey: "linear_regression",
    params: [{ label: "period", defaultValue: 20 }],
  },
  LinearRegressionChannel: {
    name: "LinearRegressionChannel",
    localeKey: "linear_regression_channel",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  ATRTrailingStop: {
    name: "ATRTrailingStop",
    localeKey: "atr_trailing_stop",
    params: [
      { label: "period", defaultValue: 14 },
      { label: "multiplier", defaultValue: 3 },
    ],
  },
  ATRBands: {
    name: "ATRBands",
    localeKey: "atr_bands",
    params: [
      { label: "period", defaultValue: 14 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  ATR: {
    name: "ATR",
    localeKey: "atr",
    params: [{ label: "period", defaultValue: 14 }],
  },
  ADX_DMI: {
    name: "ADX_DMI",
    localeKey: "adx_dmi",
    params: [
      { label: "dmi_period", defaultValue: 14 },
      { label: "adx_period", defaultValue: 14 },
    ],
  },
  Aroon: {
    name: "Aroon",
    localeKey: "aroon",
    params: [{ label: "period", defaultValue: 14 }],
  },
  CMF: {
    name: "CMF",
    localeKey: "cmf",
    params: [{ label: "period", defaultValue: 20 }],
  },
  ChaikinOscillator: {
    name: "ChaikinOscillator",
    localeKey: "chaikin_oscillator",
    params: [
      { label: "fast", defaultValue: 3 },
      { label: "slow", defaultValue: 10 },
    ],
  },
  ADL: {
    name: "ADL",
    localeKey: "adl",
    params: [],
  },
  MFI: {
    name: "MFI",
    localeKey: "mfi",
    params: [{ label: "period", defaultValue: 14 }],
  },
  UltimateOscillator: {
    name: "UltimateOscillator",
    localeKey: "ultimate_oscillator",
    params: [
      { label: "fast", defaultValue: 7 },
      { label: "middle_period", defaultValue: 14 },
      { label: "slow", defaultValue: 28 },
    ],
  },
  StdDev: {
    name: "StdDev",
    localeKey: "stddev",
    params: [{ label: "period", defaultValue: 20 }],
  },
  Variance: {
    name: "Variance",
    localeKey: "variance",
    params: [{ label: "period", defaultValue: 20 }],
  },
  VolumeOscillator: {
    name: "VolumeOscillator",
    localeKey: "volume_oscillator",
    params: [
      { label: "fast", defaultValue: 12 },
      { label: "slow", defaultValue: 26 },
      { label: "signal", defaultValue: 9 },
    ],
  },
  PriceOscillator: {
    name: "PriceOscillator",
    localeKey: "price_oscillator",
    params: [
      { label: "fast", defaultValue: 12 },
      { label: "slow", defaultValue: 26 },
      { label: "signal", defaultValue: 9 },
    ],
  },
  BalanceOfPower: {
    name: "BalanceOfPower",
    localeKey: "balance_of_power",
    params: [{ label: "smooth_period", defaultValue: 14 }],
  },
  ElderForceIndex: {
    name: "ElderForceIndex",
    localeKey: "elder_force_index",
    params: [{ label: "period", defaultValue: 13 }],
  },
  FisherTransform: {
    name: "FisherTransform",
    localeKey: "fisher_transform",
    params: [{ label: "period", defaultValue: 10 }],
  },
  StochasticRSI: {
    name: "StochasticRSI",
    localeKey: "stochastic_rsi",
    params: [
      { label: "rsi_period", defaultValue: 14 },
      { label: "stochastic_period", defaultValue: 14 },
      { label: "smooth_k", defaultValue: 3 },
      { label: "smooth_d", defaultValue: 3 },
    ],
  },
  TrueStrengthIndex: {
    name: "TrueStrengthIndex",
    localeKey: "true_strength_index",
    params: [
      { label: "long_period", defaultValue: 25 },
      { label: "short_period", defaultValue: 13 },
      { label: "signal", defaultValue: 7 },
    ],
  },
  ChandeMomentumOscillator: {
    name: "ChandeMomentumOscillator",
    localeKey: "chande_momentum_oscillator",
    params: [{ label: "period", defaultValue: 14 }],
  },
  ConnorsRSI: {
    name: "ConnorsRSI",
    localeKey: "connors_rsi",
    params: [
      { label: "rsi_period", defaultValue: 3 },
      { label: "streak_period", defaultValue: 2 },
      { label: "rank_period", defaultValue: 100 },
    ],
  },
  BollingerPercentB: {
    name: "BollingerPercentB",
    localeKey: "bollinger_percent_b",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  BollingerBandWidth: {
    name: "BollingerBandWidth",
    localeKey: "bollinger_band_width",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "multiplier", defaultValue: 2 },
    ],
  },
  HistoricalVolatility: {
    name: "HistoricalVolatility",
    localeKey: "historical_volatility",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "annualization_periods", defaultValue: 365 },
    ],
  },
  VortexIndicator: {
    name: "VortexIndicator",
    localeKey: "vortex_indicator",
    params: [{ label: "period", defaultValue: 14 }],
  },
  MassIndex: {
    name: "MassIndex",
    localeKey: "mass_index",
    params: [
      { label: "ema_period", defaultValue: 9 },
      { label: "sum_period", defaultValue: 25 },
    ],
  },
  Envelope: {
    name: "Envelope",
    localeKey: "envelope",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "percent", defaultValue: 10 },
      { label: "ma_type", defaultValue: 0 },
    ],
  },
  ChandelierExit: {
    name: "ChandelierExit",
    localeKey: "chandelier_exit",
    params: [
      { label: "period", defaultValue: 22 },
      { label: "multiplier", defaultValue: 3 },
    ],
  },
  SqueezeMomentum: {
    name: "SqueezeMomentum",
    localeKey: "squeeze_momentum",
    params: [
      { label: "period", defaultValue: 20 },
      { label: "multiplier", defaultValue: 2 },
      { label: "kc_period", defaultValue: 20 },
      { label: "kc_multiplier", defaultValue: 1.5 },
    ],
  },
};
