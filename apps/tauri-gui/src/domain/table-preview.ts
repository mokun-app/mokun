/**
 * Canvas table view data — Swift `TablePreview`. The runtime reads CSV / TSV /
 * XLSX / XLS / ODS through the document plane (`readTablePreview`, one table
 * per sheet, rows capped); the client never parses files.
 */

import { uiText } from "../i18n/ui-text.js";

export interface TablePreview {
  name: string;
  columns: string[];
  rows: string[][];
  /** Data rows in the file; `rows` may stop earlier. */
  totalRows: number;
}

export type TablePreviewView =
  | { kind: "tables"; tables: TablePreview[] }
  | { kind: "error"; message: string };

/** JSON cells as the file showed them: empty for null, TRUE/FALSE for booleans. */
export function tableCellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value);
}

export function readTablePreviewResult(value: unknown): TablePreviewView {
  if (!value || typeof value !== "object")
    return { kind: "error", message: uiText("app.domain.table.none") };
  const record = value as Record<string, unknown>;
  if (record.success !== true || !Array.isArray(record.tables)) {
    return {
      kind: "error",
      message: typeof record.error === "string" ? record.error : uiText("app.domain.table.noTable")
    };
  }
  const tables = record.tables.flatMap((entry): TablePreview[] => {
    if (!entry || typeof entry !== "object") return [];
    const table = entry as Record<string, unknown>;
    const columns = Array.isArray(table.columns) ? table.columns.map(tableCellText) : [];
    const rows = Array.isArray(table.rows)
      ? table.rows.map((row) => (Array.isArray(row) ? row.map(tableCellText) : []))
      : [];
    return [
      {
        name: typeof table.name === "string" ? table.name : uiText("app.domain.table.defaultName"),
        columns,
        rows,
        totalRows: typeof table.totalRows === "number" ? table.totalRows : rows.length
      }
    ];
  });
  return tables.length > 0
    ? { kind: "tables", tables }
    : { kind: "error", message: uiText("app.domain.table.noTable") };
}

/** "120 rows · 6 columns", or how many of how many rows are shown. */
export function tableFooter(table: TablePreview): string {
  const rows = uiText("app.domain.table.rows", { count: table.totalRows });
  const columns = uiText("app.domain.table.columns", { count: table.columns.length });
  return table.rows.length < table.totalRows
    ? uiText("app.domain.table.footerPartial", { rows, columns, shown: table.rows.length })
    : uiText("app.domain.table.footer", { rows, columns });
}
