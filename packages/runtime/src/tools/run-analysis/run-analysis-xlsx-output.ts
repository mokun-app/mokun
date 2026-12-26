/**
 * Deterministic xlsx materialization for run_analysis output_file.
 *
 * The analysis sandbox stays write-free (the audit-hook boundary is not
 * widened); instead the HOST renders the sandbox's tabular result into a real
 * workbook with the same deterministic-renderer doctrine as
 * create_spreadsheet: the model emits data, the renderer guarantees a valid
 * file. The result must be a tabular shape — array of records or an
 * {columns, rows} object — anything else keeps the plain text/JSON path.
 *
 * The written workbook gets the standard sidecar + inventory contract so
 * create_spreadsheet append/patch can keep editing it afterwards (one mutate
 * path, whatever process built the file).
 */

import path from "node:path";

import { buildXlsx, type XlsxSheetSpec } from "../document-writer.js";
import {
  coerceSheetCell,
  type OfficeCellValue,
  type OfficeSheetCell
} from "../office-table-normalize.js";
import { OFFICE_LIMITS } from "../definitions/office-spec-limits.js";
import { capWithDropped, formatDroppedWarning, type OfficeDroppedItem } from "../office-dropped.js";

export interface XlsxOutputPreview {
  path: string;
  format: "xlsx";
  bytes: number;
  sheet: string;
  rows: number;
  columns: number;
}

/** A result shaped like a table: array of records or {columns, rows}. */
export interface TabularExtraction {
  columns: string[];
  rows: OfficeSheetCell[][];
  dropped: OfficeDroppedItem[];
  truncated: boolean;
}

function coerceCellKey(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  return null;
}

/**
 * Pull the tabular shape out of an arbitrary sandbox result. Records become
 * columns-union + row arrays (a cell may be a rich {value, formula, numFmt…}
 * object — same cell contract as create_spreadsheet). Caps come from
 * OFFICE_LIMITS with explicit dropped[] entries, mirroring the renderer's
 * fidelity reporting instead of silent truncation.
 */
export function extractTabularXlsx(result: unknown): TabularExtraction | null {
  const dropped: OfficeDroppedItem[] = [];
  const capRows = (rows: OfficeSheetCell[][], _columns: string[]): OfficeSheetCell[][] => {
    if (rows.length <= OFFICE_LIMITS.xlsxRows) return rows;
    dropped.push({
      index: OFFICE_LIMITS.xlsxRows,
      kind: "row",
      reason: `row cap ${OFFICE_LIMITS.xlsxRows}`
    });
    return rows.slice(0, OFFICE_LIMITS.xlsxRows);
  };

  if (Array.isArray(result)) {
    const records = result.filter(
      (entry): entry is Record<string, unknown> =>
        entry !== null && typeof entry === "object" && !Array.isArray(entry)
    );
    if (records.length === 0) return null;
    const columns = [...new Set(records.flatMap((record) => Object.keys(record)))].slice(
      0,
      OFFICE_LIMITS.xlsxColumns
    );
    const rows = records.map((record) =>
      columns.map((column) => coerceSheetCell(record[column] ?? null))
    );
    return {
      columns,
      rows: capRows(rows, columns),
      dropped,
      truncated: result.length !== records.length
    };
  }

  if (result === null || typeof result !== "object") return null;
  const record = result as Record<string, unknown>;
  const rawColumns = Array.isArray(record.columns) ? record.columns : null;
  const rawRows = Array.isArray(record.rows) ? record.rows : null;
  if (rawColumns && rawRows) {
    const columns = rawColumns.map(coerceCellKey).filter((key): key is string => key !== null);
    if (columns.length === 0) return null;
    const rows = rawRows
      .map((row) => {
        if (Array.isArray(row)) {
          return columns.map((_, index) => coerceSheetCell(row[index] ?? null));
        }
        if (row !== null && typeof row === "object") {
          const entry = row as Record<string, unknown>;
          return columns.map((column) =>
            coerceSheetCell(entry[column] ?? entry[column.toLowerCase()] ?? null)
          );
        }
        return columns.map(() => coerceSheetCell(row));
      })
      .filter((row) => row.some((cell) => cell !== "" && cell !== null));
    return { columns, rows: capRows(rows, columns), dropped, truncated: false };
  }

  // A dict of column -> [values] (pandas .to_dict() default shape).
  const seriesEntries = Object.entries(record).filter(
    ([, value]) =>
      Array.isArray(value) && value.every((v: unknown) => v !== null && typeof v !== "object")
  );
  if (seriesEntries.length > 0 && seriesEntries.length === Object.keys(record).length) {
    const columns = seriesEntries.map(([key]) => key).slice(0, OFFICE_LIMITS.xlsxColumns);
    const length = Math.max(
      ...seriesEntries
        .slice(0, OFFICE_LIMITS.xlsxColumns)
        .map(([, value]) => (value as unknown[]).length)
    );
    const rows: OfficeSheetCell[][] = [];
    for (let i = 0; i < length; i += 1) {
      rows.push(columns.map((column) => coerceSheetCell((record[column] as unknown[])[i] ?? null)));
    }
    return { columns, rows: capRows(rows, columns), dropped, truncated: false };
  }

  return null;
}

export interface XlsxMaterialization {
  buffer: Buffer;
  sheetName: string;
  preview: XlsxOutputPreview;
  warning?: string;
}

/**
 * Render the sandbox result into a single-sheet workbook. Sheet name derives
 * from the output filename (Excel's 31-char limit applies). Throws when the
 * result is not tabular — callers fall back to the text/JSON output path.
 */
export async function materializeXlsxOutput(
  result: unknown,
  outputPath: string
): Promise<XlsxMaterialization> {
  const table = extractTabularXlsx(result);
  if (!table) {
    throw new Error("not-tabular");
  }
  const capped = capWithDropped(
    table.rows,
    OFFICE_LIMITS.xlsxRows,
    "row",
    `row cap ${OFFICE_LIMITS.xlsxRows}`
  );
  const dropped = [...table.dropped, ...capped.dropped];
  const spec: XlsxSheetSpec = {
    name: path.basename(outputPath, path.extname(outputPath)).slice(0, 31) || "Analysis",
    columns: table.columns,
    rows: capped.kept
  };
  const buffer = await buildXlsx({ sheets: [spec] });
  const warning = formatDroppedWarning(dropped);
  return {
    buffer,
    sheetName: spec.name!,
    preview: {
      path: outputPath,
      format: "xlsx",
      bytes: buffer.length,
      sheet: spec.name!,
      rows: capped.kept.length,
      columns: table.columns.length
    },
    ...(warning !== undefined ? { warning } : {})
  };
}

/** Guard for the output_file whitelist — shared shape for tests and callers. */
export function isXlsxOutputPath(outputPath: string): boolean {
  return path.extname(outputPath).toLowerCase() === ".xlsx";
}

/** Re-export so callers can type row cells without a second import site. */
export type { OfficeCellValue };
