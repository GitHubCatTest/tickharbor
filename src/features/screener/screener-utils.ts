import type {
  ScreenerSort,
  ScreenerSortKey,
  ScreenerTicker,
} from "./types";

const collator = new Intl.Collator("en", { sensitivity: "base" });

function numericValue(row: ScreenerTicker, key: Exclude<ScreenerSortKey, "symbol">) {
  switch (key) {
    case "price":
      return row.price;
    case "change":
      return row.changePercent;
    case "volume":
      return row.volume;
    case "high":
      return row.high;
    case "low":
      return row.low;
  }
}

export function sortScreenerRows(
  rows: readonly ScreenerTicker[],
  sort: ScreenerSort,
): ScreenerTicker[] {
  const direction = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const result =
      sort.key === "symbol"
        ? collator.compare(a.ticker, b.ticker) ||
          collator.compare(a.source, b.source)
        : numericValue(a, sort.key) - numericValue(b, sort.key);
    return result * direction;
  });
}

export function filterScreenerRows(
  rows: readonly ScreenerTicker[],
  query: string,
  source: string,
): ScreenerTicker[] {
  const q = query.trim().toLowerCase();
  const compactQuery = q.replace(/[-_/\s]/g, "");
  return rows.filter((row) => {
    if (source !== "all" && row.source !== source) return false;
    if (!q) return true;
    const ticker = row.ticker.toLowerCase();
    const compactTicker = ticker.replace(/[-_/\s]/g, "");
    return (
      ticker.includes(q) ||
      compactTicker.includes(compactQuery) ||
      row.name.toLowerCase().includes(q) ||
      row.exchange.toLowerCase().includes(q)
    );
  });
}

export function topRowsByVolume(
  rows: readonly ScreenerTicker[],
  count: number,
): ScreenerTicker[] {
  return [...rows].sort((a, b) => b.volume - a.volume).slice(0, count);
}

export interface TreemapRect {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface WeightedItem {
  index: number;
  weight: number;
}

function worstAspect(row: readonly WeightedItem[], side: number): number {
  const sum = row.reduce((acc, item) => acc + item.weight, 0);
  const min = Math.min(...row.map((item) => item.weight));
  const max = Math.max(...row.map((item) => item.weight));
  if (sum <= 0 || side <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(
    (side * side * max) / (sum * sum),
    (sum * sum) / (side * side * min),
  );
}

/**
 * Small dependency-free squarified treemap layout. Input weights are scaled to
 * the output rectangle; returned indexes refer to the original input order.
 */
export function squarifiedTreemap(
  weights: readonly number[],
  width: number,
  height: number,
): TreemapRect[] {
  if (width <= 0 || height <= 0 || weights.length === 0) return [];

  const clean = weights.map((weight, index) => ({
    index,
    weight: Number.isFinite(weight) && weight > 0 ? weight : 0,
  }));
  const totalWeight = clean.reduce((acc, item) => acc + item.weight, 0);
  if (totalWeight <= 0) {
    return weights.map((_, index) => ({
      index,
      x: 0,
      y: 0,
      width,
      height,
    }));
  }

  const scale = (width * height) / totalWeight;
  const remaining = clean
    .filter((item) => item.weight > 0)
    .map((item) => ({ ...item, weight: item.weight * scale }))
    .sort((a, b) => b.weight - a.weight);

  const rects: TreemapRect[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let row: WeightedItem[] = [];

  const layoutRow = () => {
    if (row.length === 0) return;
    const rowArea = row.reduce((acc, item) => acc + item.weight, 0);
    if (rowArea <= 0) {
      row = [];
      return;
    }

    if (w >= h) {
      const stripWidth = Math.min(w, rowArea / h);
      let offsetY = y;
      row.forEach((item, rowIndex) => {
        const itemHeight =
          rowIndex === row.length - 1
            ? y + h - offsetY
            : item.weight / stripWidth;
        rects.push({
          index: item.index,
          x,
          y: offsetY,
          width: stripWidth,
          height: Math.max(0, itemHeight),
        });
        offsetY += itemHeight;
      });
      x += stripWidth;
      w = Math.max(0, w - stripWidth);
    } else {
      const stripHeight = Math.min(h, rowArea / w);
      let offsetX = x;
      row.forEach((item, rowIndex) => {
        const itemWidth =
          rowIndex === row.length - 1
            ? x + w - offsetX
            : item.weight / stripHeight;
        rects.push({
          index: item.index,
          x: offsetX,
          y,
          width: Math.max(0, itemWidth),
          height: stripHeight,
        });
        offsetX += itemWidth;
      });
      y += stripHeight;
      h = Math.max(0, h - stripHeight);
    }
    row = [];
  };

  while (remaining.length > 0) {
    const next = remaining[0];
    const side = Math.min(w, h);
    if (
      row.length === 0 ||
      worstAspect([...row, next], side) <= worstAspect(row, side)
    ) {
      row.push(next);
      remaining.shift();
    } else {
      layoutRow();
    }
  }
  layoutRow();

  return rects.sort((a, b) => a.index - b.index);
}
