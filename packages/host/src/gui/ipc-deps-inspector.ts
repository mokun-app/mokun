import path from "node:path";
import {
  discardWorkspaceGitFile,
  discardWorkspaceGitHunk,
  loadWorkspaceGitChanges,
  type IpcServerDeps
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { chatProjectRootOfSession, getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";

/**
 * The working copy a chat of this code project changes: its worktree, else the project folder.
 * Without a chat, or for one of another project, the project folder.
 */
export function workingCopyRootOf(ctx: GuiRuntimeContext, sessionId?: string): string {
  if (!sessionId || ctx.isChatMode) return ctx.workspaceRoot;
  const project = chatProjectRootOfSession(ctx, sessionId);
  if (path.resolve(project) !== path.resolve(ctx.workspaceRoot)) return ctx.workspaceRoot;
  return getEffectiveWorkspaceRoot(ctx, { sessionId, workspaceOverride: null });
}

/** The inspector's working-tree git actions. */
export function inspectorIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    "loadWorkspaceGitChanges" | "discardWorkspaceGitFile" | "discardWorkspaceGitHunk"
  >
> {
  return {
    loadWorkspaceGitChanges: (ifRevisionNot, sessionId) =>
      loadWorkspaceGitChanges(workingCopyRootOf(ctx, sessionId), ifRevisionNot),
    discardWorkspaceGitFile: (filePath, isUntracked, sessionId) =>
      discardWorkspaceGitFile(workingCopyRootOf(ctx, sessionId), filePath, isUntracked),
    discardWorkspaceGitHunk: (filePath, patchBody, sessionId) =>
      discardWorkspaceGitHunk(workingCopyRootOf(ctx, sessionId), filePath, patchBody)
  };
}
