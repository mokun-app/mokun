/**
 * Session catalog commands: the listed sessions with their focus sync,
 * debounced transcript search, and the create / select / rename / file /
 * delete / fork actions. Every mutation goes through `ChatStore` and then
 * re-reads the runtime catalog.
 */

import { requestComposerFocus } from "../features/shell/composer-focus.js";
import { useCallback } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import {
  sessionDeleted,
  sessionFiled,
  sessionMoved,
  sessionSelected
} from "../application/session-store.js";
import { handBackDraft } from "../application/composer-drafts.js";
import { isRecord } from "../domain/is-record.js";
import { showToast } from "../application/toast-store.js";
import { uiText } from "../i18n/ui-text.js";
import {
  moveSessionParams,
  readSessionMoveOutcome,
  type SessionMoveOutcome
} from "../application/session-move.js";
import { toastRefused } from "./command-toast.js";
import { useSessionCatalogs } from "./use-session-catalogs.js";
import { useSessionCreation } from "./use-session-creation.js";

/** The text of the message a fork begins at goes into its composer; that message's files do not come along. */
async function forkChat(chatStore: ChatStore, messageId: string): Promise<boolean> {
  const outcome = await chatStore.executeRaw("forkSession", { messageId });
  if (outcome.kind !== "ok") return false;
  const fork = isRecord(outcome.result) ? outcome.result : {};
  if (typeof fork.sessionId === "string" && typeof fork.draft === "string") {
    handBackDraft(fork.sessionId, fork.draft);
  }
  if (typeof fork.filesLeftOut === "number") {
    showToast(uiText("sessions.forkFilesLeftOut"), { isError: false });
  }
  return true;
}

/** Create / select / rename / file / delete / fork / move over the catalogs of `useSessionCatalogs`. */
export function useSessionCommands(chatStore: ChatStore, view: ShellChatView, chatTree: boolean) {
  const { sessions, setSessions, refreshSessions } = useSessionCatalogs(chatStore, view, chatTree);

  // A running chat keeps running in the background, so selection is never refused.
  const selectSession = useCallback(
    async (id: string): Promise<void> => {
      if (await chatStore.execute("switchSession", { id })) {
        setSessions((prev) => sessionSelected(prev, id));
        requestComposerFocus();
        await refreshSessions();
      }
    },
    [chatStore, refreshSessions]
  );

  const { createSession, createStartSession } = useSessionCreation(
    chatStore,
    setSessions,
    refreshSessions,
    chatTree
  );

  /** Resolves to the refusal's words, or what moved; the caller words the success. */
  const moveSession = useCallback(
    async (
      sessionId: string,
      projectId: string,
      copyMemories: boolean
    ): Promise<SessionMoveOutcome> => {
      const outcome = readSessionMoveOutcome(
        await chatStore.executeRaw(
          "moveSessionToProject",
          moveSessionParams(sessionId, projectId, copyMemories)
        )
      );
      if (outcome.kind === "moved") {
        setSessions((prev) => sessionMoved(prev, sessionId, outcome.result));
        await refreshSessions();
      }
      return outcome;
    },
    [chatStore, refreshSessions, setSessions]
  );

  const renameSession = useCallback(
    async (id: string, title: string): Promise<void> => {
      const outcome = await chatStore.command("renameSession", { id, title });
      if (outcome.kind === "refused") {
        // The runtime names why in a stable code; the client words it.
        if (outcome.reason === "empty_title") return;
        if (outcome.reason === "no_saved_chat") {
          showToast(uiText("sessions.errors.renameUnsaved"), { isError: true });
        } else toastRefused("sessions.errors.rename", outcome);
        return;
      }
      await refreshSessions();
    },
    [chatStore, refreshSessions]
  );

  const fileSession = useCallback(
    async (id: string, change: { archived: boolean } | { pinned: boolean }): Promise<boolean> => {
      const method = "archived" in change ? "setSessionArchived" : "setSessionPinned";
      const outcome = await chatStore.command(method, { id, ...change });
      if (outcome.kind === "refused") {
        toastRefused("sessions.errors.update", outcome);
        return false;
      }
      setSessions((prev) => sessionFiled(prev, id, change));
      await refreshSessions();
      return true;
    },
    [chatStore, refreshSessions]
  );
  const setSessionArchived = useCallback(
    (id: string, archived: boolean) => fileSession(id, { archived }),
    [fileSession]
  );
  const setSessionPinned = useCallback(
    (id: string, pinned: boolean) => fileSession(id, { pinned }),
    [fileSession]
  );

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      const outcome = await chatStore.command("deleteSession", { id });
      if (outcome.kind === "refused") {
        toastRefused("sessions.errors.delete", outcome);
        return;
      }
      setSessions((prev) => sessionDeleted(prev, id));
      await refreshSessions();
    },
    [chatStore, refreshSessions]
  );

  const forkSession = useCallback(
    async (messageId: string): Promise<void> => {
      if (await forkChat(chatStore, messageId)) await refreshSessions();
    },
    [chatStore, refreshSessions]
  );

  return {
    sessions,
    refreshSessions,
    selectSession,
    createSession,
    createStartSession,
    renameSession,
    deleteSession,
    setSessionArchived,
    setSessionPinned,
    forkSession,
    moveSession
  };
}
