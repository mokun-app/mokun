/**
 * Starting a chat: an ordinary one, an incognito one (chat mode, never saved)
 * or one the runtime binds to its own git worktree (code surface). The new chat
 * is focused at once with a provisional catalog row; the re-read replaces it.
 */

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  sessionCreated,
  sessionSelected,
  type SessionStoreState
} from "../application/session-store.js";
import { newChatParams } from "../domain/new-chat-target.js";
import {
  readCreatedSession,
  worktreeSessionParams,
  type CreatedSession
} from "../domain/session-worktree.js";
import { requestComposerFocus } from "../features/shell/composer-focus.js";
import { toastRefused } from "./command-toast.js";

export function useSessionCreation(
  chatStore: ChatStore,
  setSessions: Dispatch<SetStateAction<SessionStoreState>>,
  refreshSessions: () => Promise<void>,
  /** The Chat tab's project tree: a chat starts without a project unless a project row asks. */
  chatTree: boolean
): {
  createSession: (options?: { incognito?: boolean; chatProjectId?: string }) => Promise<void>;
  createWorktreeSession: (branchName: string) => Promise<string | null>;
} {
  const startSession = useCallback(
    async (
      params: object | undefined,
      incognito: boolean,
      projectId?: string
    ): Promise<CreatedSession | null> => {
      const outcome = await chatStore.command("createSession", params);
      if (outcome.kind === "refused") {
        toastRefused("sessions.errors.create", outcome);
        return null;
      }
      const created = readCreatedSession(outcome.result);
      if (!created) return null;
      chatStore.adoptCreatedSession(created.sessionId);
      // An incognito chat has no session record, so no provisional row either.
      setSessions((prev) =>
        incognito
          ? sessionSelected(prev, created.sessionId)
          : sessionCreated(prev, created.sessionId, projectId)
      );
      requestComposerFocus();
      await refreshSessions();
      return created;
    },
    [chatStore, setSessions, refreshSessions]
  );

  const createSession = useCallback(
    async (options?: { incognito?: boolean; chatProjectId?: string }): Promise<void> => {
      const params = newChatParams({ chatTree, ...options });
      await startSession(
        params,
        options?.incognito === true,
        params && "chatProjectId" in params ? params.chatProjectId : undefined
      );
    },
    [startSession, chatTree]
  );

  /** Resolves to why the worktree is missing when the chat came up without one, else null. */
  const createWorktreeSession = useCallback(
    async (branchName: string): Promise<string | null> =>
      (await startSession(worktreeSessionParams(branchName), false))?.worktreeError ?? null,
    [startSession]
  );

  return { createSession, createWorktreeSession };
}
