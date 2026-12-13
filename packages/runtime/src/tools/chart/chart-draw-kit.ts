/**
 * What every part of the chart drawing shares: the ink constants, the escaping
 * and rounding of its markup, the frame the plot fills, and the options a
 * drawing can state beyond its spec.
 */

export const FONT = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
export const AXIS = "#94A3B8";
export const GRID = "#E2E8F0";
export const INK = "#0F172A";
export const MUTED = "#475569";

export const r1 = (n: number) => Math.round(n * 10) / 10;

export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What a drawing can state beyond its spec; every field defaults to the plain
 * drawing. `axis`: the value axis' bounds and units (`scale: "office"` picks
 * the bounds the way Excel's automatic axis does, see `chart-axis-scale.ts`),
 * `grid` / `minorGrid`: gridline colors (`false`: none), `legend`: whether it
 * shows (`show`: also for one series) and `legendPos` where, `labels` /
 * `labelStyle`: value labels, `text`: font, size and color of the chart's
 * text, `axisLine`: the category axis line, `plotFill`: the plot area's paint,
 * `gap` / `overlap`: bar spacing in percent of a bar's width.
 */
export interface ChartDrawOptions {
  axis?: { min?: number; max?: number; major?: number; minor?: number; scale?: "office" };
  grid?: string | false;
  minorGrid?: string;
  legend?: "auto" | "none" | "show";
  legendPos?: "top" | "bottom" | "left" | "right";
  labels?: boolean;
  labelStyle?: { position?: "outside" | "inside" | "center"; format?: string };
  text?: { font?: string; size?: number; color?: string };
  axisLine?: string | false;
  plotFill?: string;
  gap?: number;
  overlap?: number;
}

/** `font-size` and `fill` of a text of the chart: the drawing's own unless the options state the chart's text. */
export function textStyle(options: ChartDrawOptions, size: number, fill: string): string {
  return `font-size="${options.text?.size ?? size}" fill="${options.text?.color ?? fill}"`;
}
