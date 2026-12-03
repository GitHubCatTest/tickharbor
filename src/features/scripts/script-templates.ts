/**
 * Built-in script templates for the local script library.
 *
 * Templates are plain JavaScript bodies executed by the script editor's
 * best-effort wrapper (NOT a sandbox — see useScriptEditor). Each template
 * must return one object per candle; each key becomes one chart series.
 * `key` is stable for i18n lookups (`se.templates.<key>`); `name`/`description`
 * are English fallbacks.
 */
export interface ScriptTemplate {
  key: string;
  name: string;
  description: string;
  params: string;
  placement: "main" | "sub";
  code: string;
}

export const SCRIPT_TEMPLATES: readonly ScriptTemplate[] = [
  {
    key: "rsi-bollinger",
    name: "RSI + Bollinger Bands",
    description: "RSI with Bollinger Bands of close in a sub pane.",
    params: "14",
    placement: "sub",
    code: `// RSI + Bollinger Bands
// Available: TA, dataList, params

const period = params[0] ?? 14
const closes = dataList.map(d => d.close)

const rsi  = TA.rsi(closes, period)
const boll = TA.bollinger(closes, period, 2)

// Return one object per candle — each key = one line on chart
return rsi.map((v, i) => ({
  rsi:   v,
  upper: boll.upper[i],
  mid:   boll.mid[i],
  lower: boll.lower[i],
}))`,
  },
  {
    key: "ma-crossover",
    name: "MA Crossover",
    description: "Fast and slow exponential moving averages on the main chart.",
    params: "9, 21",
    placement: "main",
    code: `// MA Crossover — fast/slow EMA overlaid on the candles
// params: fast period, slow period

const fastPeriod = params[0] ?? 9
const slowPeriod = params[1] ?? 21
const closes = dataList.map(d => d.close)

const fast = TA.ema(closes, fastPeriod)
const slow = TA.ema(closes, slowPeriod)

return closes.map((_, i) => ({
  fast: fast[i],
  slow: slow[i],
}))`,
  },
  {
    key: "macd",
    name: "MACD",
    description: "Moving average convergence/divergence with signal line.",
    params: "12, 26, 9",
    placement: "sub",
    code: `// MACD — params: fast period, slow period, signal period

const fastPeriod   = params[0] ?? 12
const slowPeriod   = params[1] ?? 26
const signalPeriod = params[2] ?? 9
const closes = dataList.map(d => d.close)

const result = TA.macd(closes, fastPeriod, slowPeriod, signalPeriod)

return closes.map((_, i) => ({
  dif:    result.dif[i],
  signal: result.dea[i],
  hist:   result.macd[i],
}))`,
  },
  {
    key: "atr-bands",
    name: "ATR Bands",
    description: "EMA midline with average true range bands on the main chart.",
    params: "14, 2",
    placement: "main",
    code: `// ATR Bands — EMA midline +/- multiplier * ATR
// params: period, multiplier

const period     = params[0] ?? 14
const multiplier = params[1] ?? 2

const closes = dataList.map(d => d.close)
const highs  = dataList.map(d => d.high)
const lows   = dataList.map(d => d.low)

const mid = TA.ema(closes, period)
const atr = TA.atr(highs, lows, closes, period)

return closes.map((_, i) => {
  const m = mid[i]
  const a = atr[i]
  const spread = m !== null && a !== null ? a * multiplier : null
  return {
    mid:   m,
    upper: spread !== null ? m + spread : null,
    lower: spread !== null ? m - spread : null,
  }
})`,
  },
  {
    key: "volume-oscillator",
    name: "Volume Oscillator",
    description: "Difference between fast and slow volume EMAs.",
    params: "5, 20",
    placement: "sub",
    code: `// Volume Oscillator — fast volume EMA minus slow volume EMA
// params: fast period, slow period

const fastPeriod = params[0] ?? 5
const slowPeriod = params[1] ?? 20
const volumes = dataList.map(d => d.volume)

const fast = TA.ema(volumes, fastPeriod)
const slow = TA.ema(volumes, slowPeriod)

return volumes.map((_, i) => {
  const f = fast[i]
  const s = slow[i]
  return {
    osc: f !== null && s !== null ? f - s : null,
  }
})`,
  },
];

export function getScriptTemplate(key: string): ScriptTemplate | undefined {
  return SCRIPT_TEMPLATES.find((template) => template.key === key);
}
