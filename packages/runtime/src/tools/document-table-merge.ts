/**
 * Merge plan for a document table —
 * shared by the docx and print-HTML renderers. Ranges are 0-based with row 0
 * the header row (the spreadsheet `mergeCells` shape); overlapping or
 * out-of-bounds ranges are ignored.
 */

import type { DocumentTableSpec } from "./document-writer-types.js";

export interface TableMergePlan {
  /** `row:col` of a range's top-left cell → its spans. */
  span: Map<string, { columnSpan: number; rowSpan: number }>;
  /** `row:col` of cells covered by a merge (not rendered). */
  covered: Set<string>;
}

export function tableMergePlan(
  table: Pick<DocumentTableSpec, "columns" | "rows" | "mergeCells">
): TableMergePlan {
  const span = new Map<string, { columnSpan: number; rowSpan: number }>();
  const covered = new Set<string>();
  const rowCount = table.rows.length + 1;
  for (const merge of table.mergeCells ?? []) {
    const top = Math.max(0, Math.min(merge.startRow, merge.endRow));
    const bottom = Math.min(rowCount - 1, Math.max(merge.startRow, merge.endRow));
    const left = Math.max(0, Math.min(merge.startCol, merge.endCol));
    const right = Math.min(table.columns.length - 1, Math.max(merge.startCol, merge.endCol));
    if (bottom < top || right < left || (bottom === top && right === left)) continue;
    const cells: string[] = [];
    for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) cells.push(`${r}:${c}`);
    if (cells.some((key) => covered.has(key) || span.has(key))) continue;
    span.set(`${top}:${left}`, { columnSpan: right - left + 1, rowSpan: bottom - top + 1 });
    for (const key of cells.slice(1)) covered.add(key);
  }
  return { span, covered };
}
