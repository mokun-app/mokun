/**
 * One chart spec for every renderer:
 * native pptxgenjs charts, PNG in docx / xlsx, inline SVG in dashboards.
 * The model sends a compact spec — inline data or a table `from` a document
 * ref — and the host renders it; the model never writes chart markup.
 *
 * Tolerant of local-model shapes: JSON strings, `kind` for `type`,
 * `data: [{label, value}]` shorthand, `labels` for `categories`, numeric
 * strings in plain notation. Ambiguous numbers (`13.800`) are rejected with
 * the exact fix instead of guessed.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { numericCore } from "../../utils/text-utils.js";
import type { AnalysisTable } from "../run-analysis/run-analysis-tables.js";

export const CHART_TYPES = ["bar", "line", "pie", "stacked", "scatter"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartSeries {
  name: string;
  values: number[];
  /** Scatter only: x value per point. */
  x?: number[];
}

export interface ChartSpec {
  type: ChartType;
  title?: string;
  /** Category labels (bar / line / stacked / pie). */
  categories: string[];
  series: ChartSeries[];
  /** Bars run left→right. */
  horizontal?: boolean;
  /** A line chart drawn as filled areas; `stacked`: the series add up. */
  area?: "plain" | "stacked";
  /** A pie drawn as a ring: the inner radius as a share of the outer one. */
  hole?: number;
  /** Value suffix for labels and axis ("€", "%", "h"). */
  unit?: string;
  /** Caption line under the chart, e.g. the source ref. */
  source?: string;
  /** Number formatting locale (default en-US). */
  locale?: string;
  /** Rendered size in px (default 720 × 405, 16:9). */
  width: number;
  height: number;
}

/** Raw chart spec argument before normalization (what the model may send). */
export type RawChartSpec = Record<string, unknown>;

const TYPE_ALIASES: Record<string, ChartType> = {
  bar: "bar",
  column: "bar",
  columns: "bar",
  barh: "bar",
  horizontal_bar: "bar",
  line: "line",
  area: "line",
  stacked_area: "line",
  pie: "pie",
  doughnut: "pie",
  donut: "pie",
  stacked: "stacked",
  stacked_bar: "stacked",
  stacked_column: "stacked",
  scatter: "scatter",
  xy: "scatter"
};

/**
 * Inner radius of a doughnut that names none, as a share of the outer one.
 * @provenance design
 */
export const DEFAULT_HOLE = 0.6;
/**
 * The ring stays between a thin slit and a thin band.
 * @provenance cap
 */
const MIN_HOLE = 0.1;
/** @provenance cap */
const MAX_HOLE = 0.9;

/** A hole size as a share (`0.6`) or in percent (`60`), kept inside what a ring can show. */
function holeShare(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_HOLE;
  const share = n > 1 ? n / 100 : n;
  return Math.min(MAX_HOLE, Math.max(MIN_HOLE, share));
}

export const MAX_CATEGORIES = 60; // @provenance contract rendered in the chart declaration's refusal text
export const MAX_SERIES = 12; // @provenance contract rendered in the chart declaration's refusal text

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

/** Plain-notation number (`13800`, `-4.5`, `1e3`); null for text or ambiguous grouping. */
export function parseChartNumber(value: unknown): number | null | "ambiguous" {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = numericCore(value)?.text;
  if (!text) return null;
  // Only bare 3-digit groups are ambiguous (13.800 / 13,800); when both
  // separators appear, the last one is the decimal mark (1.234,56 / 1,234.56).
  if (/^[+-]?\d{1,3}([.,])\d{3}(?:\1\d{3})+$/.test(text)) {
    text = text.replace(/[.,]/g, ""); // 1.234.567 / 1,234,567: thousands only
  } else if (/^[+-]?\d{1,3}[.,]\d{3}$/.test(text)) {
    return "ambiguous";
  } else if (text.includes(",") && text.includes(".")) {
    text =
      text.lastIndexOf(",") > text.lastIndexOf(".")
        ? text.replace(/\./g, "").replace(",", ".")
        : text.replace(/,/g, "");
  } else if (/^[+-]?\d+,\d+$/.test(text)) {
    text = text.replace(",", ".");
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export type ChartNormalizeResult = { ok: true; spec: ChartSpec } | { ok: false; error: string };

function numbersOf(raw: unknown, label: string): number[] | string {
  const list = parseMaybeJson(raw);
  if (!Array.isArray(list)) return `${label} must be an array of numbers.`;
  const out: number[] = [];
  for (const item of list) {
    const n = parseChartNumber(item);
    if (n === "ambiguous") {
      return `${label} holds "${String(item)}" — ambiguous grouping (13.800 = 13800 or 13.8?). Send plain numbers like 13800 or 13.8.`;
    }
    out.push(n ?? Number.NaN);
  }
  return out;
}

interface ChartData {
  categories: string[];
  series: ChartSeries[];
}

/** Categories and series as the spec sends them (`data` shorthand or `series`), or why they cannot be read. */
function readChartData(spec: RawChartSpec, type: ChartType): ChartData | string {
  const labels = parseMaybeJson(spec.categories ?? spec.labels);
  let categories = Array.isArray(labels) ? labels.map((c) => asScalarString(c)) : [];
  let series: ChartSeries[] = [];
  const data = parseMaybeJson(spec.data);
  if (Array.isArray(data) && data.every((d) => d && typeof d === "object" && !Array.isArray(d))) {
    // Shorthand: [{label, value}] → one series.
    const rows = data as Array<Record<string, unknown>>;
    categories = rows.map((row) => asScalarString(row.label ?? row.name ?? row.category));
    const values = numbersOf(
      rows.map((row) => row.value ?? row.y),
      "data[].value"
    );
    if (typeof values === "string") return values;
    series = [{ name: asScalarString(spec.title, "Value"), values }];
  } else {
    const rawSeries = parseMaybeJson(spec.series);
    if (!Array.isArray(rawSeries) || rawSeries.length === 0) {
      return "chart needs series:[{name, values:[…]}] (or data:[{label, value}]).";
    }
    for (const [i, entry] of rawSeries.slice(0, MAX_SERIES).entries()) {
      const record = (parseMaybeJson(entry) ?? {}) as Record<string, unknown>;
      const values = numbersOf(record.values ?? record.data ?? record.y, `series[${i}].values`);
      if (typeof values === "string") return values;
      let x: number[] | undefined;
      if (type === "scatter") {
        const xs = numbersOf(record.x, `series[${i}].x`);
        if (typeof xs === "string") return xs;
        x = xs;
      }
      series.push({
        name: asScalarString(record.name, `Series ${i + 1}`),
        values,
        ...(x ? { x } : {})
      });
    }
  }
  return { categories, series };
}

/** One value per category (scatter keeps its points), and one series for a pie. */
function fitToType(type: ChartType, data: ChartData): ChartData {
  let { categories, series } = data;
  if (type !== "scatter") {
    if (categories.length === 0) categories = series[0]!.values.map((_, i) => String(i + 1));
    categories = categories.slice(0, MAX_CATEGORIES);
    series = series.map((s) => ({
      ...s,
      values: categories.map((_, i) => s.values[i] ?? Number.NaN)
    }));
  }
  if (type === "pie") series = series.slice(0, 1);
  return { categories, series };
}

/** The normalized spec: size clamped, the optional presentation fields only when sent. */
function chartSpecOf(
  spec: RawChartSpec,
  {
    type,
    typeKey,
    categories,
    series
  }: { type: ChartType; typeKey: string; categories: string[]; series: ChartSeries[] }
): ChartSpec {
  const size = (value: unknown, fallback: number, min: number, max: number) => {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const text = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined;
  const title = text(spec.title);
  const unit = text(spec.unit);
  const source = text(spec.source);
  const locale = text(spec.locale);
  const area =
    typeKey === "area" || typeKey === "stacked_area"
      ? typeKey === "stacked_area" || spec.stacked === true
        ? "stacked"
        : "plain"
      : undefined;
  const ring = typeKey === "doughnut" || typeKey === "donut";
  return {
    type,
    categories,
    series,
    width: size(spec.width, 720, 240, 1600),
    height: size(spec.height, 405, 160, 1200),
    ...(title ? { title } : {}),
    ...(unit ? { unit } : {}),
    ...(source ? { source } : {}),
    ...(locale ? { locale } : {}),
    ...(spec.horizontal === true || typeKey === "barh" || typeKey === "horizontal_bar"
      ? { horizontal: true }
      : {}),
    ...(area ? { area } : {}),
    ...(ring ? { hole: holeShare(spec.hole) } : {})
  };
}

/** Normalize a raw spec (inline data). `from` refs are resolved by the caller first. */
export function normalizeChartSpec(input: unknown): ChartNormalizeResult {
  const raw = parseMaybeJson(input);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "chart must be an object: {type, categories, series:[{name, values}]}."
    };
  }
  const spec = raw as RawChartSpec;
  if (typeof spec.fromError === "string") return { ok: false, error: spec.fromError };
  const typeKey = asScalarString(spec.type ?? spec.kind, "bar")
    .trim()
    .toLowerCase();
  const type = TYPE_ALIASES[typeKey];
  if (!type)
    return {
      ok: false,
      error: `chart type "${typeKey}" is not supported — use ${CHART_TYPES.join(" | ")}.`
    };

  const read = readChartData(spec, type);
  if (typeof read === "string") return { ok: false, error: read };
  const { categories, series } = fitToType(type, read);
  if (series.every((s) => s.values.every((v) => !Number.isFinite(v)))) {
    return { ok: false, error: "chart has no numeric values." };
  }
  return { ok: true, spec: chartSpecOf(spec, { type, typeKey, categories, series }) };
}

/**
 * Chart data from a loaded table: the first text column gives categories,
 * every numeric column becomes a series (or the named `columns`).
 */
export function chartDataFromTable(
  table: AnalysisTable,
  columns?: string[]
): { categories: string[]; series: ChartSeries[] } | { error: string } {
  const numericIdx = table.columns
    .map((name, i) => ({ name, i }))
    .filter(({ i }) => table.rows.some((row) => typeof row[i] === "number"));
  const wanted = columns?.length
    ? numericIdx.filter(({ name }) =>
        columns.some((c) => c.trim().toLowerCase() === name.trim().toLowerCase())
      )
    : numericIdx;
  if (wanted.length === 0) {
    return { error: `no numeric columns in ${table.name} (columns: ${table.columns.join(", ")}).` };
  }
  const labelIdx = table.columns.findIndex((_, i) => !numericIdx.some((n) => n.i === i));
  const rows = table.rows.filter((row) => wanted.some(({ i }) => typeof row[i] === "number"));
  return {
    categories: rows.map((row, r) => (labelIdx >= 0 ? String(row[labelIdx] ?? "") : String(r + 1))),
    series: wanted.map(({ name, i }) => ({
      name,
      values: rows.map((row) => (typeof row[i] === "number" ? row[i] : Number.NaN))
    }))
  };
}
