import path from "node:path";
import {
  listSessions,
  noteSuppressedError,
  releaseWorkspaceReadState,
  removeSessionTaskState,
  deleteChatSessionData
} from "@mokun/runtime";

import { existingAgentRunHub } from "./agent-runs/agent-run-hub.js";
import {
  deletedChatProjectIds,
  isOrphanProjectRoot,
  projectFolderIdOfRoot
} from "./chat-project-index.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** The stored chat's records and trees, with the runtime state that went with it. */
export async function deleteStoredChat(
  ctx: GuiRuntimeContext,
  id: string
): Promise<{ ok: boolean; error?: Error }> {
  const outcome = await deleteChatSessionData({
    id,
    configDir: ctx.configDir,
    sessionsDir: ctx.sessionsDir,
    assertCanDelete: () => {},
    onCommit: () => {
      ctx.disposeSession(id);
      // A run chat that is gone cannot finish: its record settles with it.
      existingAgentRunHub(ctx)?.ledger.settleChatRemoved(id, "deleted");
    }
  });
  if (!outcome.ok) return outcome;
  ctx.unsavedSessions.forget(id);
  releaseWorkspaceReadState(id);
  // Records without a stored root ran in this process's workspace.
  removeSessionTaskState(ctx.workspaceRoot, id);
  return outcome;
}

/**
 * Purge the chats stored under project folders that no project owns and the
 * index records as deleted (`root` limits it to one folder). A live chat is
 * never touched, and a chat of an unrecorded project is left alone: it lists
 * as a chat without a project. Returns the removed chat ids.
 */
export async function purgeOrphanProjectChats(
  ctx: GuiRuntimeContext,
  root?: string
): Promise<string[]> {
  const deleted = deletedChatProjectIds(ctx.configDir);
  if (deleted.size === 0) return [];
  const verdicts = new Map<string, boolean>();
  const isPurgeable = (workspaceRoot: string): boolean => {
    const known = verdicts.get(workspaceRoot);
    if (known !== undefined) return known;
    const id = projectFolderIdOfRoot(ctx.configDir, workspaceRoot);
    const verdict =
      id !== null && deleted.has(id) && isOrphanProjectRoot(ctx.configDir, workspaceRoot);
    verdicts.set(workspaceRoot, verdict);
    return verdict;
  };
  const removed: string[] = [];
  for (const meta of listSessions()) {
    if (!meta.workspaceRoot || ctx.sessionHost.get(meta.id)) continue;
    if (root !== undefined && path.resolve(meta.workspaceRoot) !== root) continue;
    if (!isPurgeable(meta.workspaceRoot)) continue;
    if ((await deleteStoredChat(ctx, meta.id)).ok) removed.push(meta.id);
  }
  return removed;
}

/** Start the sweep of leftover chats at boot; a failure leaves them for the next one. */
export function startOrphanChatPurge(ctx: GuiRuntimeContext): void {
  if (!ctx.isChatMode) return;
  void purgeOrphanProjectChats(ctx).catch((error: unknown) => {
    noteSuppressedError("orphan-project-chats.purge", error, "best-effort");
  });
}
