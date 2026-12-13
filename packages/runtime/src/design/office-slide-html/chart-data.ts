import { schemeHex } from "../design-system-office-color.js";
import { cssColor, type ColorScope } from "./colors.js";
import type { RenderEnv } from "./env.js";
import { readPaint } from "./fill.js";
import { EMPTY, at, childElements, firstChild, numAttr, textOf, type XmlElement } from "./xml.js";

/**
 * What a chart part caches: category and value points, series names and the
 * colors a series or a point is drawn in.
 */

const CACHES: ReadonlyArray<readonly [string, string]> = [
  ["numRef", "numCache"],
  ["strRef", "strCache"],
  ["multiLvlStrRef", "multiLvlStrCache"],
  ["numLit", ""],
  ["strLit", ""]
];

/** The cache element of a `c:cat` / `c:val` / `c:tx` holder, whichever reference form it uses. */
function cacheOf(holder: XmlElement): XmlElement | undefined {
  for (const [ref, cache] of CACHES) {
    const found = firstChild(holder, ref);
    if (found) return cache ? firstChild(found, cache) : found;
  }
  return undefined;
}

/** The cached points of a holder as text, in index order; a multi-level cache gives its innermost level. */
export function cachedPoints(holder: XmlElement | undefined): string[] {
  const cache = holder ? cacheOf(holder) : undefined;
  if (!cache) return [];
  const count = numAttr(firstChild(cache, "ptCount"), "val") ?? 0;
  const points = Array.from({ length: count }, () => "");
  for (const pt of childElements(firstChild(cache, "lvl") ?? cache, "pt")) {
    const idx = numAttr(pt, "idx");
    if (idx !== undefined && idx < count) points[idx] = textOf(firstChild(pt, "v"));
  }
  return points;
}

export const seriesName = (ser: XmlElement, index: number): string =>
  cachedPoints(firstChild(ser, "tx"))[0] || textOf(at(ser, "tx/v")) || `Series ${index + 1}`;

/**
 * The theme accents a chart cycles through when a series names no color.
 * @provenance external
 */
const ACCENTS = 6;

function accent(index: number, scope: ColorScope, env: RenderEnv): string {
  const hex = schemeHex(`accent${(index % ACCENTS) + 1}`, scope.scheme, scope.map);
  return hex ? cssColor({ hex, alpha: 1 }, env.tokens) : "currentColor";
}

/** A series' own color (the fill of shapes, the line of lines), else the theme accent of its position. */
export function seriesColor(
  ser: XmlElement,
  index: number,
  line: boolean,
  scope: ColorScope,
  env: RenderEnv
): string {
  const spPr = firstChild(ser, "spPr");
  const paint = readPaint(line ? (firstChild(spPr ?? EMPTY, "ln") ?? spPr) : spPr, scope);
  return paint?.kind === "solid" ? cssColor(paint.color, env.tokens) : accent(index, scope, env);
}

/** One color per slice or point of a single-series chart: its own `c:dPt` fill, else the accent of its position. */
export function pointColors(
  ser: XmlElement,
  count: number,
  scope: ColorScope,
  env: RenderEnv
): string[] {
  const own = new Map<number, string>();
  for (const dPt of childElements(ser, "dPt")) {
    const paint = readPaint(firstChild(dPt, "spPr"), scope);
    const idx = numAttr(firstChild(dPt, "idx"), "val");
    if (idx !== undefined && paint?.kind === "solid") {
      own.set(idx, cssColor(paint.color, env.tokens));
    }
  }
  return Array.from({ length: count }, (_, i) => own.get(i) ?? accent(i, scope, env));
}
