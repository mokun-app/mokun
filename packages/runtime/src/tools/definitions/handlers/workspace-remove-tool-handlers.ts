/**
 * workspace_delete / workspace_move — the checkpointed alternatives to
 * `shell_exec rm` and `shell_exec mv`.
 *
 * Targets resolve through the shared physical write-target resolver and are
 * validated as mutations (sandbox + protected targets: the workspace root,
 * its ancestors, and the checkpoint store under any spelling). The mutation
 * itself goes through the executor write plane (`deps.writes`), which makes
 * it reversible by RELOCATION — the object is renamed into the run's trash or
 * recorded as a move, at any size, never copied. That is what makes a
 * deletion undoable — a shell `rm` is not.
 */

import { lstatSync, readdirSync, type Stats } from "node:fs";

import { notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import {
  shouldRedirectChatDeliverablePath,
  suggestChatArtifactPath
} from "../../../workspace/chat-deliverable-path-policy.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";
import { isSamePath } from "../../../utils/path-identity.js";
import { toWorkspaceRelativePath } from "../../../workspace/workspace-path-resolve.js";
import type { HandlerWriteContext } from "./tool-write-context.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import { CheckpointRefusedError } from "./tool-write-context.js";
import {
  resolveValidatedWriteTarget,
  type WriteTargetContext
} from "../../artifact/write-target.js";
import { missingTargetError } from "../../tool-arg-targets.js";
import { unknownErrorMessage, noteSuppressedError } from "../../../utils/unknown-error.js";

const WORKSPACE_REMOVE_TOOL_NAMES = new Set(["workspace_delete", "workspace_move"]);

export interface WorkspaceRemoveToolDeps {
  workspaceRoot: string;
  /** Session whose read state records this change as its own. */
  sessionId?: string;
  /** Read-only reference folders — never a delete/move target. */
  readOnlyRoots?: string[];
  workingFolder?: string | null;
  /** Canonical grant list (wins over the legacy folder pair) — includes the project library. */
  grants?: readonly WorkspaceGrant[];
  /** Chat session marker: a move destination obeys the same deliverable scope as a create. */
  deliverableScope?: ChatDeliverableScope | null;
  /** Executor write plane: the only way a delete or move touches the file system. */
  writes: Pick<HandlerWriteContext, "remove" | "move" | "checkpointAvailable" | "uncoveredPaths">;
}

/** Subjects after the shared path-arg canonicalization (the effect registry reads the same). */
export function collectPaths(args: Record<string, unknown>): string[] {
  const canonical = canonicalizePathBearingArgs("workspace_delete", args);
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.trim()) out.push(value.trim());
  };
  push(canonical.path);
  if (Array.isArray(canonical.paths)) for (const entry of canonical.paths) push(entry);
  return [...new Set(out)];
}

function lstatOrNull(absPath: string): Stats | null {
  try {
    return lstatSync(absPath);
  } catch (error) {
    noteSuppressedError("workspace-remove-tool-handlers.lstatOrNull", error, "probe");
    return null;
  }
}

/** Honest coverage note — only claims undoability the plane actually secured. */
function checkpointNote(
  deps: WorkspaceRemoveToolDeps,
  subjects: Array<{ display: string; abs: string }>,
  verb: "Deletions are" | "This move is"
): Record<string, string> {
  if (subjects.length === 0) return {};
  const writes = deps.writes;
  if (!writes.checkpointAvailable) {
    return {
      note: `${verb} not checkpointed in this runtime — Restore checkpoint cannot undo them.`
    };
  }
  const uncovered = subjects.filter((subject) => writes.uncoveredPaths.has(subject.abs));
  if (uncovered.length > 0) {
    return {
      note: `Not checkpointed (outside the workspace): ${uncovered.map((s) => s.display).join(", ")} — Restore checkpoint cannot bring these back.`
    };
  }
  return { note: `${verb} checkpointed — Restore checkpoint puts these files back.` };
}

function errorMessage(error: unknown, fallback: string): string {
  return unknownErrorMessage(error, fallback);
}

async function handleDelete(
  args: Record<string, unknown>,
  deps: WorkspaceRemoveToolDeps,
  ctx: WriteTargetContext
): Promise<string> {
  const requested = collectPaths(args);
  if (requested.length === 0) {
    return JSON.stringify({ success: false, error: missingTargetError("workspace_delete") });
  }
  const recursive = args.recursive === true;
  const deleted: string[] = [];
  const done: Array<{ display: string; abs: string }> = [];
  const missing: string[] = [];
  const errors: Array<{ path: string; error: string }> = [];

  for (const rawPath of requested) {
    try {
      const target = resolveValidatedWriteTarget(rawPath, ctx, "entry");
      const info = lstatOrNull(target.absPath);
      if (!info) {
        missing.push(rawPath);
        continue;
      }
      if (info.isDirectory()) {
        const entries = readdirSync(target.absPath);
        if (entries.length > 0 && !recursive) {
          errors.push({
            path: rawPath,
            error: `directory is not empty (${entries.length} entries) — pass recursive=true to delete it and its contents`
          });
          continue;
        }
      }
      await deps.writes.remove(target.absPath, rawPath);
      deleted.push(target.path);
      done.push({ display: rawPath, abs: target.absPath });
      notifyWorkspaceAgentEdit(ctx.workspaceRoot, target.path, deps.sessionId ?? "");
    } catch (err) {
      errors.push({ path: rawPath, error: errorMessage(err, "delete failed") });
    }
  }

  return JSON.stringify({
    success: errors.length === 0 && deleted.length > 0,
    // Some deletes landed and some did not: structurally reported, so the
    // landed ones keep their fingerprints (model revert) and evidence.
    ...(errors.length > 0 && deleted.length > 0 ? { partial: true } : {}),
    deleted,
    ...(missing.length > 0 ? { not_found: missing } : {}),
    ...(errors.length > 0 ? { errors } : {}),
    ...checkpointNote(deps, done, "Deletions are")
  });
}

/**
 * Why a chat move destination is refused, or undefined when it may be used.
 * Same predicate as a create (`shouldRedirectChatDeliverablePath`); refused, not
 * remapped — a move the model named should not land somewhere else silently.
 * A deliverable moved from `artifacts/` to the chat root would leave the
 * chat's files, where the user sees it.
 */
function chatMoveOffScope(
  rawFrom: string,
  rawTo: string,
  deps: WorkspaceRemoveToolDeps
): string | undefined {
  const options = {
    deliverableScope: deps.deliverableScope,
    workspaceRoot: deps.workspaceRoot,
    workingFolder: deps.workingFolder ?? null
  };
  if (!shouldRedirectChatDeliverablePath(rawTo, options)) return undefined;
  const suggested = suggestChatArtifactPath(rawTo, deps.workspaceRoot);
  const stay =
    toWorkspaceRelativePath(rawFrom, deps.workspaceRoot) === suggested
      ? ` ${suggested} is already the right place — keep that path.`
      : ` Move it to ${suggested} instead.`;
  return `${rawTo} is outside artifacts/ — chat files stay under artifacts/, where the user sees them.${stay}`;
}

async function handleMove(
  args: Record<string, unknown>,
  deps: WorkspaceRemoveToolDeps,
  ctx: WriteTargetContext
): Promise<string> {
  const rawFrom = typeof args.from === "string" ? args.from.trim() : "";
  const rawTo = typeof args.to === "string" ? args.to.trim() : "";
  if (!rawFrom || !rawTo) {
    return JSON.stringify({ success: false, error: "workspace_move requires `from` and `to`" });
  }
  const offScope = chatMoveOffScope(rawFrom, rawTo, deps);
  if (offScope) return JSON.stringify({ success: false, error: offScope });
  try {
    const from = resolveValidatedWriteTarget(rawFrom, ctx, "entry");
    const to = resolveValidatedWriteTarget(rawTo, ctx, "entry");

    if (!lstatOrNull(from.absPath)) {
      return JSON.stringify({ success: false, error: `source not found: ${rawFrom}` });
    }
    // Identity, not spelling: on a case-insensitive volume `a.ts` → `A.ts` names
    // the same file, and "replacing" the destination would delete the source.
    if (isSamePath(from.absPath, to.absPath)) {
      return JSON.stringify({
        success: false,
        error: "source and destination are the same path (they may differ only in letter case)"
      });
    }
    if (lstatOrNull(to.absPath) && args.overwrite !== true) {
      return JSON.stringify({
        success: false,
        error: `destination already exists: ${rawTo} — pass overwrite=true to replace it`
      });
    }

    await deps.writes.move(from.absPath, to.absPath, { from: rawFrom, to: rawTo });

    notifyWorkspaceAgentEdit(ctx.workspaceRoot, from.path, deps.sessionId ?? "");
    notifyWorkspaceAgentEdit(ctx.workspaceRoot, to.path, deps.sessionId ?? "");

    return JSON.stringify({
      success: true,
      from: from.path,
      to: to.path,
      ...checkpointNote(
        deps,
        [
          { display: rawFrom, abs: from.absPath },
          { display: rawTo, abs: to.absPath }
        ],
        "This move is"
      )
    });
  } catch (err) {
    if (err instanceof CheckpointRefusedError) {
      return JSON.stringify({ success: false, error: err.message });
    }
    return JSON.stringify({ success: false, error: errorMessage(err, "move failed") });
  }
}

export async function handleWorkspaceRemoveTool(
  name: string,
  args: Record<string, unknown>,
  deps: WorkspaceRemoveToolDeps
): Promise<string | null> {
  if (!WORKSPACE_REMOVE_TOOL_NAMES.has(name)) return null;
  const ctx: WriteTargetContext = {
    workspaceRoot: deps.workspaceRoot,
    workingFolder: deps.workingFolder ?? null,
    ...(deps.grants ? { grants: deps.grants } : {})
  };
  return name === "workspace_delete" ? handleDelete(args, deps, ctx) : handleMove(args, deps, ctx);
}
