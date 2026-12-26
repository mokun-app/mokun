import { resolvePartPath } from "../../tools/document/zip-read.js";
import { parseXml } from "../../utils/xml-lite.js";
import { rels } from "../../tools/office-edit/pptx-template-master.js";
import { parseDesignChartDeclaration } from "../../tools/chart/design-chart-declaration.js";
import { schemeHex } from "../design-system-office-color.js";
import { cssColor, type ColorScope } from "./colors.js";
import { drawChart } from "./chart-drawing.js";
import { cachedPoints, pointColors, seriesColor, seriesName } from "./chart-data.js";
import { axisStyle, chartScope, chartStyle } from "./chart-style.js";
import type { PartScope, RenderEnv } from "./env.js";
import { readPaint } from "./fill.js";
import { boxOf, placement, type Mapper } from "./frame.js";
import { escapeAttr, slotAttribute } from "./html.js";
import { frameSlot } from "./picture.js";
import { resolveXfrm } from "./placeholders.js";
import { EMU_PER_PT } from "./units.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  childElements,
  firstChild,
  localName,
  numAttr,
  textOf,
  type XmlElement
} from "./xml.js";

/**
 * A chart part as the declaration the deck export writes back as a native
 * chart (`data-mokun-chart` + one JSON block, `design-chart-declaration.ts`):
 * chart type, categories, values from the part's cached data, series names and
 * colors, plus the chart's own formatting (`chart-style.ts`). The drawing is the
 * chart plane's, over that declaration; a chart the declaration cannot carry
 * becomes an image slot.
 */

const KINDS: Readonly<Record<string, string>> = {
  barChart: "bar",
  lineChart: "line",
  areaChart: "area",
  pieChart: "pie",
  doughnutChart: "doughnut",
  scatterChart: "scatter"
};
const LEGEND: Readonly<Record<string, string>> = {
  r: "right",
  l: "left",
  t: "top",
  b: "bottom",
  tr: "right"
};

/**
 * Gridlines that name no color are drawn in Office's own light grey.
 * @provenance external
 */
const DEFAULT_GRID = "#d9d9d9";

function descendantText(node: XmlElement | undefined): string {
  if (!node) return "";
  return node.children
    .map((child) =>
      typeof child === "string"
        ? ""
        : localName(child.name) === "t"
          ? textOf(child)
          : descendantText(child)
    )
    .join("");
}

const titleOf = (node: XmlElement | undefined): string | undefined =>
  descendantText(node).trim() || undefined;

/** The value axis' bounds, title and gridline color. */
function axisOf(plot: XmlElement, scope: ColorScope, env: RenderEnv): Record<string, unknown> {
  const axis = childElements(plot, "valAx").at(-1);
  const min = numAttr(at(axis, "scaling/min"), "val");
  const max = numAttr(at(axis, "scaling/max"), "val");
  const title = titleOf(firstChild(axis ?? EMPTY, "title"));
  const grid = readPaint(at(axis, "majorGridlines/spPr/ln"), scope);
  const gridCss =
    grid?.kind === "solid"
      ? cssColor(grid.color, env.tokens)
      : at(axis, "majorGridlines")
        ? DEFAULT_GRID
        : undefined;
  return {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(title ? { title } : {}),
    ...(gridCss ? { grid: gridCss } : {})
  };
}

interface ChartRead {
  declaration: Record<string, unknown>;
  gaps: boolean;
}

function readDeclaration(
  found: { space: XmlElement | undefined; chart: XmlElement; plot: XmlElement },
  group: XmlElement,
  kindName: string,
  scope: ColorScope,
  env: RenderEnv,
  pxPerPt: number
): ChartRead {
  const { chart, plot } = found;
  const sers = childElements(group, "ser");
  const scatter = kindName === "scatterChart";
  const pie = kindName === "pieChart" || kindName === "doughnutChart";
  const grouping = attr(firstChild(group, "grouping") ?? EMPTY, "val");
  const horizontal =
    kindName === "barChart" && attr(firstChild(group, "barDir") ?? EMPTY, "val") === "bar";
  let gaps = false;
  const numbers = (holder: XmlElement | undefined): number[] =>
    cachedPoints(holder).map((text) => {
      const value = Number(text);
      if (text === "" || !Number.isFinite(value)) gaps = true;
      return Number.isFinite(value) ? value : 0;
    });
  const categories = scatter ? [] : cachedPoints(firstChild(sers[0] ?? EMPTY, "cat"));
  const series = sers.map((ser, index) => ({
    name: seriesName(ser, index),
    values: numbers(firstChild(ser, scatter ? "yVal" : "val")),
    ...(scatter ? { x: numbers(firstChild(ser, "xVal")) } : {}),
    ...(pie
      ? {}
      : { color: seriesColor(ser, index, kindName === "lineChart" || scatter, scope, env) })
  }));
  const axis = pie ? {} : { ...axisOf(plot, scope, env), ...axisStyle(found.space, scope, env) };
  const legendPos = attr(at(chart, "legend/legendPos") ?? EMPTY, "val");
  const labels = [group, ...sers].some(
    (node) => boolAttr(at(node, "dLbls/showVal"), "val") === true
  );
  const title = boolAttr(firstChild(chart, "autoTitleDeleted"), "val")
    ? undefined
    : titleOf(firstChild(chart, "title"));
  const declaration: Record<string, unknown> = {
    kind: kindName === "barChart" && !horizontal ? "column" : KINDS[kindName],
    ...(horizontal ? { horizontal: true } : {}),
    ...(grouping === "stacked"
      ? { stacked: true }
      : grouping === "percentStacked"
        ? { percent: true }
        : {}),
    categories,
    series,
    ...(Object.keys(axis).length > 0 ? { axis } : {}),
    legend: firstChild(chart, "legend") ? (LEGEND[legendPos ?? "r"] ?? "right") : false,
    ...(labels ? { labels: true } : {}),
    ...(title ? { title } : {}),
    ...(pie && sers[0] ? { colors: pointColors(sers[0], categories.length, scope, env) } : {}),
    ...chartStyle(found.space, group, scope, env, pxPerPt)
  };
  return { declaration, gaps };
}

/** The chart element of a chart part: the single chart group it plots, when there is exactly one. */
function plotted(
  xml: string | null
): { space: XmlElement; chart: XmlElement; plot: XmlElement; groups: XmlElement[] } | undefined {
  const space = xml ? at(parseXml(xml), "chartSpace") : undefined;
  const chart = space ? firstChild(space, "chart") : undefined;
  const plot = chart ? firstChild(chart, "plotArea") : undefined;
  if (!space || !chart || !plot) return undefined;
  return {
    space,
    chart,
    plot,
    groups: childElements(plot).filter((child) => localName(child.name).endsWith("Chart"))
  };
}

/** The markup of a chart frame: the declaration the export reads, or an image slot with a note. */
export function renderChart(
  frame: XmlElement,
  chartId: string,
  mapper: Mapper,
  env: RenderEnv,
  part: PartScope
): string {
  const xfrm = resolveXfrm(frame, env, part.chrome);
  if (!xfrm) return "";
  const box = boxOf(mapper, xfrm);
  const name = escapeAttr(attr(at(frame, "nvGraphicFramePr/cNvPr") ?? EMPTY, "name") ?? "Chart");
  const rel = rels(env.pkg, part.part).find((entry) => entry.id === chartId);
  const chartPart = rel && !rel.external ? resolvePartPath(part.part, rel.target) : undefined;
  const found = plotted(chartPart ? env.pkg.text(chartPart) : null);
  const group = found?.groups.length === 1 ? found.groups[0] : undefined;
  const kindName = group ? localName(group.name) : undefined;
  if (!found || !group || !kindName || !(kindName in KINDS)) {
    const names = found?.groups.map((entry) => localName(entry.name)).join("+");
    env.note(`chart-unsupported: ${names || "no readable chart"} becomes an image slot`);
    return frameSlot(name, box, env, part);
  }
  const scope = chartScope(found.space, part.colors);
  const read = readDeclaration(found, group, kindName, scope, env, mapper.kx * EMU_PER_PT);
  const json = JSON.stringify(read.declaration).replace(/</g, "\\u003c");
  const checked = parseDesignChartDeclaration(json);
  if (!checked.ok) {
    env.note(`chart-unsupported: ${kindName} (${checked.reason}) becomes an image slot`);
    return frameSlot(name, box, env, part);
  }
  if (read.gaps) env.note("chart-gaps-zeroed: missing cached values are written as 0");
  const ink = schemeHex("tx1", scope.scheme, scope.map);
  const color = ink ? `;color:${cssColor({ hex: ink, alpha: 1 }, env.tokens)}` : "";
  return `<div data-mokun-chart data-name="${name}"${part.chrome ? " data-layout-part" : ""} style="${placement(box).join(";")}${color}">${drawChart(checked.declaration, box)}<script type="application/json" data-mokun-chart-data${slotAttribute(env, part, "chart")}>${json}</script></div>`;
}
