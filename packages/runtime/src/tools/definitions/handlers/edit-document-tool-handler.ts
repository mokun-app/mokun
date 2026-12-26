/**
 * Dispatch `edit_document`: resolve the
 * file through the WRITE grants (the working folder, the chat store), checkpoint
 * before writing, apply the ops, report before → after per op.
 */

import { existsSync } from "node:fs";

import { formatIgnoredWarning } from "../../office-dropped.js";
import { editDocument } from "../../office-edit/edit-document.js";
import { editOpSignatureHint } from "../../office-edit/edit-op-signatures.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  resolveGrantedWritePath,
  tryResolveGrantedReadPath,
  type GrantPathContext,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

export interface EditDocumentDeps {
  workspaceRoot: string;
  grants?: readonly WorkspaceGrant[];
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
}

export async function handleEditDocumentTool(
  name: string,
  args: Record<string, unknown>,
  deps: EditDocumentDeps
): Promise<string | null> {
  if (name !== "edit_document") return null;
  const requested =
    typeof args.path === "string"
      ? args.path.trim()
      : typeof args.file === "string"
        ? args.file.trim()
        : "";
  if (!requested)
    return JSON.stringify({
      success: false,
      error: "edit_document needs path (the file to edit)."
    });
  const ctx: GrantPathContext = { workspaceRoot: deps.workspaceRoot, grants: deps.grants ?? [] };
  let abs: string;
  try {
    abs = resolveGrantedWritePath(requested, ctx);
  } catch {
    return JSON.stringify({
      success: false,
      error: `edit_document: ${requested} is not writable — edit files in the working folder or this chat's files (read-only folders cannot be changed).`
    });
  }
  if (!existsSync(abs))
    return JSON.stringify({ success: false, error: `edit_document: file not found: ${requested}` });
  try {
    const outcome = await editDocument(abs, args.ops ?? args.operations ?? args.edits, {
      beforeWrite: (target) =>
        deps.checkpointManager?.recordBeforeWrite(
          checkpointSubjectPath(target, deps.workspaceRoot)
        ),
      resolveInput: (ref) => tryResolveGrantedReadPath(ref, ctx, { mustExist: true }),
      requestedPath: requested
    });
    if ("error" in outcome) return JSON.stringify({ success: false, error: outcome.error });
    const shown = displayGrantedPath(outcome.outputAbs, ctx);
    const extra = (outcome.extraOutputs ?? []).map((file) => displayGrantedPath(file, ctx));
    const wrote = outcome.written || extra.length > 0;
    const status = !wrote ? "no-change" : outcome.failed.length ? "partial" : "ok";
    const ignoredWarning = formatIgnoredWarning(outcome.ignored ?? [], {
      unit: "op",
      hint: "The rest of each op was applied; an op takes only its own fields."
    });
    const notes = [ignoredWarning, outcome.note].filter(Boolean).join(" ");
    return JSON.stringify({
      success: wrote || outcome.failed.length === 0,
      status,
      ...(wrote ? {} : { unchanged: true }),
      path: shown,
      kind: outcome.kind,
      changes: outcome.changes,
      ...(outcome.failed.length
        ? {
            failed: outcome.failed.map((failure) => ({
              ...failure,
              signature: editOpSignatureHint(outcome.kind, failure.op)
            }))
          }
        : {}),
      ...(outcome.ignored?.length ? { ignored: outcome.ignored } : {}),
      ...(outcome.note ? { note: outcome.note } : {}),
      ...(outcome.textLooksLikeFormula
        ? { textLooksLikeFormula: outcome.textLooksLikeFormula }
        : {}),
      writtenPaths: [...(outcome.written ? [shown] : []), ...extra],
      message: wrote
        ? `${outcome.written ? "Edited" : "Read"} ${shown}: ${outcome.changes.length} change(s)${outcome.failed.length ? `, ${outcome.failed.length} op(s) not applied (see failed)` : ""}.${notes ? ` ${notes}` : ""} Check the before → after lines against what the user asked.`
        : `Nothing was changed in ${shown}.${outcome.failed.length ? " Every op failed — see failed[].reason." : ""}${notes ? ` ${notes}` : ""}`
    });
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: `edit_document failed: ${unknownErrorMessage(error)}`
    });
  }
}
