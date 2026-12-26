/**
 * run_analysis tables from the document plane. Every tabular sidecar of a DocumentArtifact — each sheet, and each
 * table recognised on a PDF page, slide or Word section — becomes one named
 * frame for the sandbox (`dfs[name]`), with:
 *
 *  - the detected header row (not blindly row 1; overridable per call),
 *  - raw cell values where the sheet had them (numbers, ISO dates),
 *  - one source ref per data row (`Lizenzen.xlsx#Kosten!A5:F5`), so results
 *    can be cited back to cells (`row_refs(frame)` in the sandbox).
 *
 * Pure: the caller extracts the artifact; this module shapes it.
 */

import { parseRangeBounds, type RefAnchor } from "../../utils/document-ref.js";
import type { DocumentArtifact, DocumentTable, DocumentUnit } from "../document/types.js";

export type AnalysisCell = string | number | boolean | null;

export interface AnalysisTable {
  /** Key in `dfs` (unique per run). */
  name: string;
  /** Display path of the source file (as the model named it). */
  file: string;
  columns: string[];
  rows: AnalysisCell[][];
  /** `file#anchor` per row, aligned with `rows`. */
  refs: string[];
  /** Source row used as the header (sheet row / table row), when one was found. */
  headerRow?: number;
}

export interface AnalysisTableOptions {
  /** Restrict to a sheet/range, a page, a slide, or one table. */
  anchor?: RefAnchor | null;
  /** 1-based source row that holds the column names (overrides detection). */
  headerRow?: number;
}

function safeName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_.-]/gu, "");
  return cleaned || "table";
}

function tableName(unit: DocumentUnit, table: DocumentTable, perUnit: number): string {
  if (table.sheet !== undefined) return safeName(table.sheet);
  const suffix = perUnit > 1 ? `_t${table.index}` : "";
  if (unit.kind === "page") return `p${unit.index}${suffix || "_t1"}`;
  if (unit.kind === "slide") return `slide${unit.index}${suffix || "_t1"}`;
  return `table${table.index}`;
}

function unitMatches(
  unit: DocumentUnit,
  table: DocumentTable,
  anchor: RefAnchor | null | undefined
): boolean {
  if (!anchor) return true;
  switch (anchor.kind) {
    case "range":
      return anchor.sheet === undefined
        ? table.sheet !== undefined
        : table.sheet?.toLowerCase() === anchor.sheet.toLowerCase();
    case "page":
      return unit.kind === "page" && unit.index >= anchor.from && unit.index <= anchor.to;
    case "slide":
      return unit.kind === "slide" && unit.index === anchor.index;
    case "table":
      return table.sheet === undefined && table.index === anchor.index;
    case "section":
      return (unit.kind === "section" || unit.kind === "body") && unit.index === anchor.index;
    default:
      return true;
  }
}

function dedupeColumns(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    return count === 1 ? label : `${label}_${count}`;
  });
}

function cellValue(row: DocumentTable["rows"][number], col: number): AnalysisCell {
  const raw = row.raw?.[col];
  if (raw !== undefined && raw !== null) return raw;
  const display = row.cells[col] ?? "";
  return display === "" ? null : display;
}

/** Shape one sidecar table into a frame (header, bounds, refs). */
function shapeTable(
  table: DocumentTable,
  file: string,
  name: string,
  options: AnalysisTableOptions
): AnalysisTable | null {
  const bounds = options.anchor?.kind === "range" ? parseRangeBounds(options.anchor.range) : null;
  const firstCol = bounds ? Math.max(1, bounds.firstCol) : 1;
  const lastCol =
    bounds && Number.isFinite(bounds.lastCol)
      ? Math.min(bounds.lastCol, table.columns.length)
      : table.columns.length;
  const inRows = table.rows.filter(
    (row) => !bounds || (row.row >= bounds.firstRow && row.row <= bounds.lastRow)
  );
  if (inRows.length === 0 || lastCol < firstCol) return null;
  const headerRowNumber =
    options.headerRow ??
    (table.headerRow !== undefined && inRows.some((row) => row.row === table.headerRow)
      ? table.headerRow
      : undefined);
  const header =
    headerRowNumber !== undefined ? inRows.find((row) => row.row === headerRowNumber) : undefined;
  const cols = Array.from({ length: lastCol - firstCol + 1 }, (_, i) => firstCol - 1 + i);
  const labels = cols.map((c) => header?.cells[c]?.trim() || table.columns[c] || `col${c + 1}`);
  const dataRows = inRows.filter((row) => (header ? row.row > header.row : true));
  const rows: AnalysisCell[][] = [];
  const refs: string[] = [];
  for (const row of dataRows) {
    const values = cols.map((c) => cellValue(row, c));
    if (values.every((value) => value === null || value === "")) continue;
    rows.push(values);
    refs.push(`${file}#${row.ref}`);
  }
  return {
    name,
    file,
    columns: dedupeColumns(labels),
    rows,
    refs,
    ...(header ? { headerRow: header.row } : {})
  };
}

/** Every table of an artifact (optionally narrowed by an anchor) as frames. */
export function tablesFromArtifact(
  artifact: DocumentArtifact,
  file: string,
  options: AnalysisTableOptions = {}
): AnalysisTable[] {
  const out: AnalysisTable[] = [];
  for (const unit of artifact.units) {
    const tables = unit.tables ?? [];
    for (const table of tables) {
      if (!unitMatches(unit, table, options.anchor)) continue;
      const shaped = shapeTable(table, file, tableName(unit, table, tables.length), options);
      if (shaped && shaped.columns.length > 0) out.push(shaped);
    }
  }
  return out;
}

/**
 * Names unique across a multi-input run. With one input the table names stay
 * as they are (`Kosten`); with several, each is prefixed by its input name
 * (`budget.Kosten`), and an input that yields one table is just the input name.
 */
export function assignTableNames(
  groups: Array<{ inputName: string; tables: AnalysisTable[] }>
): AnalysisTable[] {
  const single = groups.length === 1;
  const used = new Map<string, number>();
  const out: AnalysisTable[] = [];
  for (const group of groups) {
    for (const table of group.tables) {
      const base = single
        ? table.name
        : group.tables.length === 1
          ? group.inputName
          : `${group.inputName}.${table.name}`;
      const count = (used.get(base) ?? 0) + 1;
      used.set(base, count);
      out.push({ ...table, name: count === 1 ? base : `${base}_${count}` });
    }
  }
  return out;
}

/** Default input name: the file stem, sandbox-key safe. */
export function defaultInputName(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return safeName(base.replace(/\.[^.]+$/, ""));
}

/** `Sheet` alone after `#` (no range) — accepted by run_analysis inputs. */
export function sheetOnlyAnchor(sheet: string): RefAnchor {
  return { kind: "range", sheet: sheet.trim(), range: "A:XFD" };
}
