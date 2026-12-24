/**
 * The borders of a native PowerPoint table. The page reports every border a
 * table's elements declare (`deck-table-script.ts`); here the declarations are
 * settled the way the browser paints them — CSS 2.1 conflict resolution for
 * collapsed borders, a plain pair of neighbours for separate ones — into one
 * border per grid-line segment. PowerPoint draws a cell's four sides centered
 * on the cell edge, which is where the browser centers a collapsed border; the
 * segments are then written onto every grid position, spanned ones included
 * (pptxgenjs writes none for those, and PowerPoint takes a merged cell's right
 * and bottom side from its last grid cell), with the line's own alpha.
 */

import type { DeckTableBlock, DeckTableBorder, DeckTableRead } from "../deck/deck-table-script.js";

/** A settled border: width in slide px, colour RRGGBB, alpha 0–1. */
export interface TableBorder {
  w: number;
  color: string;
  alpha: number;
}

/** The borders of each grid position, row-major: top, right, bottom, left (null = none). */
export interface TableBorderGrid {
  cols: number;
  rows: number;
  sides: Array<[TableBorder | null, TableBorder | null, TableBorder | null, TableBorder | null]>;
}

export interface SettledBorders {
  grid: TableBorderGrid;
  /** The widest border along each outer side of the table (px): top, right, bottom, left. */
  outer: [number, number, number, number];
  /** The border width along the side of a cell, top, right, bottom, left, per read cell (px). */
  cellWidth: Array<[number, number, number, number]>;
}

interface Candidate {
  border: DeckTableBorder | null;
  rank: number;
  /** 0 = the side of the cell above / left of the line, 1 = below / right: a tie goes to the first. */
  order: number;
}

/**
 * A cell's precedence in the CSS collapsed-border conflict rule: over rows (4), row groups (3), columns, column groups and the table (0).
 * @provenance external
 */
const CELL_RANK = 5;

/** The border CSS paints where these candidates meet; undefined = a style the table cannot show. */
function settleCollapsed(candidates: readonly Candidate[]): TableBorder | null | undefined {
  if (candidates.some((candidate) => candidate.border?.style === "hidden")) return null;
  const shown = candidates.filter(
    (candidate): candidate is Candidate & { border: DeckTableBorder } =>
      candidate.border !== null && candidate.border.w > 0
  );
  if (shown.length === 0) return null;
  if (shown.some(({ border }) => border.style !== "solid")) return undefined;
  const best = shown.reduce((a, b) =>
    b.border.w !== a.border.w
      ? b.border.w > a.border.w
        ? b
        : a
      : b.rank !== a.rank
        ? b.rank > a.rank
          ? b
          : a
        : b.order < a.order
          ? b
          : a
  );
  return { w: best.border.w, color: best.border.color, alpha: best.border.alpha };
}

/** Two neighbouring cells' own borders drawn side by side: one line of their combined width, when they look alike. */
function settleSeparate(candidates: readonly Candidate[]): TableBorder | null | undefined {
  const shown = candidates.flatMap(({ border }) => (border && border.w > 0 ? [border] : []));
  if (shown.length === 0) return null;
  if (shown.some((border) => border.style !== "solid")) return undefined;
  const [first, ...rest] = shown;
  if (rest.some((b) => b.color !== first!.color || Math.abs(b.alpha - first!.alpha) > 0.01)) {
    return undefined;
  }
  if (rest.length > 0 && rest.some((b) => Math.abs(b.w - first!.w) > 0.01)) return undefined;
  const { color, alpha } = first!;
  return { w: shown.reduce((sum, b) => sum + b.w, 0), color, alpha };
}

/** What every grid line of the table is declared to carry: horizontal lines at `y * cols + c`, vertical ones at `x * rows + r`. */
interface Declared {
  horizontal: Candidate[][];
  vertical: Candidate[][];
  /** Whether a cell's edge lies on the segment (a segment inside a merged cell has no line). */
  real: { horizontal: boolean[]; vertical: boolean[] };
}

type Placed = Pick<DeckTableBlock, "r0" | "r1" | "c0" | "c1" | "box" | "rank">;

function declare(read: DeckTableRead, rows: number, cols: number): Declared {
  const horizontal: Candidate[][] = Array.from({ length: (rows + 1) * cols }, () => []);
  const vertical: Candidate[][] = Array.from({ length: (cols + 1) * rows }, () => []);
  const real = {
    horizontal: new Array<boolean>(horizontal.length).fill(false),
    vertical: new Array<boolean>(vertical.length).fill(false)
  };
  const place = ({ r0, r1, c0, c1, box, rank }: Placed, cell: boolean): void => {
    for (let c = c0; c < c1; c += 1) {
      horizontal[r0 * cols + c]!.push({ border: box.top, rank, order: 1 });
      horizontal[r1 * cols + c]!.push({ border: box.bottom, rank, order: 0 });
      if (cell) real.horizontal[r0 * cols + c] = real.horizontal[r1 * cols + c] = true;
    }
    for (let r = r0; r < r1; r += 1) {
      vertical[c0 * rows + r]!.push({ border: box.left, rank, order: 1 });
      vertical[c1 * rows + r]!.push({ border: box.right, rank, order: 0 });
      if (cell) real.vertical[c0 * rows + r] = real.vertical[c1 * rows + r] = true;
    }
  };
  for (const cell of read.cells) {
    const { row, col, rowSpan, colSpan, box } = cell;
    place({ r0: row, r1: row + rowSpan, c0: col, c1: col + colSpan, box, rank: CELL_RANK }, true);
  }
  for (const block of read.blocks) place(block, false);
  return { horizontal, vertical, real };
}

/** Each segment settled; null when one declares a border the table cannot show. */
function settleLines(
  lines: Candidate[][],
  real: boolean[],
  collapse: boolean
): Array<TableBorder | null> | null {
  const settle = collapse ? settleCollapsed : settleSeparate;
  const out: Array<TableBorder | null> = [];
  for (const [at, candidates] of lines.entries()) {
    const border = real[at] ? settle(candidates) : null;
    if (border === undefined) return null;
    out.push(border);
  }
  return out;
}

const widest = (borders: ReadonlyArray<TableBorder | null>): number =>
  Math.max(0, ...borders.map((border) => border?.w ?? 0));
const span = (n: number): number[] => Array.from({ length: n }, (_, at) => at);

/**
 * The borders of the table's grid lines, or null when a border cannot be shown
 * (dashed, dotted, double …, neighbours that disagree).
 */
export function settleTableBorders(read: DeckTableRead): SettledBorders | null {
  const rows = read.rowH.length;
  const cols = read.colW.length;
  const declared = declare(read, rows, cols);
  const h = settleLines(declared.horizontal, declared.real.horizontal, read.collapse);
  const v = settleLines(declared.vertical, declared.real.vertical, read.collapse);
  if (!h || !v) return null;

  const sides: TableBorderGrid["sides"] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      sides.push([
        h[r * cols + c]!,
        v[(c + 1) * rows + r]!,
        h[(r + 1) * cols + c]!,
        v[c * rows + r]!
      ]);
    }
  }
  const outer: SettledBorders["outer"] = [
    widest(span(cols).map((c) => h[c]!)),
    widest(span(rows).map((r) => v[cols * rows + r]!)),
    widest(span(cols).map((c) => h[rows * cols + c]!)),
    widest(span(rows).map((r) => v[r]!))
  ];
  const cellWidth = read.cells.map((cell): [number, number, number, number] => {
    const rowsOf = span(cell.rowSpan).map((n) => cell.row + n);
    const colsOf = span(cell.colSpan).map((n) => cell.col + n);
    const bottom = cell.row + cell.rowSpan;
    const right = cell.col + cell.colSpan;
    return [
      widest(colsOf.map((c) => h[cell.row * cols + c]!)),
      widest(rowsOf.map((r) => v[right * rows + r]!)),
      widest(colsOf.map((c) => h[bottom * cols + c]!)),
      widest(rowsOf.map((r) => v[cell.col * rows + r]!))
    ];
  });
  return { grid: { cols, rows, sides }, outer, cellWidth };
}

const SIDE_TAGS = ["lnT", "lnR", "lnB", "lnL"] as const;
/** CT_TableCellProperties orders the sides left, right, top, bottom. */
const WRITE_ORDER = [3, 1, 0, 2] as const;
/**
 * English Metric Units per inch.
 * @provenance external
 */
const EMU_PER_INCH = 914400;

function borderXml(tag: string, border: TableBorder | null, inchPerPx: number): string {
  if (!border) return `<a:${tag} w="0" cap="flat" cmpd="sng" algn="ctr"><a:noFill/></a:${tag}>`;
  const width = Math.max(1, Math.round(border.w * inchPerPx * EMU_PER_INCH));
  const alpha = border.alpha < 0.995 ? `<a:alpha val="${Math.round(border.alpha * 100000)}"/>` : "";
  const color = alpha
    ? `<a:srgbClr val="${border.color}">${alpha}</a:srgbClr>`
    : `<a:srgbClr val="${border.color}"/>`;
  return (
    `<a:${tag} w="${width}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill>${color}</a:solidFill>` +
    `<a:prstDash val="solid"/><a:round/><a:headEnd type="none" w="med" len="med"/>` +
    `<a:tailEnd type="none" w="med" len="med"/></a:${tag}>`
  );
}

/** A table's grid and the name its frame has in the slide. */
export interface TableXmlPatch {
  name: string;
  borders: TableBorderGrid;
}

const FRAME = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g;
const CELL = /<a:tc(?:\s[^>]*)?>[\s\S]*?<\/a:tc>/g;
const SIDE_LINES = /<a:ln[LRTB]\b[^>]*?(?:\/>|>[\s\S]*?<\/a:ln[LRTB]>)/g;

/** The cell with its four sides replaced by `lines` (pptxgenjs writes the sides itself, all without a line). */
function withSides(cell: string, lines: string): string {
  const bare = cell.replace(SIDE_LINES, "");
  return /<a:tcPr(?:\s[^>]*?)?\/>/.test(bare)
    ? bare.replace(/<a:tcPr((?:\s[^>]*?)?)\/>/, `<a:tcPr$1>${lines}</a:tcPr>`)
    : bare.replace(/<a:tcPr(?:\s[^>]*)?>/, (open) => open + lines);
}

/**
 * The slide XML with each patched table's borders written on its grid cells and
 * its frame given an id no other shape has (pptxgenjs derives it from the
 * table count). A table whose cells are not the grid the patch describes is
 * left as pptxgenjs wrote it.
 */
export function applyTablePatches(
  xml: string,
  patches: readonly TableXmlPatch[],
  inchPerPx: number
): string {
  let nextId =
    Math.max(0, ...[...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  return xml.replace(FRAME, (frame) => {
    const name = /<p:cNvPr id="\d+" name="([^"]*)"/.exec(frame)?.[1];
    const patch = patches.find((candidate) => candidate.name === name);
    if (!patch) return frame;
    const { cols, rows, sides } = patch.borders;
    if ((frame.match(CELL) ?? []).length !== cols * rows) return frame;
    let at = 0;
    const written = frame.replace(CELL, (cell) => {
      const borders = sides[at++]!;
      const lines = WRITE_ORDER.map((side) =>
        borderXml(SIDE_TAGS[side], borders[side], inchPerPx)
      ).join("");
      return withSides(cell, lines);
    });
    return written.replace(/<p:cNvPr id="\d+"/, `<p:cNvPr id="${nextId++}"`);
  });
}
