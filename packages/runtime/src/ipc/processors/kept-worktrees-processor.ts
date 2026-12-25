import {
  discardKeptWorktree,
  listKeptWorktrees
} from "../../agent/sub-agent/sub-agent-kept-worktrees.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";

/** The served project and every known one; never a path from the client. */
function roots(deps: Pick<IpcServerDeps, "listProjects" | "workspaceRoot">): string[] {
  const projects = deps.listProjects?.() ?? [];
  return [deps.workspaceRoot, ...projects.map((project) => project.workspaceRoot)];
}

/** Kept sub-agent worktrees: list and discard. Host only. */
export async function handleKeptWorktreesAction(
  context: { deps: IpcServerDeps },
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (method !== "listKeptWorktrees" && method !== "discardKeptWorktree") {
    return { handled: false };
  }
  try {
    if (method === "listKeptWorktrees") {
      const worktrees = await listKeptWorktrees(roots(context.deps));
      return { handled: true, result: { success: true, worktrees } };
    }
    const { id } = (params ?? {}) as { id?: unknown };
    const result = await discardKeptWorktree(roots(context.deps), typeof id === "string" ? id : "");
    return { handled: true, result };
  } catch (error) {
    return {
      handled: true,
      result: { success: false, error: unknownErrorMessage(error, `${method} failed`) }
    };
  }
}
