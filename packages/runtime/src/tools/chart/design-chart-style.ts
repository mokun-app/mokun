/**
 * The look a declared chart carries beyond its data: bar gap and overlap, the
 * chart's text (font, size, color), the plot area's fill, and how value labels
 * are placed and formatted — what an Office chart part states in `c:gapWidth`,
 * `c:overlap`, `c:txPr`, `c:plotArea/c:spPr` and `c:dLbls`. Read by the chart
 * plane's drawing and by the deck export's native chart. Pure.
 */

import { isRecord } from "../../utils/unknown-record.js";
import { isSafeCssPiece } from "./design-css-value.js";

export type DesignChartLabelPosition = "outside" | "inside" | "center";

export interface DesignChartStyle {
  /** Space between bar clusters, percent of a bar's width. */
  gap?: number;
  /** Bar overlap within a cluster, percent of a bar's width (negative: space). */
  overlap?: number;
  /** The chart's text; `size` in the drawing's own pixels. */
  text?: { font?: string; size?: number; color?: string };
  /** CSS color behind the plot area. */
  plot?: string;
  labelStyle?: { position?: DesignChartLabelPosition; format?: string };
}

/**
 * A doughnut's hole in percent of its radius (`c:holeSize`, ECMA-376 `ST_HoleSize`).
 * @provenance external
 */
export const MIN_HOLE_PERCENT = 10;
/** @provenance external */
export const MAX_HOLE_PERCENT = 90;
/** @provenance external — `c:gapWidth` 0–500 %. */
const MAX_GAP = 500;
/** @provenance cap — a chart text from a footnote to a headline, in px. */
const MAX_TEXT_PX = 200;
/** @provenance cap — a font family list or a number format code as written. */
const MAX_TEXT_CHARS = 80;
const POSITIONS: readonly DesignChartLabelPosition[] = ["outside", "inside", "center"];

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function shortText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= MAX_TEXT_CHARS && !/[<>{}\n\r]/.test(text) ? text : null;
}

function color(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" && value.length <= 64 && isSafeCssPiece(value)
    ? value.trim()
    : null;
}

export type StyleResult = { ok: true; style: DesignChartStyle } | { ok: false; detail: string };

/** The style fields of a declaration block; `bars` says whether gap and overlap apply. */
export function parseChartStyle(raw: Record<string, unknown>, bars: boolean): StyleResult {
  const style: DesignChartStyle = {};
  for (const [key, min, max] of [
    ["gap", 0, MAX_GAP],
    ["overlap", -100, 100]
  ] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!bars || !finite(value) || value < min || value > max) {
      return {
        ok: false,
        detail: `${key} is a number from ${min} to ${max} and applies to bars only.`
      };
    }
    style[key] = value;
  }
  if (raw.text !== undefined) {
    const text = raw.text;
    const font = isRecord(text) && text.font !== undefined ? shortText(text.font) : undefined;
    const ink = isRecord(text) ? color(text.color) : null;
    const size = isRecord(text) ? text.size : undefined;
    if (
      !isRecord(text) ||
      font === null ||
      ink === null ||
      (size !== undefined && !(finite(size) && size > 0 && size <= MAX_TEXT_PX))
    ) {
      return {
        ok: false,
        detail: "text is {font, size, color} with a short font, a size in px and a CSS color."
      };
    }
    style.text = {
      ...(font ? { font } : {}),
      ...(size !== undefined ? { size: size } : {}),
      ...(ink ? { color: ink } : {})
    };
  }
  const plot = color(raw.plot);
  if (plot === null) return { ok: false, detail: "plot must be a short CSS color." };
  if (plot) style.plot = plot;
  if (raw.labelStyle !== undefined) {
    const labels = raw.labelStyle;
    const position = isRecord(labels) ? labels.position : undefined;
    const format =
      isRecord(labels) && labels.format !== undefined ? shortText(labels.format) : undefined;
    if (
      !isRecord(labels) ||
      format === null ||
      (position !== undefined && !POSITIONS.includes(position as DesignChartLabelPosition))
    ) {
      return { ok: false, detail: "labelStyle is {position: outside | inside | center, format}." };
    }
    style.labelStyle = {
      ...(position ? { position: position as DesignChartLabelPosition } : {}),
      ...(format ? { format } : {})
    };
  }
  return { ok: true, style };
}
