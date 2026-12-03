import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Oklch = readonly [lightness: number, chroma: number, hue: number];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractBlock(css: string, selector: string): string {
  const match = css.match(
    new RegExp(`${escapeRegExp(selector)}\\s*\\{([\\s\\S]*?)\\}`, "m"),
  );
  if (!match) throw new Error(`Missing CSS block for ${selector}`);
  return match[1];
}

function oklchToken(block: string, name: string): Oklch {
  const match = block.match(
    new RegExp(`--${escapeRegExp(name)}\\s*:\\s*oklch\\(([^)]+)\\)`),
  );
  if (!match) throw new Error(`Missing OKLCH token --${name}`);
  const parts = match[1]
    .split("/")[0]
    .trim()
    .split(/\s+/)
    .map((part) => Number(part));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error(`Invalid OKLCH token --${name}: ${match[1]}`);
  }
  return [parts[0], parts[1], parts[2]];
}

function oklchToSrgb([lightness, chroma, hue]: Oklch): readonly [number, number, number] {
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);

  const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = lightness - 0.1055613458 * a - 0.0638541729 * b;
  const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;

  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;

  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const gamma = (channel: number) => {
    const clamped = Math.min(1, Math.max(0, channel));
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  };

  return [gamma(red), gamma(green), gamma(blue)];
}

function relativeLuminance([red, green, blue]: readonly [number, number, number]): number {
  const linear = (channel: number) =>
    channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

function contrastRatio(foreground: Oklch, background: Oklch): number {
  const first = relativeLuminance(oklchToSrgb(foreground));
  const second = relativeLuminance(oklchToSrgb(background));
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixOklch(color: Oklch, base: Oklch, colorWeight: number): Oklch {
  return [
    color[0] * colorWeight + base[0] * (1 - colorWeight),
    color[1] * colorWeight + base[1] * (1 - colorWeight),
    color[2],
  ];
}

function readTheme(fileName: string, selector: string): (token: string) => Oklch {
  const css = readFileSync(join(process.cwd(), "src", fileName), "utf8");
  const block = extractBlock(css, selector);
  return (token) => oklchToken(block, token);
}

describe("semantic color token contrast", () => {
  const globalLight = readTheme("styles/index.css", ":root");
  const globalDark = readTheme("styles/index.css", ".dark");
  const chartLight = readTheme("features/chart/chart.css", ".chart-app");
  const chartDark = readTheme("features/chart/chart.css", ".dark .chart-app");

  const themes = [
    ["global light", globalLight],
    ["global dark", globalDark],
    ["chart light", chartLight],
    ["chart dark", chartDark],
  ] as const;

  it.each(themes)("%s keeps primary text, muted text, market colors, and destructive text at AA contrast", (_name, theme) => {
    const background = theme("background");
    expect(contrastRatio(theme("foreground"), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("muted-foreground"), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("primary-text"), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("bull-text"), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("bear-text"), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("destructive-text"), background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)("%s keeps market/destructive text readable on translucent semantic fills", (_name, theme) => {
    const card = theme("card");
    expect(contrastRatio(theme("bull-text"), mixOklch(theme("bull"), card, 0.15))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("bear-text"), mixOklch(theme("bear"), card, 0.15))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("destructive-text"), mixOklch(theme("destructive"), card, 0.2))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)("%s keeps filled primary/market control foregrounds at AA contrast", (_name, theme) => {
    expect(contrastRatio(theme("primary-foreground"), theme("primary"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("bull-foreground"), theme("bull"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme("bear-foreground"), theme("bear"))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)("%s keeps focus rings visible against the base surface", (_name, theme) => {
    expect(contrastRatio(theme("ring"), theme("background"))).toBeGreaterThanOrEqual(3);
  });

  it("routes semantic text utilities through dedicated readable text tokens", () => {
    const css = readFileSync(join(process.cwd(), "src", "styles/index.css"), "utf8");
    expect(css).toContain("color: var(--primary-text, var(--primary));");
    expect(css).toContain("color: var(--bull-text, var(--bull));");
    expect(css).toContain("color: var(--bear-text, var(--bear));");
    expect(css).toContain("color: var(--destructive-text, var(--destructive));");
  });
});
