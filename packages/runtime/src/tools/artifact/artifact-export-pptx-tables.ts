/**
 * A table a deck page shows, as the plan of a native PowerPoint table: what the
 * page read from the rendered layout (`deck-table-script.ts`) settled into
 * columns, rows, cells with their text, fill, margins and anchor, and the
 * borders of every grid line (`artifact-export-pptx-table-borders.ts`). A table
 * whose frame the plan cannot reproduce within a pixel or two, or whose
 * borders the table model cannot show, is refused with a reason and stays text
 * boxes and pictures. Pure: `artifact-export-pptx-shapes.ts` turns the plan
 * into pptxgenjs arguments.
 */

import { settleTableBorders, type TableBorderGrid } from "./artifact-export-pptx-table-borders.js";
import type { DeckTableCellRead, DeckTableRead } from "../deck/deck-table-script.js";

/** Why a table stayed text boxes and pictures. */
export type TableFallbackReason = "content" | "paint" | "spacing" | "text" | "layout" | "size";

const REASONS: ReadonlySet<string> = new Set<TableFallbackReason>([
  "content",
  "paint",
  "spacing",
  "text",
  "layout",
  "size"
]);

/**
 * How far the grid's edge may sit from the table element's border box beyond
 * the half border a collapsed table keeps outside its cells (px).
 * @provenance design
 */
const FRAME_TOLERANCE_PX = 1.5;

/** One cell that starts a position of the grid; spanned positions are written by the shape pass. */
export interface TableCellPlan {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  fill: DeckTableCellRead["fill"];
  /** Top, right, bottom, left: the text's distance from the cell edge (px). */
  margin: [number, number, number, number];
  valign: DeckTableCellRead["valign"];
  paragraphs: DeckTableCellRead["paragraphs"];
  indentPx: number;
  rtl: boolean;
  font: DeckTableCellRead["font"];
}

/** A table the page showed, as the export carries it from the page to the slide. */
export interface SlideTable {
  /** The table element's index among the slide's table elements. */
  id: number;
  /** The grid's frame in the slide's pixel space. */
  x: number;
  y: number;
  w: number;
  h: number;
  colW: number[];
  rowH: number[];
  /** Row-major. */
  cells: TableCellPlan[];
  borders: TableBorderGrid;
  /** Paint position and enclosing card, as the layer script reports them (none: on top, outside any card). */
  key?: number;
  parent?: number;
}

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** The reason for a page refusal, or `layout` for one this export does not know. */
export function tableFallbackReason(reason: string): TableFallbackReason {
  return REASONS.has(reason) ? (reason as TableFallbackReason) : "layout";
}

/** The plan for a table the page read, or the reason it cannot be a native table. */
export function planTable(read: DeckTableRead): SlideTable | { refused: TableFallbackReason } {
  if (read.refused !== undefined) return { refused: tableFallbackReason(read.refused) };
  const settled = settleTableBorders(read);
  if (!settled) return { refused: "paint" };
  const w = sum(read.colW);
  const h = sum(read.rowH);
  const gaps = [
    read.y - read.rect.y,
    read.rect.x + read.rect.w - (read.x + w),
    read.rect.y + read.rect.h - (read.y + h),
    read.x - read.rect.x
  ];
  const kept = settled.outer.map((width) => (read.collapse ? width / 2 : 0));
  if (gaps.some((gap, side) => Math.abs(gap - kept[side]!) > FRAME_TOLERANCE_PX)) {
    return { refused: "layout" };
  }
  const cells = read.cells
    .map((cell, at) => ({ cell, at }))
    .sort((a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col)
    .map(({ cell, at }): TableCellPlan => {
      const edge = settled.cellWidth[at]!;
      const own = [cell.box.top, cell.box.right, cell.box.bottom, cell.box.left];
      const border = (side: number): number =>
        read.collapse ? edge[side]! / 2 : (own[side]?.w ?? 0);
      return {
        row: cell.row,
        col: cell.col,
        rowSpan: cell.rowSpan,
        colSpan: cell.colSpan,
        fill: cell.fill,
        margin: [
          cell.padding[0] + border(0),
          cell.padding[1] + border(1),
          cell.padding[2] + border(2),
          cell.padding[3] + border(3)
        ],
        valign: cell.valign,
        paragraphs: cell.paragraphs,
        indentPx: cell.indentPx,
        rtl: cell.rtl,
        font: cell.font
      };
    });
  return {
    id: read.index,
    x: read.x,
    y: read.y,
    w,
    h,
    colW: read.colW,
    rowH: read.rowH,
    cells,
    borders: settled.grid
  };
}
