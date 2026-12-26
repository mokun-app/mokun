import {
  DEFAULT_CHART_PALETTE,
  chartWithoutCaption,
  renderChartSvg,
  type ChartDrawOptions
} from "../../tools/chart/chart-svg.js";
import type { DesignChartDeclaration } from "../../tools/chart/design-chart-declaration.js";

/**
 * The drawing of a declared chart: the chart plane's one SVG drawing
 * (`tools/chart/chart-svg.ts`) over the declaration's own validated spec, sized
 * to the frame and painted with the declared colors and look (bar spacing, text,
 * plot fill, label placement, axis units); its text follows the element's
 * `color` unless the declaration names its own.
 */

/** Series colors (slice colors for a pie), the declared ones first and the plane's palette after. */
function paletteOf(declaration: DesignChartDeclaration): string[] {
  const pie = declaration.shape === "pie" || declaration.shape === "doughnut";
  const count = pie ? declaration.spec.categories.length : declaration.spec.series.length;
  return Array.from({ length: count }, (_, i) => {
    const declared = pie ? declaration.pointColors[i] : declaration.seriesColors[i];
    return declared ?? DEFAULT_CHART_PALETTE[i % DEFAULT_CHART_PALETTE.length]!;
  });
}

/** What the declaration states beyond its data, as the drawing's options. */
function optionsOf(declaration: DesignChartDeclaration): ChartDrawOptions {
  const { axis, legend, labels, style } = declaration;
  const { min, max, major, minor, scale } = axis;
  const defined = <T extends object>(value: T): Partial<T> =>
    Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
  return {
    axis: defined({ min, max, major, minor, scale }),
    grid: axis.grid ?? false,
    legend: legend === "none" ? "none" : legend === "auto" ? "auto" : "show",
    labels,
    ...(legend === "auto" || legend === "none" ? {} : { legendPos: legend }),
    ...(axis.minorGrid ? { minorGrid: axis.minorGrid } : {}),
    ...(axis.line ? { axisLine: axis.line } : {}),
    ...defined({
      labelStyle: style.labelStyle,
      text: style.text,
      plotFill: style.plot,
      gap: style.gap,
      overlap: style.overlap
    })
  };
}

/** The chart as inline SVG filling an element of `box` pixels. */
export function drawChart(
  declaration: DesignChartDeclaration,
  box: { w: number; h: number }
): string {
  const spec = {
    ...chartWithoutCaption(declaration.spec),
    width: Math.max(1, Math.round(box.w)),
    height: Math.max(1, Math.round(box.h))
  };
  return renderChartSvg(spec, paletteOf(declaration), "host", optionsOf(declaration)).replace(
    "<svg ",
    '<svg style="position:absolute;left:0;top:0;width:100%;height:100%" '
  );
}
