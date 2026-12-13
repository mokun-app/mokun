/**
 * The runtime request behind a chat row's "Discard worktree": the runtime
 * removes the folder, stops its dev servers and unbinds the chat, then the
 * catalog is re-read so the row drops its branch. The answer is read by
 * `domain/session-worktree.ts`; the confirms are `features/sessions`.
 */

import { useCallback } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  discardParams,
  readDiscardOutcome,
  refusedOutcome,
  type DiscardOptions,
  type DiscardOutcome
} from "../domain/session-worktree.js";

export function useSessionWorktreeCommands(
  chatStore: ChatStore,
  refreshSessions: () => Promise<void>
): {
  discardSessionWorktree: (sessionId: string, options: DiscardOptions) => Promise<DiscardOutcome>;
} {
  const discardSessionWorktree = useCallback(
    async (sessionId: string, options: DiscardOptions): Promise<DiscardOutcome> => {
      const outcome = await chatStore.executeRaw(
        "discardSessionWorktree",
        discardParams(sessionId, options)
      );
      const read =
        outcome.kind === "ok"
          ? readDiscardOutcome(outcome.result)
          : refusedOutcome(outcome.message);
      if (read.kind !== "needsForce") await refreshSessions();
      return read;
    },
    [chatStore, refreshSessions]
  );
  return { discardSessionWorktree };
}
