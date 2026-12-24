/**
 * `readTablePreview`: the tables of a spreadsheet or delimited file (CSV,
 * TSV, XLSX, XLS, ODS) for the Canvas's table view — read through the
 * document plane (`extractDocumentArtifact` → `tablesFromArtifact`), the same
 * tables the model and the spec renderers see, so no client parses files.
 * One table per sheet; rows and columns are capped, `totalRows` says how
 * many the file holds.
 */

import path from "node:path";

import { extractDocumentArtifact } from "../tools/document/extract-artifact.js";
import {
  tablesFromArtifact,
  type AnalysisCell
} from "../tools/run-analysis/run-analysis-tables.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { resolvePreviewTarget } from "./document-preview.js";

export const TABLE_PREVIEW_MAX_TABLES = 24; // @provenance cap
export const TABLE_PREVIEW_MAX_ROWS = 2000; // @provenance cap
export const TABLE_PREVIEW_MAX_COLUMNS = 200; // @provenance cap

export interface TablePreview {
  name: string;
  columns: string[];
  rows: AnalysisCell[][];
  /** Data rows in the file (`rows` may be capped). */
  totalRows: number;
}

export interface TablePreviewResult {
  success: boolean;
  tables?: TablePreview[];
  error?: string;
}

export async function readTablePreview(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[]
): Promise<TablePreviewResult> {
  const resolved = resolvePreviewTarget(workspaceRoot, requested, roots);
  if (!resolved.ok) return { success: false, error: resolved.error };
  let artifact: Awaited<ReturnType<typeof extractDocumentArtifact>>;
  try {
    artifact = await extractDocumentArtifact(resolved.target);
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
  const tables = tablesFromArtifact(artifact, path.basename(resolved.target));
  if (tables.length === 0) {
    return { success: false, error: artifact.error ?? "This file holds no table." };
  }
  return {
    success: true,
    tables: tables.slice(0, TABLE_PREVIEW_MAX_TABLES).map((table) => ({
      name: table.name,
      columns: table.columns.slice(0, TABLE_PREVIEW_MAX_COLUMNS),
      rows: table.rows
        .slice(0, TABLE_PREVIEW_MAX_ROWS)
        .map((row) => row.slice(0, TABLE_PREVIEW_MAX_COLUMNS)),
      totalRows: table.rows.length
    }))
  };
}
