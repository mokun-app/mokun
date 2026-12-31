/** The changes column's commits, asked of the displayed chat's working copy. */

import type { ChatStore } from "../application/chat-store.js";
import {
  readHistoryDetail,
  readHistoryPage,
  readUndo,
  type GitHistoryPort
} from "../application/git-history.js";

export function createGitHistoryPort(chatStore: Pick<ChatStore, "executeRaw">): GitHistoryPort {
  const ask = async (method: string, params: unknown): Promise<unknown> => {
    const outcome = await chatStore.executeRaw(method, params);
    return outcome.kind === "ok" ? outcome.result : null;
  };
  return {
    page: async (query, skip) =>
      readHistoryPage(await ask("loadGitHistory", { ...(query ? { query } : {}), skip })),
    commit: async (id) => readHistoryDetail(await ask("loadGitHistoryCommit", { id })),
    undo: async (id) => readUndo(await ask("revertGitCommit", { id }))
  };
}
