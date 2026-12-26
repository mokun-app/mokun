import { MAX_HOLE_PERCENT, MIN_HOLE_PERCENT } from "../../tools/chart/design-chart-style.js";
import { withColorMap } from "../design-system-office-color.js";
import { cssColor, type ColorScope } from "./colors.js";
import type { RenderEnv } from "./env.js";
import { readPaint } from "./fill.js";
import { HUNDREDTHS } from "./units.js";
import { EMPTY, at, attr, childElements, firstChild, numAttr, type XmlElement } from "./xml.js";

/**
 * The look a chart part states for itself, as the fields of a chart
 * declaration (`tools/chart/design-chart-style.ts`): bar gap and overlap, doughnut
 * hole, the chart's text, plot area fill, value label placement and format, and
 * the value axis' units. Colors resolve through the part's own color map.
 */

/**
 * Minor gridlines that name no color are drawn in Office's own lighter grey.
 * @provenance external
 */
const DEFAULT_MINOR_GRID = "#f2f2f2";

/** The scope a chart part's colors resolve in: the slide's, with the part's own `c:clrMapOvr` over its map. */
export function chartScope(chartSpace: XmlElement | undefined, base: ColorScope): ColorScope {
  const override = at(chartSpace, "clrMapOvr/overrideClrMapping");
  if (!override) return base;
  const declared = Object.fromEntries(
    ["bg1", "tx1", "bg2", "tx2"].flatMap((key) => {
      const slot = attr(override, key);
      return slot ? [[key, slot]] : [];
    })
  );
  return { ...base, map: withColorMap(base.map, declared) };
}

/**
 * The largest chart text a declaration admits, in px.
 * @provenance cap
 */
const MAX_TEXT_PX = 200;

const CSS_FAMILY = /^[\w .-]+$/;

/** `c:txPr` → the chart's text: `latin` family (theme references stay the page's own), `sz` in pixels, fill. */
function textOf(
  txPr: XmlElement | undefined,
  scope: ColorScope,
  env: RenderEnv,
  pxPerPt: number
): { font?: string; size?: number; color?: string } {
  const run = at(txPr, "p/pPr/defRPr");
  if (!run) return {};
  const face = attr(firstChild(run, "latin") ?? EMPTY, "typeface");
  const sz = numAttr(run, "sz");
  const paint = readPaint(run, scope);
  return {
    ...(face && !face.startsWith("+") && CSS_FAMILY.test(face) ? { font: `'${face}'` } : {}),
    ...(sz !== undefined
      ? { size: Math.min(MAX_TEXT_PX, Math.round((sz / HUNDREDTHS) * pxPerPt * 10) / 10) }
      : {}),
    ...(paint?.kind === "solid" ? { color: cssColor(paint.color, env.tokens) } : {})
  };
}

const POSITIONS: Readonly<Record<string, string>> = {
  outEnd: "outside",
  inEnd: "inside",
  inBase: "inside",
  ctr: "center"
};

const solidLine = (
  holder: XmlElement | undefined,
  scope: ColorScope,
  env: RenderEnv
): string | undefined => {
  const paint = readPaint(at(holder, "spPr/ln"), scope);
  return paint?.kind === "solid" ? cssColor(paint.color, env.tokens) : undefined;
};

/** The units and lines of the value axis beyond its bounds and major gridlines. */
export function axisStyle(
  chartSpace: XmlElement | undefined,
  scope: ColorScope,
  env: RenderEnv
): Record<string, unknown> {
  const plot = at(chartSpace, "chart/plotArea");
  const value = childElements(plot ?? EMPTY, "valAx").at(-1);
  const major = numAttr(firstChild(value ?? EMPTY, "majorUnit"), "val");
  const minor = numAttr(firstChild(value ?? EMPTY, "minorUnit"), "val");
  const minorGrid = firstChild(value ?? EMPTY, "minorGridlines");
  const line = solidLine(firstChild(plot ?? EMPTY, "catAx"), scope, env);
  const grid = solidLine(minorGrid, scope, env) ?? (minorGrid ? DEFAULT_MINOR_GRID : undefined);
  return {
    scale: "office",
    ...(major !== undefined && major > 0 ? { major } : {}),
    ...(minor !== undefined && minor > 0 ? { minor } : {}),
    ...(grid ? { minorGrid: grid } : {}),
    ...(line ? { line } : {})
  };
}

/** Gap, overlap, hole, text, plot fill and label placement of a chart part, as declaration fields. */
export function chartStyle(
  chartSpace: XmlElement | undefined,
  group: XmlElement,
  scope: ColorScope,
  env: RenderEnv,
  pxPerPt: number
): Record<string, unknown> {
  const chart = firstChild(chartSpace ?? EMPTY, "chart");
  const plot = firstChild(chart ?? EMPTY, "plotArea");
  const gap = numAttr(firstChild(group, "gapWidth"), "val");
  const overlap = numAttr(firstChild(group, "overlap"), "val");
  const hole = numAttr(firstChild(group, "holeSize"), "val");
  const sources = [
    childElements(plot ?? EMPTY, "valAx").at(-1),
    firstChild(plot ?? EMPTY, "catAx"),
    chartSpace,
    firstChild(chart ?? EMPTY, "legend")
  ];
  const text = sources
    .map((source) => textOf(firstChild(source ?? EMPTY, "txPr"), scope, env, pxPerPt))
    .reduceRight((merged, own) => ({ ...merged, ...own }), {});
  const fill = readPaint(firstChild(plot ?? EMPTY, "spPr"), scope);
  const labels = [group, ...childElements(group, "ser")]
    .map((node) => firstChild(node, "dLbls"))
    .find((node) => node && attr(firstChild(node, "showVal") ?? EMPTY, "val") === "1");
  const position = POSITIONS[attr(firstChild(labels ?? EMPTY, "dLblPos") ?? EMPTY, "val") ?? ""];
  const numFmt = firstChild(labels ?? EMPTY, "numFmt");
  const format =
    attr(numFmt ?? EMPTY, "sourceLinked") === "1" ? undefined : attr(numFmt ?? EMPTY, "formatCode");
  return {
    ...(gap !== undefined ? { gap } : {}),
    ...(overlap !== undefined ? { overlap } : {}),
    ...(hole !== undefined
      ? { hole: Math.min(MAX_HOLE_PERCENT, Math.max(MIN_HOLE_PERCENT, hole)) }
      : {}),
    ...(Object.keys(text).length > 0 ? { text } : {}),
    ...(fill?.kind === "solid" ? { plot: cssColor(fill.color, env.tokens) } : {}),
    ...(position || format
      ? { labelStyle: { ...(position ? { position } : {}), ...(format ? { format } : {}) } }
      : {})
  };
}
