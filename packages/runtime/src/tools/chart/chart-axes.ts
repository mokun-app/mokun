/**
 * The axes of a chart with a value axis: the range and scale of the values, the
 * category labels, the value ticks with their gridlines, and value labels.
 */

import { truncateWithin } from "../../utils/text-utils.js";
import { escapeXml } from "../../utils/xml-lite.js";
import { dataExtent, isStacked, niceTicks, officeAxis, stackExtent } from "./chart-axis-scale.js";
import {
  AXIS,
  GRID,
  INK,
  MUTED,
  r1,
  textStyle,
  type ChartDrawOptions,
  type Frame
} from "./chart-draw-kit.js";
import { formatByCode, formatChartValue } from "./chart-number-format.js";
import type { ChartSpec } from "./chart-spec.js";

function valueRange(spec: ChartSpec): [number, number] {
  let min = 0;
  let max = 0;
  if (isStacked(spec)) return stackExtent(spec);
  for (const s of spec.series)
    for (const v of s.values)
      if (Number.isFinite(v)) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
  if (spec.type === "line" && !spec.area) {
    const finite = spec.series.flatMap((s) => s.values.filter(Number.isFinite));
    const lo = Math.min(...finite);
    // Lines need not start at zero when every value is far above it.
    if (lo > 0 && lo > max * 0.5) min = lo;
  }
  return [min, max];
}

export interface ValueScale {
  ticks: number[];
  minorTicks: number[];
  lo: number;
  hi: number;
}

/**
 * Ticks and bounds of the value axis: the Office automatic axis when the drawing
 * asks for it or names a unit, else nice ticks over the data, or exactly the
 * bounds a drawing declares.
 */
export function valueScale(spec: ChartSpec, axis: ChartDrawOptions["axis"]): ValueScale {
  if (axis && (axis.scale === "office" || axis.major !== undefined || axis.minor !== undefined)) {
    return officeAxis(dataExtent(spec), axis);
  }
  const [dataMin, dataMax] = valueRange(spec);
  const min = axis?.min ?? dataMin;
  const max = axis?.max ?? dataMax;
  const ticks = niceTicks(min, max);
  const declared = axis?.min !== undefined || axis?.max !== undefined;
  const lo = axis?.min ?? ticks[0]!;
  const hi = axis?.max ?? ticks[ticks.length - 1]!;
  return {
    ticks: declared ? ticks.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9) : ticks,
    minorTicks: [],
    lo,
    hi
  };
}

export function categoryAxis(
  spec: ChartSpec,
  frame: Frame,
  horizontal: boolean,
  options: ChartDrawOptions,
  edges = false
): string[] {
  const parts: string[] = [];
  const n = spec.categories.length;
  const band = (horizontal ? frame.h : frame.w) / n;
  const rotate = !horizontal && (n > 8 || spec.categories.some((c) => c.length > 12));
  const style = textStyle(options, 11, MUTED);
  spec.categories.forEach((label, i) => {
    const center = edges
      ? frame.x + (frame.w * i) / (n - 1)
      : (horizontal ? frame.y : frame.x) + band * (i + 0.5);
    const text = escapeXml(truncateWithin(label, horizontal ? 18 : rotate ? 16 : 14));
    if (horizontal) {
      parts.push(
        `<text x="${r1(frame.x - 8)}" y="${r1(center + 4)}" text-anchor="end" ${style}>${text}</text>`
      );
    } else if (rotate) {
      const y = frame.y + frame.h + 14;
      parts.push(
        `<text x="${r1(center)}" y="${r1(y)}" text-anchor="end" ${style} transform="rotate(-35 ${r1(center)} ${r1(y)})">${text}</text>`
      );
    } else {
      parts.push(
        `<text x="${r1(center)}" y="${r1(frame.y + frame.h + 18)}" text-anchor="middle" ${style}>${text}</text>`
      );
    }
  });
  return parts;
}

/** The color of the line at zero and under the categories; false: the drawing has none of its own. */
export const baselineInk = (options: ChartDrawOptions): string | false =>
  options.axisLine === undefined ? AXIS : options.axisLine;

function gridLine(frame: Frame, pos: number, horizontal: boolean, stroke: string): string {
  return horizontal
    ? `<line x1="${r1(pos)}" y1="${r1(frame.y)}" x2="${r1(pos)}" y2="${r1(frame.y + frame.h)}" stroke="${stroke}"/>`
    : `<line x1="${r1(frame.x)}" y1="${r1(pos)}" x2="${r1(frame.x + frame.w)}" y2="${r1(pos)}" stroke="${stroke}"/>`;
}

export function valueAxis(
  spec: ChartSpec,
  frame: Frame,
  scale: ValueScale,
  horizontal: boolean,
  position: (v: number) => number,
  options: ChartDrawOptions
): string[] {
  const parts: string[] = [];
  const grid = options.grid === undefined ? GRID : options.grid;
  const base = baselineInk(options);
  const style = textStyle(options, 11, MUTED);
  if (options.minorGrid) {
    for (const tick of scale.minorTicks) {
      parts.push(gridLine(frame, position(tick), horizontal, options.minorGrid));
    }
  }
  for (const tick of scale.ticks) {
    const pos = position(tick);
    const line = tick === 0 && base !== false ? base : grid;
    if (line) parts.push(gridLine(frame, pos, horizontal, line));
    parts.push(
      horizontal
        ? `<text x="${r1(pos)}" y="${r1(frame.y + frame.h + 16)}" text-anchor="middle" ${style}>${escapeXml(formatChartValue(tick, spec))}</text>`
        : `<text x="${r1(frame.x - 8)}" y="${r1(pos + 4)}" text-anchor="end" ${style}>${escapeXml(formatChartValue(tick, spec))}</text>`
    );
  }
  return parts;
}

export function valueLabel(
  spec: ChartSpec,
  value: number,
  x: number,
  y: number,
  anchor: string,
  options: ChartDrawOptions
): string {
  const code = options.labelStyle?.format;
  const text =
    (code ? formatByCode(value, code, spec.locale) : null) ?? formatChartValue(value, spec);
  return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" ${textStyle(options, 11, INK)}>${escapeXml(text)}</text>`;
}
