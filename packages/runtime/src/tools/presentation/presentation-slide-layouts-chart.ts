/**
 * Chart slide — a NATIVE PowerPoint chart (editable data) from the shared
 * ChartSpec, styled by the deck theme:
 * theme series palette, hairline value grid, no axis lines, muted labels.
 */

import { chartData, numberFormat } from "../chart/chart-pptx-data.js";
import type { SlideSpec } from "./presentation-generator-types.js";
import {
  H,
  MARGIN,
  CONTENT_W,
  addFootnote,
  addHeading,
  addRunningHeader,
  addSurface,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";

/** The options only one chart type takes, and the legend and axes of the rest. */
function chartTypeOptions(
  type: string,
  chart: NonNullable<SlideSpec["chart"]>,
  ctx: SlideRenderContext,
  pad: number
): Record<string, unknown> {
  const { theme } = ctx;
  return {
    ...(type === "bar"
      ? {
          barDir: chart.horizontal ? "bar" : "col",
          barGrouping: chart.type === "stacked" ? "stacked" : "clustered",
          barGapWidthPct: chart.series.length > 1 ? 60 : 90,
          ...(chart.type === "stacked" ? { overlap: 100 } : {})
        }
      : {}),
    ...(type === "area" ? { barGrouping: chart.area === "stacked" ? "stacked" : "standard" } : {}),
    ...(type === "line"
      ? {
          lineSize: 2.5,
          lineDataSymbol: "circle",
          lineDataSymbolSize: 7,
          lineDataSymbolLineColor: theme.background
        }
      : {}),
    ...(type === "scatter" ? { lineSize: 0, lineDataSymbol: "circle", lineDataSymbolSize: 8 } : {}),
    ...(type === "doughnut"
      ? {
          holeSize: 62,
          showPercent: true,
          showLegend: true,
          legendPos: "r",
          dataLabelColor: theme.onAccent,
          dataLabelFontSize: 11,
          dataBorder: { pt: 1.5, color: pad ? theme.surface : theme.background }
        }
      : {
          showLegend: chart.series.length > 1,
          legendPos: "t",
          valAxisLabelFormatCode: numberFormat(chart),
          valAxisLineShow: false,
          catAxisLineShow: true,
          catAxisLineColor: theme.hairline,
          valGridLine: { color: theme.hairline, size: 0.75 },
          catGridLine: { style: "none" }
        })
  };
}

export function renderChartSlide(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  const { theme } = ctx;
  addRunningHeader(slide, ctx);
  const chart = s.chart;
  const top = addHeading(slide, ctx, s.title ?? chart?.title, s.subtitle);
  if (!chart) return;

  const bottomReserve = s.footnote || chart.source ? 0.75 : 0.6;
  const boxH = H - top - bottomReserve;
  const pad = addSurface(slide, ctx, MARGIN, top - 0.1, CONTENT_W, boxH + 0.1);
  const inset = pad ? pad - 0.08 : 0;
  const palette = [ctx.accent, ...theme.chartColors.filter((c) => c !== ctx.accent)];
  const type = chart.area
    ? "area"
    : chart.type === "stacked"
      ? "bar"
      : chart.type === "pie"
        ? "doughnut"
        : chart.type;
  const showTitle = Boolean(s.title && chart.title && s.title !== chart.title);
  const labelOptions = {
    catAxisLabelFontFace: theme.bodyFont,
    valAxisLabelFontFace: theme.bodyFont,
    legendFontFace: theme.bodyFont,
    catAxisLabelColor: theme.mutedColor,
    valAxisLabelColor: theme.mutedColor,
    legendColor: theme.mutedColor,
    catAxisLabelFontSize: 11,
    valAxisLabelFontSize: 10,
    legendFontSize: 11,
    titleColor: theme.textColor,
    titleFontFace: theme.bodyFont
  };
  slide.addChart(type, chartData(chart), {
    x: MARGIN + inset,
    y: top + (pad ? 0.12 : 0),
    w: CONTENT_W - inset * 2,
    h: boxH - (pad ? 0.24 : 0),
    chartColors: palette,
    ...labelOptions,
    ...chartTypeOptions(type, chart, ctx, pad),
    showTitle,
    ...(showTitle ? { title: chart.title, titleFontSize: 13 } : {})
  });
  if (!s.footnote && chart.source) addFootnote(slide, ctx, `Source: ${chart.source}`);
}
