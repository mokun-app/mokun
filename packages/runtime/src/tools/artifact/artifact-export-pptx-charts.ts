/**
 * A chart a deck page declared (`design/design-chart-declaration.ts`) as the
 * arguments of a native PowerPoint chart: `slide.addChart(type, data, options)`
 * with the declared data in its data sheet and the page's own look — fonts,
 * text and grid colours, series colours — in place of a library default. The
 * data rows and number format are the chart plane's (`chart/chart-pptx-data.ts`,
 * shared with presentations). Pure: the page script supplies the frame and the
 * look it read from the rendered chart element.
 */

import type {
  DesignChartDeclaration,
  DesignChartLegend,
  DesignChartShape
} from "../../design/design-chart-declaration.js";
import type { DesignChartLabelPosition } from "../../design/design-chart-style.js";
import { chartData, numberFormat, type PptxChartSeries } from "../chart/chart-pptx-data.js";

/** The chart element's box in the slide's pixel space. */
export interface ChartFramePx {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the page shows around the data, read from the text the chart shows (hex without `#`). */
export interface ChartLook {
  fontFace: string;
  fontSizePx: number;
  textColor: string;
  /** Series (or slice) colours for what the declaration leaves unnamed, cycled. */
  palette: string[];
}

/** A chart the page declared, as the export carries it from the page to the slide. */
export interface SlideChart extends ChartFramePx {
  /** The chart element's index among the slide's chart elements. */
  id: number;
  /** CSS colors already resolved to hex by the page. */
  declaration: DesignChartDeclaration;
  look: ChartLook;
  /** Paint position and enclosing card, as the layer script reports them (none: on top, outside any card). */
  key?: number;
  parent?: number;
}

export interface PptxChartCall {
  type: DesignChartShape;
  data: PptxChartSeries[];
  options: Record<string, unknown>;
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** `RRGGBB` for a hex colour as written in CSS (`#abc`, `#aabbcc`, `#aabbccdd`), else null. */
export function chartColorHex(css: string | null | undefined): string | null {
  const match = css ? HEX.exec(css.trim()) : null;
  if (!match) return null;
  const digits = match[1]!;
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits.slice(0, 6);
  return full.toUpperCase();
}

const LEGEND_POSITION = { top: "t", right: "r", bottom: "b", left: "l" } as const;

function legendOptions(
  legend: DesignChartLegend,
  multiple: boolean
): { showLegend: boolean; legendPos?: string } {
  if (legend === "none") return { showLegend: false };
  if (legend === "auto")
    return multiple ? { showLegend: true, legendPos: "b" } : { showLegend: false };
  return { showLegend: true, legendPos: LEGEND_POSITION[legend] };
}

function pickColors(
  declared: ReadonlyArray<string | null | undefined>,
  count: number,
  palette: readonly string[]
): string[] {
  const fallback = palette.length > 0 ? palette : ["7F7F7F"];
  return Array.from(
    { length: count },
    (_, i) => chartColorHex(declared[i]) ?? chartColorHex(fallback[i % fallback.length]) ?? "7F7F7F"
  );
}

/** Where PowerPoint puts a value label, per chart type (`c:dLblPos`); a type with no such choice names none. */
const LABEL_POSITION: Readonly<
  Record<string, Readonly<Record<DesignChartLabelPosition, string>> | undefined>
> = {
  bar: { outside: "outEnd", inside: "inEnd", center: "ctr" },
  line: { outside: "t", inside: "b", center: "ctr" },
  pie: { outside: "outEnd", inside: "inEnd", center: "ctr" }
};

function labelOptions(declaration: DesignChartDeclaration): Record<string, unknown> {
  const { labelStyle } = declaration.style;
  const position = labelStyle?.position
    ? LABEL_POSITION[declaration.shape]?.[labelStyle.position]
    : undefined;
  return {
    dataLabelFormatCode: labelStyle?.format ?? numberFormat(declaration.spec),
    ...(position ? { dataLabelPosition: position } : {})
  };
}

function shapeOptions(
  declaration: DesignChartDeclaration,
  multiple: boolean
): Record<string, unknown> {
  const { shape, grouping, spec, style } = declaration;
  switch (shape) {
    case "bar":
      return {
        barDir: spec.horizontal ? "bar" : "col",
        barGrouping: grouping,
        barGapWidthPct: style.gap ?? (multiple ? 60 : 90),
        ...(style.overlap !== undefined ? { barOverlapPct: style.overlap } : {})
      };
    case "area":
      return { barGrouping: grouping === "stacked" ? "stacked" : "standard" };
    case "line":
      return { lineSize: 2.5, lineDataSymbol: "circle", lineDataSymbolSize: 7 };
    case "scatter":
      return { lineSize: 0, lineDataSymbol: "circle", lineDataSymbolSize: 8 };
    case "doughnut":
      return { holeSize: spec.hole ? Math.round(spec.hole * 100) : 60 };
    case "pie":
      return {};
  }
}

function axisOptions(
  declaration: DesignChartDeclaration,
  look: ChartLook,
  font: Record<string, unknown>
): Record<string, unknown> {
  const { axis, grouping, spec } = declaration;
  const grid = chartColorHex(axis.grid);
  const line = chartColorHex(axis.line) ?? grid;
  return {
    valAxisLabelFormatCode: grouping === "percentStacked" ? "0%" : numberFormat(spec),
    valAxisLineShow: false,
    catAxisLineShow: line !== null,
    ...(line ? { catAxisLineColor: line } : {}),
    ...(grid ? { valGridLine: { color: grid, size: 0.75 } } : {}),
    ...(grid
      ? { catGridLine: { style: "none" } }
      : { valGridLine: { style: "none" }, catGridLine: { style: "none" } }),
    ...(axis.min !== undefined ? { valAxisMinVal: axis.min } : {}),
    ...(axis.max !== undefined ? { valAxisMaxVal: axis.max } : {}),
    ...(axis.major !== undefined ? { valAxisMajorUnit: axis.major } : {}),
    ...(axis.title
      ? {
          showValAxisTitle: true,
          valAxisTitle: axis.title,
          valAxisTitleFontFace: font.catAxisLabelFontFace,
          valAxisTitleFontSize: font.catAxisLabelFontSize,
          valAxisTitleColor: font.catAxisLabelColor
        }
      : {})
  };
}

/** The native chart for `declaration` placed on `frame`; `inchPerPx` converts stage px to slide inches. */
export function pptxChartCall(
  declaration: DesignChartDeclaration,
  frame: ChartFramePx,
  look: ChartLook,
  inchPerPx: number
): PptxChartCall {
  const { shape, spec } = declaration;
  const inches = (px: number): number => Math.round(px * inchPerPx * 1000) / 1000;
  const pt = Math.round(look.fontSizePx * inchPerPx * 72 * 10) / 10;
  const textColor = chartColorHex(look.textColor) ?? "000000";
  const font = {
    catAxisLabelFontFace: look.fontFace,
    catAxisLabelFontSize: pt,
    catAxisLabelColor: textColor
  };
  const circular = shape === "pie" || shape === "doughnut";
  const multiple = spec.series.length > 1;
  const colors = circular
    ? pickColors(declaration.pointColors, spec.categories.length, look.palette)
    : pickColors(declaration.seriesColors, spec.series.length, look.palette);
  const options: Record<string, unknown> = {
    x: inches(frame.x),
    y: inches(frame.y),
    w: inches(frame.w),
    h: inches(frame.h),
    chartColors: colors,
    chartArea: { roundedCorners: false },
    ...(chartColorHex(declaration.style.plot)
      ? { plotArea: { fill: { color: chartColorHex(declaration.style.plot) } } }
      : {}),
    ...font,
    valAxisLabelFontFace: look.fontFace,
    valAxisLabelFontSize: pt,
    valAxisLabelColor: textColor,
    legendFontFace: look.fontFace,
    legendFontSize: pt,
    legendColor: textColor,
    dataLabelFontFace: look.fontFace,
    dataLabelFontSize: pt,
    dataLabelColor: textColor,
    ...labelOptions(declaration),
    showValue: declaration.labels,
    showTitle: false,
    ...(spec.title ? { altText: spec.title } : {}),
    ...legendOptions(declaration.legend, multiple || circular),
    ...shapeOptions(declaration, multiple),
    ...(circular ? {} : axisOptions(declaration, look, font))
  };
  return { type: shape, data: chartData(spec), options };
}
