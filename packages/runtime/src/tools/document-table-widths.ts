/**
 * Column widths of a document table in twentieths of a point (DXA). A Word table without its own grid
 * widths gets 100 DXA per column from the docx library; Word and Pages re-fit that on open, but other
 * readers (QuickLook on iOS, many converters) take it literally and draw one-letter columns. So every
 * table states its widths: the caller's relative `widths` when given, otherwise a share per column
 * weighted by the square root of its longest text, so a long column gets more room without starving
 * the short ones — but never narrower than its longest word, which a reader would split mid-word.
 */

import type { DocumentTableSpec } from "./document-writer-types.js";
import { formatOfficeCell } from "./document-writer-theme.js";
import { glyphWidthUnits, segmentWords } from "../utils/text-segmentation.js";

/** @provenance derived — one average Latin glyph (~0.52 em) of 11 pt bold text, in DXA. */
const GLYPH_DXA = 120;

/** @provenance derived — the writer's 130 DXA cell margin on either side. */
const CELL_PADDING_DXA = 260;

export function tableColumnWidthsDxa(
  table: Pick<DocumentTableSpec, "columns" | "rows" | "widths">,
  totalDxa: number
): number[] {
  const count = table.columns.length;
  if (count === 0) return [];
  const given =
    table.widths?.length === count && table.widths.every((w) => w > 0) ? table.widths : null;
  if (given) return shares(given, totalDxa);
  const weights = table.columns.map((header, column) =>
    Math.sqrt(longestText(table, header, column, glyphWidthUnits))
  );
  const floors = table.columns.map(
    (header, column) =>
      longestText(table, header, column, longestWordUnits) * GLYPH_DXA + CELL_PADDING_DXA
  );
  return withFloors(weights, floors, totalDxa);
}

function shares(weights: readonly number[], totalDxa: number): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((weight / total) * totalDxa));
}

/**
 * Weighted shares of `totalDxa` where a column whose share falls below its floor gets the floor and
 * the rest is shared among the others again. Floors that do not fit together shrink in proportion.
 */
function withFloors(
  weights: readonly number[],
  floors: readonly number[],
  totalDxa: number
): number[] {
  const floorSum = floors.reduce((sum, floor) => sum + floor, 0);
  if (floorSum >= totalDxa) return shares(floors, totalDxa);
  const pinned = new Set<number>();
  for (;;) {
    const free = weights.map((weight, column) => (pinned.has(column) ? 0 : weight));
    const room = totalDxa - [...pinned].reduce((sum, column) => sum + floors[column]!, 0);
    const widths = shares(free, room).map((width, column) =>
      pinned.has(column) ? floors[column]! : width
    );
    const short = widths.flatMap((width, column) =>
      !pinned.has(column) && width < floors[column]! ? [column] : []
    );
    if (short.length === 0) return widths;
    for (const column of short) pinned.add(column);
  }
}

function longestWordUnits(text: string): number {
  return Math.max(0, ...segmentWords(text).map(glyphWidthUnits));
}

/** The width of a cell that spans `columnSpan` columns from `column`. */
export function spannedWidthDxa(
  widths: readonly number[],
  column: number,
  columnSpan: number
): number {
  return widths
    .slice(column, column + Math.max(1, columnSpan))
    .reduce((sum, width) => sum + width, 0);
}

function longestText(
  table: Pick<DocumentTableSpec, "rows">,
  header: string,
  column: number,
  measure: (text: string) => number
): number {
  let longest = measure(header);
  for (const row of table.rows) longest = Math.max(longest, measure(formatOfficeCell(row[column])));
  return Math.max(1, longest);
}
