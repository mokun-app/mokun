/**
 * A chart a design page declares for itself, so a deck's editable PowerPoint
 * export can write it as a native chart with its data sheet instead of a
 * picture. The chart's element carries `data-mokun-chart`; its data is one
 * JSON block, `<script type="application/json" data-mokun-chart-data>`, inside
 * that element (or elsewhere in the page, named by `data-mokun-chart="<id>"`
 * and the script's `id`):
 *
 *   {"kind":"bar","categories":["Q1","Q2"],"series":[{"name":"Umsatz","values":[4,6],"color":"#e8590c"}],
 *    "stacked":false,"unit":"M€","axis":{"min":0,"title":"Mio. €","grid":"#cbd5e1"},"legend":"bottom","labels":true}
 *
 * Beyond that a block may carry the look of an Office chart (`design-chart-style.ts`:
 * `gap`, `overlap`, `text`, `plot`, `labelStyle`; `hole` for a doughnut; on the axis
 * `major`, `minor`, `line`, `minorGrid` and `scale: "office"`, the bounds PowerPoint's
 * automatic axis picks).
 *
 * The block is page data and so untrusted. The data vocabulary is the chart
 * plane's (`tools/chart/chart-spec.ts`: categories, series, horizontal, unit,
 * numeric tolerance and the ambiguous-grouping refusal); this module adds the
 * page-side fields (area / doughnut shape, stacking, axis, legend, colors) and
 * refuses what it cannot carry whole — never truncating or reshaping — so the
 * export falls back to a picture. Pure functions.
 */

import { MAX_CATEGORIES, MAX_SERIES, normalizeChartSpec, type ChartSpec } from "./chart-spec.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { isRecord } from "../../utils/unknown-record.js";
import { isSafeCssPiece } from "./design-css-value.js";
import {
  MAX_HOLE_PERCENT,
  MIN_HOLE_PERCENT,
  parseChartStyle,
  type DesignChartStyle
} from "./design-chart-style.js";

export const DESIGN_CHART_KINDS = [
  "bar",
  "column",
  "line",
  "area",
  "pie",
  "doughnut",
  "scatter"
] as const;
export type DesignChartKind = (typeof DESIGN_CHART_KINDS)[number];

/** What PowerPoint draws: `bar` / `column` are both vertical bars unless `horizontal`. */
export type DesignChartShape = "bar" | "line" | "area" | "pie" | "doughnut" | "scatter";
export type DesignChartGrouping = "clustered" | "stacked" | "percentStacked";
export type DesignChartLegend = "auto" | "none" | "top" | "right" | "bottom" | "left";

export interface DesignChartDeclaration {
  shape: DesignChartShape;
  grouping: DesignChartGrouping;
  /** Normalized by the chart plane: every series has one finite value per category (scatter: per x). */
  spec: ChartSpec;
  /** Declared CSS colour per series (null: none). */
  seriesColors: Array<string | null>;
  /** Declared CSS colour per category of a pie / doughnut. */
  pointColors: string[];
  axis: {
    min?: number;
    max?: number;
    /** Distance between major / minor ticks. */
    major?: number;
    minor?: number;
    title?: string;
    grid?: string;
    minorGrid?: string;
    /** Color of the category axis line. */
    line?: string;
    /** `office`: bounds and units left open are picked the way PowerPoint's automatic axis does. */
    scale?: "office";
  };
  legend: DesignChartLegend;
  labels: boolean;
  style: DesignChartStyle;
}

export type DesignChartRefusalReason =
  "not_json" | "too_large" | "shape" | "kind" | "data" | "stacking" | "options" | "color" | "text";

export type DesignChartResult =
  | { ok: true; declaration: DesignChartDeclaration }
  | { ok: false; reason: DesignChartRefusalReason; detail: string };

/** @provenance cap — a hand-written declaration is a few KB; this bounds a pasted dataset. */
const MAX_BLOCK_CHARS = 64 * 1024;
/** @provenance cap — points of one scatter series. */
const MAX_SCATTER_POINTS = 500;
/** @provenance cap — a category, series, axis or chart name in Latin-character equivalents. */
const TEXT_BUDGET = 120;
/** @provenance cap — a CSS colour value as written (hex, rgb(), hsl(), a name or var()). */
const MAX_COLOR_CHARS = 64;
/** @provenance cap — a value suffix such as "%", "Mio €" or "h". */
const UNIT_BUDGET = 16;

const LEGEND_POSITIONS = ["top", "right", "bottom", "left"] as const;

const refusal = (
  reason: DesignChartRefusalReason,
  detail: string
): Extract<DesignChartResult, { ok: false }> => ({
  ok: false,
  reason,
  detail
});

function textWithin(value: unknown, budget: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return latinEquivalentLength(text) <= budget ? text : null;
}

function colorText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "invalid";
  const text = value.trim();
  return text.length <= MAX_COLOR_CHARS && isSafeCssPiece(text) ? text : "invalid";
}

function colorList(value: unknown, max: number): string[] | "invalid" {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return "invalid";
  const found: string[] = [];
  for (const entry of value) {
    const color = colorText(entry);
    if (color === "invalid" || color === null) return "invalid";
    found.push(color);
  }
  return found;
}

function legendOf(value: unknown): DesignChartLegend | null {
  if (value === undefined) return "auto";
  if (value === true) return "bottom";
  if (value === false) return "none";
  return typeof value === "string" && (LEGEND_POSITIONS as readonly string[]).includes(value)
    ? (value as DesignChartLegend)
    : null;
}

const positiveUnit = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

function axisOf(value: unknown): DesignChartDeclaration["axis"] | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const { min, max, major, minor, scale } = value;
  for (const bound of [min, max]) {
    if (bound !== undefined && !(typeof bound === "number" && Number.isFinite(bound))) return null;
  }
  if (typeof min === "number" && typeof max === "number" && min >= max) return null;
  for (const unit of [major, minor]) if (unit !== undefined && !positiveUnit(unit)) return null;
  if (scale !== undefined && scale !== "office") return null;
  const title = value.title === undefined ? undefined : textWithin(value.title, TEXT_BUDGET);
  if (title === null || title === "") return null;
  const colors = [colorText(value.grid), colorText(value.minorGrid), colorText(value.line)];
  if (colors.includes("invalid")) return null;
  const [grid, minorGrid, line] = colors;
  return {
    ...(typeof min === "number" ? { min } : {}),
    ...(typeof max === "number" ? { max } : {}),
    ...(positiveUnit(major) ? { major } : {}),
    ...(positiveUnit(minor) ? { minor } : {}),
    ...(title ? { title } : {}),
    ...(grid ? { grid } : {}),
    ...(minorGrid ? { minorGrid } : {}),
    ...(line ? { line } : {}),
    ...(scale === "office" ? { scale } : {})
  };
}

/** The chart plane's kind a shape and grouping are drawn as. */
function planeKind(shape: DesignChartShape, grouping: DesignChartGrouping): string {
  if (shape === "bar") return grouping === "clustered" ? "bar" : "stacked";
  if (shape === "area") return grouping === "stacked" ? "stacked_area" : "area";
  return shape;
}

/** The hole of a doughnut in percent; undefined when none is named, null when it is no hole or not a doughnut's. */
function holeOf(value: unknown, shape: DesignChartShape): number | undefined | null {
  if (value === undefined) return undefined;
  const fits = typeof value === "number" && value >= MIN_HOLE_PERCENT && value <= MAX_HOLE_PERCENT;
  return shape === "doughnut" && fits ? value : null;
}

function shapeOf(kind: DesignChartKind): DesignChartShape {
  return kind === "column" ? "bar" : kind;
}

/** The raw series in the chart plane's input shape (colors are page-side only), or why they cannot be. */
function rawSeries(raw: unknown, shape: DesignChartShape, categories: number): string | unknown[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SERIES) {
    return `series must be 1–${MAX_SERIES} entries.`;
  }
  const found: unknown[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry) || !Array.isArray(entry.values)) {
      return `series[${index}] needs name and values.`;
    }
    const name =
      entry.name === undefined ? `Series ${index + 1}` : textWithin(entry.name, TEXT_BUDGET);
    if (!name) return `series[${index}].name must be short text.`;
    if (shape === "scatter") {
      const x = entry.x;
      if (!Array.isArray(x) || x.length !== entry.values.length) {
        return `series[${index}].x must match values one to one.`;
      }
      if (x.length === 0 || x.length > MAX_SCATTER_POINTS) {
        return `series[${index}] needs 1–${MAX_SCATTER_POINTS} points.`;
      }
      found.push({ name, values: entry.values, x });
    } else {
      if (entry.values.length !== categories) {
        return `series[${index}].values must have one value per category (${categories}).`;
      }
      found.push({ name, values: entry.values });
    }
  }
  return found;
}

function categoryLabels(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CATEGORIES) return null;
  const found: string[] = [];
  for (const entry of raw) {
    const label =
      typeof entry === "number" && Number.isFinite(entry)
        ? String(entry)
        : textWithin(entry, TEXT_BUDGET);
    if (label === null) return null;
    found.push(label);
  }
  return found;
}

function groupingOf(
  raw: Record<string, unknown>,
  shape: DesignChartShape
): DesignChartGrouping | null {
  const { stacked, percent } = raw;
  for (const flag of [stacked, percent]) {
    if (flag !== undefined && typeof flag !== "boolean") return null;
  }
  if (!stacked && !percent) return "clustered";
  // pptxgenjs writes a grouping only for stacked bars, stacked areas and percent bars.
  if (shape === "bar") return percent ? "percentStacked" : "stacked";
  return shape === "area" && !percent ? "stacked" : null;
}

function finiteAll(spec: ChartSpec): boolean {
  return spec.series.every(
    (series) =>
      series.values.every((value) => Number.isFinite(value)) &&
      (series.x ?? []).every((value) => Number.isFinite(value))
  );
}

/** The shape and grouping the block asks for, or why PowerPoint cannot draw it. */
function drawnShapeOf(
  raw: Record<string, unknown>
):
  | { ok: true; shape: DesignChartShape; grouping: DesignChartGrouping }
  | Extract<DesignChartResult, { ok: false }> {
  const kind = raw.kind ?? raw.type;
  if (!(DESIGN_CHART_KINDS as readonly unknown[]).includes(kind)) {
    return refusal("kind", `kind must be one of ${DESIGN_CHART_KINDS.join(" | ")}.`);
  }
  const shape = shapeOf(kind as DesignChartKind);
  const grouping = groupingOf(raw, shape);
  if (!grouping) {
    return refusal("stacking", "stacked / percent apply to bar (both) and area (stacked) only.");
  }
  if (
    raw.horizontal !== undefined &&
    (typeof raw.horizontal !== "boolean" || (raw.horizontal && shape !== "bar"))
  ) {
    return refusal("options", "horizontal is a boolean and applies to bars only.");
  }
  return { ok: true, shape, grouping };
}

/** Why the normalized values cannot be drawn whole; undefined when they can. */
function dataRefusal(spec: ChartSpec, shape: DesignChartShape): string | undefined {
  if (!finiteAll(spec)) return "every value must be a finite number.";
  if (shape === "scatter") {
    const first = spec.series[0]?.x ?? [];
    const shared = spec.series.every(
      (entry) => entry.x?.length === first.length && entry.x.every((x, i) => x === first[i])
    );
    if (!shared) return "scatter series must share the same x values.";
  }
  if ((shape === "pie" || shape === "doughnut") && spec.series[0]!.values.some((v) => v < 0)) {
    return "pie values must not be negative.";
  }
  return undefined;
}

/** The declared series and point colors, each refused when it is no short CSS colour. */
function declaredColors(
  raw: Record<string, unknown>
):
  | { seriesColors: Array<string | null>; pointColors: string[] }
  | Extract<DesignChartResult, { ok: false }> {
  const seriesColors: Array<string | null> = [];
  for (const entry of raw.series as Array<Record<string, unknown>>) {
    const color = colorText(entry.color);
    if (color === "invalid") return refusal("color", "series color must be a short CSS color.");
    seriesColors.push(color);
  }
  const pointColors = colorList(raw.colors, MAX_CATEGORIES);
  if (pointColors === "invalid") return refusal("color", "colors must be short CSS colors.");
  return { seriesColors, pointColors };
}

/** The chart a page declared in the text of its data block, or why the export keeps a picture. */
export function parseDesignChartDeclaration(text: string): DesignChartResult {
  if (text.length > MAX_BLOCK_CHARS) return refusal("too_large", "chart block is too large.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refusal("not_json", "chart block is not JSON.");
  }
  if (!isRecord(raw)) return refusal("shape", "chart block must be an object.");

  const drawn = drawnShapeOf(raw);
  if (!drawn.ok) return drawn;
  const { shape, grouping } = drawn;

  const labels = shape === "scatter" ? [] : categoryLabels(raw.categories);
  if (labels === null) {
    return refusal("data", `categories must be 1–${MAX_CATEGORIES} short labels.`);
  }
  const series = rawSeries(raw.series, shape, labels.length);
  if (typeof series === "string") return refusal("data", series);
  if ((shape === "pie" || shape === "doughnut") && series.length !== 1) {
    return refusal("data", "pie and doughnut take exactly one series.");
  }

  const unit = raw.unit === undefined ? undefined : textWithin(raw.unit, UNIT_BUDGET);
  const title = raw.title === undefined ? undefined : textWithin(raw.title, TEXT_BUDGET);
  if (unit === null || title === null) return refusal("text", "unit or title is not short text.");

  const hole = holeOf(raw.hole, shape);
  if (hole === null) {
    return refusal("options", "hole is a percent from 10 to 90 and applies to doughnuts only.");
  }
  const normalized = normalizeChartSpec({
    type: planeKind(shape, grouping),
    categories: labels,
    series,
    ...(hole !== undefined ? { hole } : {}),
    ...(raw.horizontal === true ? { horizontal: true } : {}),
    ...(unit ? { unit } : {}),
    ...(title ? { title } : {})
  });
  if (!normalized.ok) return refusal("data", normalized.error);
  const { spec } = normalized;
  const unfit = dataRefusal(spec, shape);
  if (unfit) return refusal("data", unfit);

  const axis = shape === "pie" || shape === "doughnut" ? {} : axisOf(raw.axis);
  const legend = legendOf(raw.legend);
  if (!axis || !legend || (raw.labels !== undefined && typeof raw.labels !== "boolean")) {
    return refusal("options", "axis, legend or labels is not valid.");
  }
  const style = parseChartStyle(raw, shape === "bar");
  if (!style.ok) return refusal("options", style.detail);

  const colors = declaredColors(raw);
  if ("ok" in colors) return colors;
  const { seriesColors, pointColors } = colors;

  return {
    ok: true,
    declaration: {
      shape,
      grouping,
      spec,
      seriesColors,
      pointColors,
      axis,
      legend,
      labels: raw.labels === true,
      style: style.style
    }
  };
}
