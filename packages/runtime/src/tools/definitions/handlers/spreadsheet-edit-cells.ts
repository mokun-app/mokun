/** `create_spreadsheet` mode "edit_cells": in-place cell edits on an existing workbook. */

import path from "node:path";
import { coerceArray } from "../../office-table-normalize.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  resolveGrantedWritePath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import type { SpreadsheetToolDeps } from "./spreadsheet-tool-handlers.js";

/**
 * edit_cells target resolution for workbooks that may live outside
 * artifacts/ (uploads/, any in-workspace path, or the chat working folder).
 * In-place edits are writes: the workspace root plus WRITE grants only —
 * a read-only grant is never editable. Returns a user-facing error on
 * violation; `checkpointPath` is the physical subject for the write plane.
 */
export function resolveSpreadsheetEditTarget(
  workspaceRoot: string,
  requestedPath: string,
  grants: readonly WorkspaceGrant[] = []
): { abs: string; rel: string; checkpointPath: string } | { error: string } {
  const raw = requestedPath.trim();
  if (!raw) return { error: "edit_cells needs the workbook `path`." };
  const ctx = { workspaceRoot, grants };
  let abs: string;
  try {
    abs = resolveGrantedWritePath(raw, ctx);
  } catch {
    return {
      error:
        "edit_cells: the workbook must be in the chat workspace or the working folder (read-only folders cannot be edited)."
    };
  }
  return {
    abs,
    rel: displayGrantedPath(abs, ctx),
    checkpointPath: checkpointSubjectPath(abs, workspaceRoot)
  };
}

/**
 * In-place cell edits on existing workbooks (including uploaded files the
 * spec-renderer never wrote): resolved against the whole workspace, not just
 * artifacts/, then handed to the deterministic cell editor.
 */
export async function editCellsResult(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: SpreadsheetToolDeps
): Promise<string> {
  const requestedEditPath =
    typeof args.path === "string" && args.path.trim()
      ? args.path.trim()
      : typeof args.file === "string" && args.file.trim()
        ? args.file.trim()
        : "";
  const target = resolveSpreadsheetEditTarget(workspaceRoot, requestedEditPath, deps.grants ?? []);
  if ("error" in target) {
    return JSON.stringify({ success: false, error: target.error });
  }
  const ops = coerceArray(args.cells ?? args.edits ?? args.patch);
  if (ops.length === 0) {
    return JSON.stringify({
      success: false,
      error:
        'edit_cells needs `cells`: [{ref: "B7", value: 42}, {ref: "D2", formula: "=SUM(B2:B9)"}] and the workbook `path`.'
    });
  }
  const sheetName =
    typeof args.sheet === "string" && args.sheet.trim() ? args.sheet.trim() : undefined;
  // One cell-edit plane: the cells become edit_document set ops (surgical, before → after).
  const { editDocument } = await import("../../office-edit/edit-document.js");
  const { editCellsAsDocumentOps } = await import("../../office-edit/edit-cells-alias.js");
  const outcome = await editDocument(target.abs, editCellsAsDocumentOps(ops, sheetName), {
    beforeWrite: (written) =>
      deps.checkpointManager?.recordBeforeWrite(
        written === target.abs ? target.checkpointPath : written
      )
  });
  if ("error" in outcome)
    return JSON.stringify({ success: false, error: outcome.error, path: target.rel });
  const outputRel =
    outcome.outputAbs === target.abs
      ? target.rel
      : path.join(path.dirname(target.rel), path.basename(outcome.outputAbs));
  const failureNote = outcome.failed.length
    ? ` ${outcome.failed.length} edit(s) failed: ${outcome.failed
        .slice(0, 6)
        .map((f) => f.reason)
        .join("; ")}.`
    : "";
  return JSON.stringify({
    success: outcome.written || outcome.failed.length === 0,
    path: outputRel,
    writtenPaths: outcome.written ? [outputRel] : [],
    format: "xlsx",
    mode: "edit_cells",
    status: !outcome.written ? "no-change" : outcome.failed.length ? "partial" : "ok",
    ...(outcome.written ? {} : { unchanged: true }),
    edits: outcome.changes,
    ...(outcome.failed.length ? { failed: outcome.failed } : {}),
    ...(outcome.note ? { note: outcome.note } : {}),
    ...(outcome.textLooksLikeFormula ? { textLooksLikeFormula: outcome.textLooksLikeFormula } : {}),
    message: `Edited ${outputRel}${sheetName ? ` (sheet "${sheetName}")` : ""}: ${outcome.changes.length} change(s).${failureNote} Check the before → after lines; mention the changed cells once, do not paste the workbook.`
  });
}
