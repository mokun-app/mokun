/**
 * Deterministic SVG for a ChartSpec — the one drawing of a chart. Dashboards
 * inline it; docx/xlsx embed its PNG raster; pptx uses native charts from the
 * same spec. Pure: same spec → same bytes (coordinates rounded). The parts —
 * axes, bars / lines / areas, circular, legend — live beside this file; this
 * one lays them out and applies the ink.
 */

import { truncateWithin } from "../../utils/text-utils.js";
import { escapeXml } from "../../utils/xml-lite.js";
import { barLike, lineChart, scatterChart } from "./chart-cartesian.js";
import { pieChart } from "./chart-circular.js";
import {
  AXIS,
  FONT,
  GRID,
  INK,
  MUTED,
  r1,
  type ChartDrawOptions,
  type Frame
} from "./chart-draw-kit.js";
import { drawLegend, legendLayout } from "./chart-legend.js";
import type { ChartSpec } from "./chart-spec.js";

export { formatChartValue } from "./chart-number-format.js";
export type { ChartDrawOptions } from "./chart-draw-kit.js";

export const DEFAULT_CHART_PALETTE = [
  "#2563EB",
  "#F59E0B",
  "#10B981",
  "#EF4444",
  "#8B5CF6",
  "#0EA5E9",
  "#F97316",
  "#14B8A6",
  "#EC4899",
  "#64748B",
  "#84CC16",
  "#A855F7"
];

function header(spec: ChartSpec): { parts: string[]; top: number } {
  const parts: string[] = [];
  let top = 14;
  if (spec.title) {
    parts.push(
      `<text x="${r1(spec.width / 2)}" y="26" text-anchor="middle" font-size="17" font-weight="600" fill="${INK}">${escapeXml(truncateWithin(spec.title, 90))}</text>`
    );
    top = 42;
  }
  return { parts, top };
}

/** Without the title — for hosts whose own heading names the chart. */
export function chartWithoutTitle(spec: ChartSpec): ChartSpec {
  const { title: _title, ...drawing } = spec;
  return drawing;
}

/** The drawing only — for hosts that print title and source as their own caption. */
export function chartWithoutCaption(spec: ChartSpec): ChartSpec {
  const { title: _title, source: _source, ...drawing } = spec;
  return drawing;
}

/**
 * `paper` (default): the drawing's own white page and dark ink — documents and
 * dashboards. `host`: no page, ink in `currentColor` with opacity steps, so a
 * chart inline in the chat follows the host's text color in light and dark.
 */
export type ChartInk = "paper" | "host";

/** Paper ink attribute → host ink attribute (the drawing's own constants, exact). */
const HOST_INK: ReadonlyArray<readonly [string, string]> = [
  [`fill="${INK}"`, `fill="currentColor"`],
  [`fill="${MUTED}"`, `fill="currentColor" fill-opacity="0.72"`],
  [`stroke="${AXIS}"`, `stroke="currentColor" stroke-opacity="0.45"`],
  [`stroke="${GRID}"`, `stroke="currentColor" stroke-opacity="0.14"`],
  [`stroke="#fff"`, `stroke="currentColor" stroke-opacity="0.2"`]
];

function withHostInk(parts: string[]): string[] {
  return parts.map((part) =>
    HOST_INK.reduce((text, [paper, host]) => text.split(paper).join(host), part)
  );
}

/** The plot's frame: the drawing less its title, legend, axis labels and source. */
function plotFrame(
  spec: ChartSpec,
  top: number,
  legend: { side: string; reserve: number } | null
): Frame {
  const reserve = (side: string): number => (legend?.side === side ? legend.reserve : 0);
  const bottom =
    (spec.source ? 22 : 6) +
    (spec.type === "pie"
      ? 8
      : spec.categories.some((c) => c.length > 12) || spec.categories.length > 8
        ? 70
        : 30) +
    reserve("bottom");
  const left = (spec.type === "pie" ? 16 : spec.horizontal ? 130 : 70) + reserve("left");
  return {
    x: left,
    y: top + reserve("top") + 8,
    w:
      spec.width - left - (spec.horizontal || spec.type === "scatter" ? 44 : 24) - reserve("right"),
    h: spec.height - top - reserve("top") - 8 - bottom
  };
}

function plotBody(
  spec: ChartSpec,
  frame: Frame,
  palette: string[],
  options: ChartDrawOptions
): string[] {
  if (spec.type === "pie") return pieChart(spec, frame, palette, options);
  if (spec.type === "line") return lineChart(spec, frame, palette, options);
  if (spec.type === "scatter") return scatterChart(spec, frame, palette, options);
  return barLike(spec, frame, palette, options);
}

/** Render a normalized spec to a standalone SVG document. */
export function renderChartSvg(
  spec: ChartSpec,
  palette: string[] = DEFAULT_CHART_PALETTE,
  ink: ChartInk = "paper",
  options: ChartDrawOptions = {}
): string {
  const { parts, top } = header(spec);
  const legend = legendLayout(spec, options);
  const frame = plotFrame(spec, top, legend);
  if (legend) {
    const bottom = spec.height - (spec.source ? 22 : 6) - 6;
    parts.push(...drawLegend(spec, palette, options, legend, { top: top + 6, bottom, frame }));
  }
  if (options.plotFill && spec.type !== "pie") {
    parts.push(
      `<rect x="${r1(frame.x)}" y="${r1(frame.y)}" width="${r1(frame.w)}" height="${r1(frame.h)}" fill="${options.plotFill}"/>`
    );
  }
  parts.push(...plotBody(spec, frame, palette, options));
  if (spec.source) {
    parts.push(
      `<text x="${r1(spec.width - 12)}" y="${r1(spec.height - 8)}" text-anchor="end" font-size="10.5" fill="${MUTED}">${escapeXml(truncateWithin(`Source: ${spec.source}`, 120))}</text>`
    );
  }
  const family = options.text?.font ? `${escapeXml(options.text.font)}, ${FONT}` : FONT;
  if (ink === "host") {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" font-family="${family}">`,
      ...withHostInk(parts),
      "</svg>"
    ].join("\n");
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${spec.width}" height="${spec.height}" viewBox="0 0 ${spec.width} ${spec.height}" font-family="${family}">`,
    `<rect width="${spec.width}" height="${spec.height}" fill="#FFFFFF"/>`,
    ...parts,
    "</svg>"
  ].join("\n");
}
