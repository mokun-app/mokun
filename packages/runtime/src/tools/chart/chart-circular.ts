/**
 * A pie, or a doughnut when the spec names a hole: one slice per category with
 * its share inside, and the legend (`label · value`) beside it, or below it when
 * the drawing is too narrow.
 */

import { truncateWithin } from "../../utils/text-utils.js";
import { escapeXml } from "../../utils/xml-lite.js";
import { glyphWidthUnits } from "../../utils/text-segmentation.js";
import { MUTED, r1, textStyle, type ChartDrawOptions, type Frame } from "./chart-draw-kit.js";
import { formatChartValue } from "./chart-number-format.js";
import type { ChartSpec } from "./chart-spec.js";

/**
 * Height of one legend row of a pie: swatch + `label · value`, at 12 px.
 * @provenance design
 */
const PIE_LEGEND_ROW = 22;
const pieLegendText = (label: string, value: number, spec: ChartSpec): string =>
  `${truncateWithin(label, 28)} · ${formatChartValue(value, spec)}`;
const pieLegendWidth = (texts: readonly string[]): number =>
  17 + Math.max(0, ...texts.map((text) => glyphWidthUnits(text) * 7));

interface Ring {
  cx: number;
  cy: number;
  radius: number;
  /** Inner radius; 0 for a pie. */
  inner: number;
}

const point = (ring: Ring, radius: number, angle: number): string =>
  `${r1(ring.cx + radius * Math.cos(angle))},${r1(ring.cy + radius * Math.sin(angle))}`;

/** One slice from `angle` over `sweep`: a wedge, or a band between the two radii. */
function slicePath(ring: Ring, angle: number, sweep: number): string {
  const large = sweep > Math.PI ? 1 : 0;
  const { radius, inner } = ring;
  const end = angle + sweep;
  if (inner === 0) {
    return `M${r1(ring.cx)},${r1(ring.cy)} L${point(ring, radius, angle)} A${r1(radius)},${r1(radius)} 0 ${large} 1 ${point(ring, radius, end)} Z`;
  }
  return `M${point(ring, radius, angle)} A${r1(radius)},${r1(radius)} 0 ${large} 1 ${point(ring, radius, end)} L${point(ring, inner, end)} A${r1(inner)},${r1(inner)} 0 ${large} 0 ${point(ring, inner, angle)} Z`;
}

/** A single slice that is the whole circle: a disc, or two circles cut out of each other. */
function wholeShape(ring: Ring, color: string): string {
  const { cx, cy, radius, inner } = ring;
  if (inner === 0)
    return `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(radius)}" fill="${color}"/>`;
  const circle = (r: number, sweep: number): string =>
    `M${r1(cx + r)},${r1(cy)} A${r1(r)},${r1(r)} 0 1 ${sweep} ${r1(cx - r)},${r1(cy)} A${r1(r)},${r1(r)} 0 1 ${sweep} ${r1(cx + r)},${r1(cy)} Z`;
  return `<path d="${circle(radius, 1)} ${circle(inner, 0)}" fill="${color}"/>`;
}

export function pieChart(
  spec: ChartSpec,
  frame: Frame,
  palette: string[],
  options: ChartDrawOptions
): string[] {
  const values = spec.series[0]!.values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const texts = spec.categories.map((label, i) => pieLegendText(label, values[i]!, spec));
  const legendW = pieLegendWidth(texts);
  let radius = Math.min(frame.h, frame.w * 0.55) / 2;
  // A narrow drawing has no room for the legend beside the pie: it goes below, full size.
  const below = frame.x + 8 + radius * 2 + 28 + legendW > frame.x + frame.w;
  const legendRows = below ? spec.categories.length * PIE_LEGEND_ROW : 0;
  if (below) radius = Math.max(24, Math.min(frame.h - legendRows - 12, frame.w - 16) / 2);
  const cx = below ? frame.x + frame.w / 2 : frame.x + radius + 8;
  const cy = below ? frame.y + radius : frame.y + frame.h / 2;
  const ring: Ring = { cx, cy, radius, inner: radius * (spec.hole ?? 0) };
  const labelRadius = spec.hole ? (radius + ring.inner) / 2 : radius * 0.62;
  const parts: string[] = [];
  let angle = -Math.PI / 2;
  values.forEach((v, i) => {
    const color = palette[i % palette.length]!;
    const sweep = (v / total) * Math.PI * 2;
    if (sweep >= Math.PI * 2 - 1e-6) {
      parts.push(wholeShape(ring, color));
    } else if (sweep > 0) {
      parts.push(
        `<path d="${slicePath(ring, angle, sweep)}" fill="${color}" stroke="#fff" stroke-width="1.5"/>`
      );
      if (v / total >= 0.06) {
        const mid = angle + sweep / 2;
        parts.push(
          `<text x="${r1(cx + labelRadius * Math.cos(mid))}" y="${r1(cy + labelRadius * Math.sin(mid) + 4)}" text-anchor="middle" font-size="12" font-weight="600" fill="#fff">${Math.round((v / total) * 100)}%</text>`
        );
      }
    }
    angle += sweep;
  });
  const legendX = below ? Math.max(frame.x, frame.x + (frame.w - legendW) / 2) : cx + radius + 28;
  const rowH = below
    ? PIE_LEGEND_ROW
    : Math.min(PIE_LEGEND_ROW, frame.h / Math.max(1, spec.categories.length));
  const firstRow = below ? cy + radius + 12 : cy - (spec.categories.length * rowH) / 2;
  const style = textStyle(options, 12, MUTED);
  texts.forEach((text, i) => {
    const y = firstRow + rowH * (i + 0.5);
    parts.push(
      `<rect x="${r1(legendX)}" y="${r1(y - 6)}" width="11" height="11" rx="2" fill="${palette[i % palette.length]}"/>`
    );
    parts.push(`<text x="${r1(legendX + 17)}" y="${r1(y + 4)}" ${style}>${escapeXml(text)}</text>`);
  });
  return parts;
}
