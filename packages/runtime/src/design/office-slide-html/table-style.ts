import type { ColorScope, Rgba } from "./colors.js";
import { readColor } from "./colors.js";
import type { RenderEnv } from "./env.js";
import { readPaint, readStroke, themeFill, type Paint, type Stroke } from "./fill.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  childElements,
  firstChild,
  numAttr,
  textOf,
  type XmlElement
} from "./xml.js";

/**
 * The look a table style (`ppt/tableStyles.xml`) gives a cell: the whole-table
 * part, then banding, first / last column and first / last row on top, each
 * stating a fill, edge lines and a text weight and color.
 */

export type Edge = "left" | "right" | "top" | "bottom";

export interface TableFlags {
  firstRow: boolean;
  lastRow: boolean;
  firstCol: boolean;
  lastCol: boolean;
  bandRow: boolean;
  bandCol: boolean;
}

/** What one style part states; `edges` are keyed by `left`, `right`, `top`, `bottom`, `insideV`, `insideH`. */
interface PartLook {
  fill?: Paint;
  edges: Record<string, Stroke | null>;
  bold?: boolean;
  italic?: boolean;
  color?: Rgba;
}

/** A line a style or a cell states for one side, with the rank of what stated it (a higher rank wins a shared edge); null = no line. */
export interface Ranked {
  stroke: Stroke | null;
  rank: number;
}

export interface CellLook {
  fill?: Paint;
  edges: Partial<Record<Edge, Ranked>>;
  bold?: boolean;
  italic?: boolean;
  color?: Rgba;
}

export const tableFlags = (tblPr: XmlElement | undefined): TableFlags => ({
  firstRow: boolAttr(tblPr, "firstRow") ?? false,
  lastRow: boolAttr(tblPr, "lastRow") ?? false,
  firstCol: boolAttr(tblPr, "firstCol") ?? false,
  lastCol: boolAttr(tblPr, "lastCol") ?? false,
  bandRow: boolAttr(tblPr, "bandRow") ?? false,
  bandCol: boolAttr(tblPr, "bandCol") ?? false
});

/** The style a table names, or undefined when the package does not hold it. */
export function findTableStyle(
  tblPr: XmlElement | undefined,
  env: RenderEnv
): XmlElement | undefined {
  const id = textOf(tblPr && firstChild(tblPr, "tableStyleId")).trim();
  if (!id) return undefined;
  const style = childElements(env.tableStyles ?? EMPTY, "tblStyle").find(
    (entry) => attr(entry, "styleId") === id
  );
  if (!style)
    env.note(
      "table-style-missing: the style is not in the package, cells keep their own paint only"
    );
  return style;
}

function edgeStroke(
  side: XmlElement | undefined,
  scope: ColorScope,
  env: RenderEnv
): Stroke | null | undefined {
  if (!side) return undefined;
  const ln = firstChild(side, "ln");
  if (ln) {
    const stroke = readStroke(ln, scope);
    return stroke && stroke.paint.kind !== "none" ? stroke : null;
  }
  const ref = firstChild(side, "lnRef");
  const index = numAttr(ref, "idx") ?? 0;
  const style = env.formats.lines[index - 1];
  const color = readColor(ref, scope);
  if (!ref || !style) return null;
  return readStroke(style, color ? { ...scope, placeholder: color } : scope) ?? null;
}

function lookOf(part: XmlElement, scope: ColorScope, env: RenderEnv): PartLook {
  const text = firstChild(part, "tcTxStyle");
  const tcStyle = firstChild(part, "tcStyle");
  const border = at(tcStyle, "tcBdr");
  const edges: PartLook["edges"] = {};
  for (const name of ["left", "right", "top", "bottom", "insideV", "insideH"]) {
    const stroke = edgeStroke(border && firstChild(border, name), scope, env);
    if (stroke !== undefined) edges[name] = stroke;
  }
  const fillElement = firstChild(tcStyle ?? EMPTY, "fill");
  const fillRef = firstChild(tcStyle ?? EMPTY, "fillRef");
  const fill = fillElement
    ? readPaint(fillElement, scope)
    : fillRef
      ? themeFill(env.formats, numAttr(fillRef, "idx") ?? 0, scope, readColor(fillRef, scope))
      : undefined;
  const bold = attr(text ?? EMPTY, "b");
  const italic = attr(text ?? EMPTY, "i");
  const color = readColor(text, scope);
  return {
    edges,
    ...(fill ? { fill } : {}),
    ...(bold ? { bold: bold === "on" } : {}),
    ...(italic ? { italic: italic === "on" } : {}),
    ...(color ? { color } : {})
  };
}

/** Style parts from the weakest to the strongest: what a later one states wins an edge. */
const PART_ORDER = [
  "wholeTbl",
  "band1V",
  "band2V",
  "band1H",
  "band2H",
  "firstCol",
  "lastCol",
  "firstRow",
  "lastRow"
] as const;

/**
 * Rank of a line a cell states in its own `tcPr`: above every style part.
 * @provenance design
 */
export const OWN_LINE_RANK = PART_ORDER.length + 1;

const ROW_PARTS = new Set(["band1H", "band2H", "firstRow", "lastRow"]);
const COLUMN_PARTS = new Set(["band1V", "band2V", "firstCol", "lastCol"]);

/** The part names that apply to the cell at (`row`, `col`), weakest first. */
function partNames(
  flags: TableFlags,
  row: number,
  col: number,
  rows: number,
  cols: number
): string[] {
  const applies: Record<string, boolean> = {
    wholeTbl: true,
    band1V:
      flags.bandCol && !(flags.firstCol && col === 0) && (col - (flags.firstCol ? 1 : 0)) % 2 === 0,
    band2V:
      flags.bandCol && !(flags.firstCol && col === 0) && (col - (flags.firstCol ? 1 : 0)) % 2 === 1,
    band1H:
      flags.bandRow && !(flags.firstRow && row === 0) && (row - (flags.firstRow ? 1 : 0)) % 2 === 0,
    band2H:
      flags.bandRow && !(flags.firstRow && row === 0) && (row - (flags.firstRow ? 1 : 0)) % 2 === 1,
    firstCol: flags.firstCol && col === 0,
    lastCol: flags.lastCol && col === cols - 1,
    firstRow: flags.firstRow && row === 0,
    lastRow: flags.lastRow && row === rows - 1
  };
  return PART_ORDER.filter((name) => applies[name]);
}

/**
 * The edge names a part may state a side of a cell under, most specific first.
 * A part's region owns its own boundary: a row part's `top` / `bottom` are the
 * top and bottom of each of its rows (a banded row has them too), a column
 * part's `left` / `right` those of each of its columns; every other side of a
 * region is the table's outer line at the table's edge and an inside line
 * elsewhere. The whole-table part has no inner boundary but the table's.
 */
function edgeKeys(
  side: Edge,
  part: string,
  position: { row: number; col: number; rows: number; cols: number }
): string[] {
  const { row, col, rows, cols } = position;
  const horizontal = side === "top" || side === "bottom";
  const outer =
    (side === "left" && col === 0) ||
    (side === "right" && col === cols - 1) ||
    (side === "top" && row === 0) ||
    (side === "bottom" && row === rows - 1);
  const inside = horizontal ? "insideH" : "insideV";
  if (outer) return [side];
  if (ROW_PARTS.has(part) && horizontal) return [side, inside];
  if (COLUMN_PARTS.has(part) && !horizontal) return [side, inside];
  return [inside];
}

/** A cell's look from the style: the parts that apply, weakest first, each stating what it states. */
export function cellLook(
  style: XmlElement | undefined,
  flags: TableFlags,
  position: { row: number; col: number; rows: number; cols: number },
  scope: ColorScope,
  env: RenderEnv
): CellLook {
  const merged: CellLook = { edges: {} };
  if (!style) return merged;
  const { row, col, rows, cols } = position;
  for (const name of partNames(flags, row, col, rows, cols)) {
    const part = firstChild(style, name);
    if (!part) continue;
    const look = lookOf(part, scope, env);
    if (look.fill) merged.fill = look.fill;
    if (look.bold !== undefined) merged.bold = look.bold;
    if (look.italic !== undefined) merged.italic = look.italic;
    if (look.color) merged.color = look.color;
    const rank = PART_ORDER.indexOf(name as (typeof PART_ORDER)[number]) + 1;
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const key = edgeKeys(side, name, position).find(
        (candidate) => look.edges[candidate] !== undefined
      );
      if (key !== undefined) merged.edges[side] = { stroke: look.edges[key]!, rank };
    }
  }
  return merged;
}
