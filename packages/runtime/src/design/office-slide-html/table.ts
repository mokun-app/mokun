import { cssColor } from "./colors.js";
import type { PartScope, RenderEnv } from "./env.js";
import { cssPaint, readPaint, readStroke, type Paint, type Stroke } from "./fill.js";
import { boxOf, placement, type Mapper } from "./frame.js";
import { resolveXfrm } from "./placeholders.js";
import {
  OWN_LINE_RANK,
  cellLook,
  findTableStyle,
  tableFlags,
  type CellLook,
  type Edge,
  type Ranked,
  type TableFlags
} from "./table-style.js";
import { listStyleChain } from "./text-chain.js";
import { renderParagraphs } from "./text.js";
import { pxText } from "./units.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  childElements,
  firstChild,
  numAttr,
  type XmlElement
} from "./xml.js";
import { escapeAttr, slotAttribute } from "./html.js";

/**
 * An `a:tbl` as a `<table>`: column widths and row heights from the grid, spans
 * from `gridSpan` / `rowSpan`, cell paint from the table style with the cell's
 * own `tcPr` on top, cell text through the shared text code.
 */

/**
 * Cell margins of a `tcPr` without them: 0.1 in left and right, 0.05 in top and bottom.
 * @provenance external
 */
const DEFAULT_MARGINS = { l: 91_440, r: 91_440, t: 45_720, b: 45_720 };

const SIDES: ReadonlyArray<[Edge, string, string]> = [
  ["left", "lnL", "border-left"],
  ["right", "lnR", "border-right"],
  ["top", "lnT", "border-top"],
  ["bottom", "lnB", "border-bottom"]
];

/** One side's `border-*` value: the stroke, `none` for a side the style leaves bare, undefined for no statement. */
function borderCss(stroke: Stroke | null | undefined, env: RenderEnv): string | undefined {
  if (stroke === undefined) return undefined;
  if (stroke === null || stroke.paint.kind !== "solid") return "none";
  const color = cssColor(stroke.paint.color, env.tokens);
  return `${pxText(stroke.width * env.k)} ${stroke.dash ? "dashed" : "solid"} ${color}`;
}

/** The cell's own fill over the style's. */
function cellFill(
  tcPr: XmlElement | undefined,
  look: CellLook,
  part: PartScope,
  env: RenderEnv
): Paint | undefined {
  const own = tcPr ? readPaint(tcPr, part.colors) : undefined;
  if (own?.kind === "unsupported") {
    env.note(`fill-skipped: ${own.what}`);
    return look.fill;
  }
  return own ?? look.fill;
}

function cellDeclarations(
  tc: XmlElement,
  look: CellLook,
  env: RenderEnv,
  part: PartScope
): string[] {
  const tcPr = firstChild(tc, "tcPr");
  const margin = (key: "l" | "r" | "t" | "b") =>
    pxText((numAttr(tcPr, `mar${key.toUpperCase()}`) ?? DEFAULT_MARGINS[key]) * env.k);
  const anchor = attr(tcPr ?? EMPTY, "anchor");
  const background = cssPaint(cellFill(tcPr, look, part, env), env.tokens);
  const out = [
    "box-sizing:border-box",
    `padding:${margin("t")} ${margin("r")} ${margin("b")} ${margin("l")}`,
    `vertical-align:${anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top"}`,
    ...(background ? [`background:${background}`] : [])
  ];
  for (const [edge, , property] of SIDES) {
    const css = borderCss(look.edges[edge]?.stroke, env);
    if (css) out.push(`${property}:${css}`);
  }
  return out;
}

function cellHtml(tc: XmlElement, look: CellLook, env: RenderEnv, part: PartScope): string {
  const txBody = firstChild(tc, "txBody");
  if (!txBody) return "";
  const run = {
    ...(look.bold !== undefined ? { bold: look.bold } : {}),
    ...(look.italic !== undefined ? { italic: look.italic } : {}),
    ...(look.color ? { color: look.color } : {})
  };
  return renderParagraphs(txBody, listStyleChain(tc, undefined, env, { run }), env, part).html;
}

interface GridCell {
  tc: XmlElement;
  look: CellLook;
  /** The continuation of a spanning cell: it has no markup of its own. */
  merged: boolean;
}

/** One row's cells in grid order, each with its look: the style's lines, then the cell's own on top. */
function gridRow(
  tr: XmlElement,
  row: number,
  table: { rows: number; cols: number; flags: TableFlags; style: XmlElement | undefined },
  part: PartScope,
  env: RenderEnv
): GridCell[] {
  let col = 0;
  return childElements(tr, "tc").map((tc) => {
    const position = { row, col, rows: table.rows, cols: table.cols };
    col += numAttr(tc, "gridSpan") ?? 1;
    const look = cellLook(table.style, table.flags, position, part.colors, env);
    const tcPr = firstChild(tc, "tcPr");
    for (const [edge, ownName] of SIDES) {
      const line = tcPr ? firstChild(tcPr, ownName) : undefined;
      // A line element that states no fill leaves the style's line alone.
      if (!line || !readPaint(line, part.colors)) continue;
      const stroke = readStroke(line, part.colors);
      look.edges[edge] = {
        stroke: stroke && stroke.paint.kind !== "none" ? stroke : null,
        rank: OWN_LINE_RANK
      };
    }
    return { tc, look, merged: boolAttr(tc, "hMerge") === true || boolAttr(tc, "vMerge") === true };
  });
}

const stronger = (a: Ranked | undefined, b: Ranked | undefined): Ranked | undefined =>
  b && (!a || b.rank > a.rank) ? b : a;

/**
 * Two cells share the line between them: the one stated by the stronger
 * source (a cell's own line over a style part over a weaker one) is drawn on
 * both sides, the first cell's on a tie.
 */
function shareEdges(grid: readonly GridCell[][]): void {
  grid.forEach((row, r) =>
    row.forEach((cell, c) => {
      const below = grid[r + 1]?.[c];
      const right = row[c + 1];
      for (const [next, from, to] of [
        [below, "bottom", "top"],
        [right, "right", "left"]
      ] as const) {
        if (!next || cell.merged || next.merged) continue;
        const line = stronger(cell.look.edges[from], next.look.edges[to]);
        if (!line) continue;
        cell.look.edges[from] = line;
        next.look.edges[to] = line;
      }
    })
  );
}

function cellMarkup(cell: GridCell, env: RenderEnv, part: PartScope): string {
  const colspan = numAttr(cell.tc, "gridSpan");
  const rowspan = numAttr(cell.tc, "rowSpan");
  const span = `${colspan ? ` colspan="${colspan}"` : ""}${rowspan ? ` rowspan="${rowspan}"` : ""}`;
  const style = cellDeclarations(cell.tc, cell.look, env, part).join(";");
  return `<td${span} style="${style}">${cellHtml(cell.tc, cell.look, env, part)}</td>`;
}

/** The markup of the table in a `graphicFrame`, or an empty string for a frame without a readable grid. */
export function renderTable(
  frame: XmlElement,
  tbl: XmlElement,
  mapper: Mapper,
  env: RenderEnv,
  part: PartScope
): string {
  const xfrm = resolveXfrm(frame, env, part.chrome);
  const columns = childElements(firstChild(tbl, "tblGrid") ?? EMPTY, "gridCol").map(
    (col) => numAttr(col, "w") ?? 0
  );
  const rows = childElements(tbl, "tr");
  if (!xfrm || columns.length === 0 || rows.length === 0) return "";
  const tblPr = firstChild(tbl, "tblPr");
  const flags = tableFlags(tblPr);
  const style = findTableStyle(tblPr, env);
  const cells = rows.map((tr, row) =>
    gridRow(tr, row, { rows: rows.length, cols: columns.length, flags, style }, part, env)
  );
  shareEdges(cells);
  const body = cells
    .map(
      (row, index) =>
        `<tr style="height:${pxText((numAttr(rows[index], "h") ?? 0) * mapper.ky)}">${row
          .filter((cell) => !cell.merged)
          .map((cell) => cellMarkup(cell, env, part))
          .join("")}</tr>`
    )
    .join("");
  const box = boxOf(mapper, xfrm);
  const width = columns.reduce((sum, w) => sum + w * mapper.kx, 0);
  const declarations = [
    ...placement({ ...box, w: width }).slice(0, 4),
    "border-collapse:collapse",
    "table-layout:fixed"
  ];
  const colgroup = columns.map((w) => `<col style="width:${pxText(w * mapper.kx)}">`).join("");
  const name = escapeAttr(attr(at(frame, "nvGraphicFramePr/cNvPr") ?? EMPTY, "name") ?? "");
  return `<table data-name="${name}"${part.chrome ? " data-layout-part" : ""}${slotAttribute(env, part, "tbl")} style="${declarations.join(";")}"><colgroup>${colgroup}</colgroup><tbody>${body}</tbody></table>`;
}
