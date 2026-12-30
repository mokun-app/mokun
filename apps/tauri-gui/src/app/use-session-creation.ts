/**
 * Starting a chat: an ordinary one, an incognito one (chat mode, never saved)
 * or, from a start screen, one the runtime binds to its own git worktree. The new chat
 * is focused at once with a provisional catalog row; the re-read replaces it.
 * A refusal is a toast here; a start screen's chat rejects instead and shows it itself.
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
  type CreatedSession,
  type WorktreePick
} from "../domain/session-worktree.js";
import { requestComposerFocus } from "../features/shell/composer-focus.js";
import { uiText } from "../i18n/ui-text.js";
import { toastRefused } from "./command-toast.js";

type Refused = Parameters<typeof toastRefused>[1];

export interface StartSessionOptions {
  chatProjectId?: string | undefined;
  /** Bind the chat to a git worktree of its own. */
  worktree?: WorktreePick | undefined;
}

export function useSessionCreation(
  chatStore: ChatStore,
  setSessions: Dispatch<SetStateAction<SessionStoreState>>,
  refreshSessions: () => Promise<void>,
  /** The Chat tab's project tree: a chat starts without a project unless a project row asks. */
  chatTree: boolean
): {
  createSession: (options?: { incognito?: boolean; chatProjectId?: string }) => Promise<void>;
  createStartSession: (options?: StartSessionOptions) => Promise<CreatedSession>;
} {
  const startSession = useCallback(
    async (
      params: object | undefined,
      incognito: boolean,
      projectId?: string,
      onRefused: (refused: Refused) => void = (refused) =>
        toastRefused("sessions.errors.create", refused)
    ): Promise<CreatedSession | null> => {
      const outcome = await chatStore.command("createSession", params);
      if (outcome.kind === "refused") {
        onRefused(outcome);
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

  const createStartSession = useCallback(
    async (options: StartSessionOptions = {}): Promise<CreatedSession> => {
      const { worktree, ...chat } = options;
      const picked = newChatParams({ chatTree, ...chat });
      const params = worktree
        ? { ...picked, ...worktreeSessionParams(worktree.branchName) }
        : picked;
      const created = await startSession(
        params,
        false,
        picked && "chatProjectId" in picked ? picked.chatProjectId : undefined,
        (refused) => {
          const reason = refused.reason || uiText("app.domain.unknownError");
          throw new Error(uiText("sessions.errors.create", { reason }));
        }
      );
      if (!created) {
        const reason = uiText("app.domain.unknownError");
        throw new Error(uiText("sessions.errors.create", { reason }));
      }
      return created;
    },
    [startSession, chatTree]
  );

  return { createSession, createStartSession };
}
