/**
 * The legend of a chart: a row above or below the plot, or a column beside it.
 * `legendLayout` says how much room it takes, `drawLegend` places it once the
 * plot's frame is known.
 */

import { truncateWithin } from "../../utils/text-utils.js";
import { escapeXml } from "../../utils/xml-lite.js";
import { glyphWidthUnits } from "../../utils/text-segmentation.js";
import { MUTED, r1, textStyle, type ChartDrawOptions, type Frame } from "./chart-draw-kit.js";
import type { ChartSpec } from "./chart-spec.js";

type Side = NonNullable<ChartDrawOptions["legendPos"]>;

export interface LegendLayout {
  side: Side;
  /** Pixels taken from that side of the drawing. */
  reserve: number;
  /** Item names and their widths: 16 px swatch + label, then 12 px before the next (caps and wide fonts run past the estimate). */
  items: Array<{ name: string; width: number }>;
}

/**
 * Height of a legend row above or below the plot.
 * @provenance design
 */
const ROW = 22;
/**
 * Height of one item in a legend column beside the plot.
 * @provenance design
 */
const COLUMN_ROW = 20;

/** The legend a drawing shows and the room it takes; null when it shows none. */
export function legendLayout(spec: ChartSpec, options: ChartDrawOptions): LegendLayout | null {
  if (options.legend === "none" || spec.type === "pie") return null;
  if (options.legend !== "show" && spec.series.length < 2) return null;
  const side = options.legendPos ?? "top";
  const items = spec.series.map((s) => {
    const name = truncateWithin(s.name, 24);
    return { name, width: 28 + glyphWidthUnits(name) * 7 };
  });
  const widest = Math.max(...items.map((item) => item.width));
  return { side, reserve: side === "left" || side === "right" ? widest + 12 : ROW, items };
}

function swatch(x: number, y: number, color: string): string {
  return `<rect x="${r1(x)}" y="${r1(y - 9)}" width="11" height="11" rx="2" fill="${color}"/>`;
}

/** The legend's markup; `top` is the baseline of a row above the plot, `bottom` the one below it. */
export function drawLegend(
  spec: ChartSpec,
  palette: string[],
  options: ChartDrawOptions,
  layout: LegendLayout,
  place: { top: number; bottom: number; frame: Frame }
): string[] {
  const parts: string[] = [];
  const style = textStyle(options, 12, MUTED);
  const label = (x: number, y: number, name: string): string =>
    `<text x="${r1(x + 16)}" y="${r1(y)}" ${style}>${escapeXml(name)}</text>`;
  if (layout.side === "left" || layout.side === "right") {
    const x = layout.side === "left" ? 8 : place.frame.x + place.frame.w + 12;
    const first = place.frame.y + (place.frame.h - layout.items.length * COLUMN_ROW) / 2;
    layout.items.forEach(({ name }, i) => {
      const y = first + COLUMN_ROW * (i + 0.5) + 4;
      parts.push(swatch(x, y, palette[i % palette.length]!), label(x, y, name));
    });
    return parts;
  }
  const y = layout.side === "top" ? place.top : place.bottom;
  const total = layout.items.reduce((sum, item) => sum + item.width, 0);
  let x = Math.max(8, (spec.width - total) / 2);
  layout.items.forEach(({ name, width }, i) => {
    parts.push(swatch(x, y, palette[i % palette.length]!), label(x, y, name));
    x += width;
  });
  return parts;
}
