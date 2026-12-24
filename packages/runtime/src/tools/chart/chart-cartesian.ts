/**
 * The charts drawn over a value axis: bars (clustered, stacked, horizontal),
 * lines, filled areas (plain and stacked) and scatter plots.
 */

import { escapeXml } from "../../utils/xml-lite.js";
import { niceTicks } from "./chart-axis-scale.js";
import { baselineInk, categoryAxis, valueAxis, valueLabel, valueScale } from "./chart-axes.js";
import { MUTED, r1, textStyle, type ChartDrawOptions, type Frame } from "./chart-draw-kit.js";
import { formatChartValue } from "./chart-number-format.js";
import type { ChartSpec } from "./chart-spec.js";

/** Bar width and the offset of its cluster in a category band, from Office's gap width and series overlap (percent of a bar). */
function barGeometry(
  band: number,
  series: number,
  options: ChartDrawOptions
): { size: number; lead: number; step: number } {
  if (options.gap === undefined) {
    const size = (band * 0.72) / series;
    return { size, lead: band * 0.14, step: size };
  }
  const overlap = Math.min(100, Math.max(-100, options.overlap ?? 0)) / 100;
  const size = band / (series - (series - 1) * overlap + options.gap / 100);
  return {
    size,
    lead: (band - size * (series - (series - 1) * overlap)) / 2,
    step: size * (1 - overlap)
  };
}

/** Where a value label sits at the end of a bar from `a` (its base) to `b` (its value), in the bar's own direction. */
function barLabelAt(
  horizontal: boolean,
  a: number,
  b: number,
  offset: number,
  size: number,
  position: NonNullable<ChartDrawOptions["labelStyle"]>["position"]
): [number, number, string] {
  const mid = offset + size / 2;
  if (position === "center") {
    return horizontal ? [(a + b) / 2, mid + 4, "middle"] : [mid, (a + b) / 2 + 4, "middle"];
  }
  if (position === "inside") {
    return horizontal ? [Math.max(a, b) - 4, mid + 4, "end"] : [mid, Math.min(a, b) + 14, "middle"];
  }
  return horizontal ? [Math.max(a, b) + 4, mid + 4, "start"] : [mid, Math.min(a, b) - 5, "middle"];
}

export function barLike(
  spec: ChartSpec,
  frame: Frame,
  palette: string[],
  options: ChartDrawOptions
): string[] {
  const horizontal = spec.horizontal === true;
  const scaled = valueScale(spec, options.axis);
  const { lo, hi } = scaled;
  const scale = horizontal
    ? (v: number) => frame.x + ((v - lo) / (hi - lo)) * frame.w
    : (v: number) => frame.y + frame.h - ((v - lo) / (hi - lo)) * frame.h;
  const within = (v: number): number => Math.min(hi, Math.max(lo, v));
  const parts = [
    ...valueAxis(spec, frame, scaled, horizontal, scale, options),
    ...categoryAxis(spec, frame, horizontal, options)
  ];
  const n = spec.categories.length;
  const band = (horizontal ? frame.h : frame.w) / n;
  const stacked = spec.type === "stacked";
  const groups = stacked ? 1 : spec.series.length;
  const { size, lead, step } = barGeometry(band, groups, options);
  const zero = scale(within(0));
  spec.categories.forEach((_, i) => {
    let pos = 0;
    let neg = 0;
    spec.series.forEach((s, j) => {
      const v = s.values[i]!;
      if (!Number.isFinite(v)) return;
      const base = stacked ? (v >= 0 ? pos : neg) : 0;
      const a = scale(within(base));
      const b = scale(within(base + v));
      if (stacked) {
        if (v >= 0) pos += v;
        else neg += v;
      }
      const offset = (horizontal ? frame.y : frame.x) + band * i + lead + (stacked ? 0 : step * j);
      const color = palette[j % palette.length]!;
      if (horizontal) {
        parts.push(
          `<rect x="${r1(Math.min(a, b))}" y="${r1(offset)}" width="${r1(Math.max(1, Math.abs(b - a)))}" height="${r1(size)}" fill="${color}"/>`
        );
      } else {
        parts.push(
          `<rect x="${r1(offset)}" y="${r1(Math.min(a, b))}" width="${r1(size)}" height="${r1(Math.max(1, Math.abs(b - a)))}" fill="${color}"/>`
        );
      }
      if (options.labels && !stacked) {
        const [x, y, anchor] = barLabelAt(
          horizontal,
          a,
          b,
          offset,
          size,
          options.labelStyle?.position
        );
        parts.push(valueLabel(spec, v, x, y, anchor, options));
      }
    });
  });
  const base = baselineInk(options);
  if (base !== false) {
    parts.push(
      horizontal
        ? `<line x1="${r1(zero)}" y1="${r1(frame.y)}" x2="${r1(zero)}" y2="${r1(frame.y + frame.h)}" stroke="${base}"/>`
        : `<line x1="${r1(frame.x)}" y1="${r1(zero)}" x2="${r1(frame.x + frame.w)}" y2="${r1(zero)}" stroke="${base}"/>`
    );
  }
  return parts;
}

/** Filled areas from the axis' zero (or its lower end) to each series; stacked, each starts where the one below ends. */
function areaSeries(
  spec: ChartSpec,
  palette: string[],
  position: (i: number) => number,
  scale: (v: number) => number,
  origin: number
): string[] {
  const xs = spec.categories.map((_, i) => position(i));
  if (xs.length < 2) return [];
  const stacked = spec.area === "stacked";
  const run = (ys: number[]): string[] => xs.map((x, i) => `${r1(x)},${r1(scale(ys[i]!))}`);
  const below = spec.categories.map(() => origin);
  const parts: string[] = [];
  spec.series.forEach((s, j) => {
    const color = palette[j % palette.length]!;
    const top = s.values.map(
      (v, i) => (stacked ? below[i]! : origin) + (Number.isFinite(v) ? v : 0)
    );
    const outline = [...run(top), ...run(stacked ? below : below.map(() => origin)).reverse()];
    parts.push(
      `<path d="M${outline.join(" L")} Z" fill="${color}" fill-opacity="${stacked ? 1 : 0.8}"/>`,
      `<polyline points="${run(top).join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`
    );
    if (stacked) top.forEach((v, i) => (below[i] = v));
  });
  return parts;
}

export function lineChart(
  spec: ChartSpec,
  frame: Frame,
  palette: string[],
  options: ChartDrawOptions
): string[] {
  const scaled = valueScale(spec, options.axis);
  const { lo, hi } = scaled;
  const scale = (v: number) => frame.y + frame.h - ((v - lo) / (hi - lo)) * frame.h;
  const n = spec.categories.length;
  const band = frame.w / n;
  // A filled area runs edge to edge, the way Office draws it; lines sit in the middle of their band.
  const edges = spec.area !== undefined && n > 1;
  const at = (i: number): number =>
    edges ? frame.x + (frame.w * i) / (n - 1) : frame.x + band * (i + 0.5);
  const parts = [
    ...valueAxis(spec, frame, scaled, false, scale, options),
    ...categoryAxis(spec, frame, false, options, edges)
  ];
  if (spec.area) {
    parts.push(...areaSeries(spec, palette, at, scale, Math.min(hi, Math.max(lo, 0))));
    return parts;
  }
  spec.series.forEach((s, j) => {
    const color = palette[j % palette.length]!;
    const points = s.values
      .map((v, i) => (Number.isFinite(v) ? `${r1(at(i))},${r1(scale(v))}` : null))
      .filter((p): p is string => p !== null);
    if (points.length > 1)
      parts.push(
        `<polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`
      );
    s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      const x = at(i);
      const y = scale(v);
      parts.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="3.5" fill="${color}"/>`);
      if (options.labels) parts.push(valueLabel(spec, v, x, y - 8, "middle", options));
    });
  });
  return parts;
}

export function scatterChart(
  spec: ChartSpec,
  frame: Frame,
  palette: string[],
  options: ChartDrawOptions
): string[] {
  const xs = spec.series.flatMap((s) =>
    (s.x ?? s.values.map((_, i) => i + 1)).filter(Number.isFinite)
  );
  const ys = spec.series.flatMap((s) => s.values.filter(Number.isFinite));
  const xt = niceTicks(Math.min(...xs), Math.max(...xs));
  const yt = niceTicks(Math.min(0, ...ys), Math.max(...ys));
  const sx = (v: number) => frame.x + ((v - xt[0]!) / (xt[xt.length - 1]! - xt[0]!)) * frame.w;
  const sy = (v: number) =>
    frame.y + frame.h - ((v - yt[0]!) / (yt[yt.length - 1]! - yt[0]!)) * frame.h;
  const parts = [
    ...valueAxis(
      spec,
      frame,
      { ticks: yt, minorTicks: [], lo: yt[0]!, hi: yt[yt.length - 1]! },
      false,
      sy,
      options
    )
  ];
  const style = textStyle(options, 11, MUTED);
  for (const tick of xt) {
    parts.push(
      `<text x="${r1(sx(tick))}" y="${r1(frame.y + frame.h + 16)}" text-anchor="middle" ${style}>${escapeXml(formatChartValue(tick, spec.locale ? { locale: spec.locale } : {}))}</text>`
    );
  }
  spec.series.forEach((s, j) => {
    const color = palette[j % palette.length]!;
    s.values.forEach((v, i) => {
      const x = s.x?.[i] ?? i + 1;
      if (Number.isFinite(v) && Number.isFinite(x)) {
        parts.push(
          `<circle cx="${r1(sx(x))}" cy="${r1(sy(v))}" r="4" fill="${color}" fill-opacity="0.85"/>`
        );
      }
    });
  });
  return parts;
}
