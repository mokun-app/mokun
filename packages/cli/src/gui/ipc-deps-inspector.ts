import {
  discardWorkspaceGitFile,
  discardWorkspaceGitHunk,
  loadWorkspaceGitChanges,
  type IpcServerDeps
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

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
    loadWorkspaceGitChanges: (ifRevisionNot) =>
      loadWorkspaceGitChanges(ctx.workspaceRoot, ifRevisionNot),
    discardWorkspaceGitFile: (filePath, isUntracked) =>
      discardWorkspaceGitFile(ctx.workspaceRoot, filePath, isUntracked),
    discardWorkspaceGitHunk: (filePath, patchBody) =>
      discardWorkspaceGitHunk(ctx.workspaceRoot, filePath, patchBody)
  };
}
