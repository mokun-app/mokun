/**
 * `notebook_edit` — cell-addressed edits of a Jupyter notebook (.ipynb).
 *
 * Path resolution is the shared write-target resolver with the `edit` profile
 * (the same physical target the executor checkpointed via `TOOL_EFFECTS`), and
 * the write goes through the write plane's read-modify-write primitive — never
 * a direct file write.
 */

import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { applyNotebookEdits, coerceNotebookEdits } from "../../notebook/notebook-edit.js";
import {
  isNotebookPath,
  parseNotebook,
  serializeNotebook
} from "../../notebook/notebook-document.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";
import { transformWorkspaceFile } from "../../workspace-write/transform-file.js";
import { getWriteTools, notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { resolveWriteTarget } from "../../artifact/write-target.js";
import { resolveWriteSandboxRoots, type WorkspaceGrant } from "../../sandbox-roots.js";

export interface NotebookToolDeps {
  workspaceRoot: string;
  readOnlyRoots?: string[];
  workingFolder?: string | null;
  grants?: readonly WorkspaceGrant[];
  deliverableScope?: ChatDeliverableScope | null;
  sessionId?: string;
}

function failure(error: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ success: false, error, ...extra });
}

export async function handleNotebookTool(
  name: string,
  rawArgs: Record<string, unknown>,
  deps: NotebookToolDeps
): Promise<string | null> {
  if (name !== "notebook_edit") return null;
  const args = canonicalizePathBearingArgs(name, rawArgs);
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  if (!rawPath) return failure("notebook_edit requires path (the .ipynb file)");
  if (!isNotebookPath(rawPath)) {
    return failure(`notebook_edit edits .ipynb notebooks only (got ${rawPath})`);
  }
  const coerced = coerceNotebookEdits(args);
  if (!coerced.ok) return failure(coerced.error);

  const { workspaceRoot } = deps;
  // Same physical target the executor checkpointed (TOOL_EFFECTS targetProfile "edit").
  const target = resolveWriteTarget(rawPath, deps, "edit").path;
  const extraRoots = resolveWriteSandboxRoots(deps);
  const tracker = getWriteTools(workspaceRoot, extraRoots, deps.sessionId ?? "").tracker;

  const result = await transformWorkspaceFile({
    workspaceRoot,
    relativePath: target,
    extraRoots,
    ...(tracker ? { tracker } : {}),
    transform: (current) => {
      const parsed = parseNotebook(current);
      if (!parsed.ok) return { error: `${target}: ${parsed.error}` };
      const edited = applyNotebookEdits(parsed.notebook, coerced.ops);
      if (!edited.ok) {
        return {
          error:
            coerced.ops.length > 1
              ? `edit ${edited.failedEdit}: ${edited.error} (nothing was written)`
              : edited.error
        };
      }
      return {
        content: serializeNotebook(edited.notebook, parsed.format),
        value: { applied: edited.applied, cells: edited.notebook.cells.length }
      };
    }
  });
  if (!result.ok) return failure(result.error, { path: target });
  notifyWorkspaceAgentEdit(workspaceRoot, target, deps.sessionId ?? "");
  return JSON.stringify({
    success: true,
    path: target,
    applied: result.value.applied,
    cells: result.value.cells
  });
}
