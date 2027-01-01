/**
 * The runtime requests of a chat's own worktree: start one before the first
 * message, read what a merge would bring, merge, and discard. Each names its
 * chat. The catalog is re-read once the binding may have changed, so the
 * sidebar row follows. Answers are read by `domain/session-worktree.ts`; the
 * confirms are `features/sessions` and `features/inspector`.
 */

import { useCallback, useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  discardParams,
  mergeParams,
  readDiscardOutcome,
  readMergeOutcome,
  readStartWorktree,
  readWorktreeSummary,
  refusedOutcome,
  type DiscardOptions,
  type DiscardOutcome,
  type MergeOutcome,
  type StartWorktreeOutcome,
  type WorktreeSummaryOutcome
} from "../domain/session-worktree.js";
import type { GitHistoryPort } from "../application/git-history.js";
import { createGitHistoryPort } from "./git-history-port.js";
import { createGitCommitPort } from "./git-strip-port.js";

export interface SessionWorktreeCommands {
  /** The commits of the focused chat's branch. */
  gitHistory: GitHistoryPort;
  /** Gives a chat without messages a worktree of its own. */
  startSessionWorktree: (sessionId: string, branchName: string) => Promise<StartWorktreeOutcome>;
  loadSessionWorktree: (sessionId: string) => Promise<WorktreeSummaryOutcome>;
  /** `message` commits what is still uncommitted first. */
  mergeSessionWorktree: (sessionId: string, message?: string) => Promise<MergeOutcome>;
  /** The commit message the model writes for these paths of the focused chat; null when it cannot. */
  draftWorktreeCommit: (paths: readonly string[]) => Promise<string | null>;
  /** Remove a chat's own worktree; the chat continues in the project folder. */
  discardSessionWorktree: (sessionId: string, options: DiscardOptions) => Promise<DiscardOutcome>;
}

export function useSessionWorktreeCommands(
  chatStore: ChatStore,
  refreshSessions: () => Promise<void>
): SessionWorktreeCommands {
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

  const startSessionWorktree = useCallback(
    async (sessionId: string, branchName: string): Promise<StartWorktreeOutcome> => {
      const branch = branchName.trim();
      const outcome = await chatStore.executeRaw("startSessionWorktree", {
        sessionId,
        ...(branch ? { branchName: branch } : {})
      });
      if (outcome.kind !== "ok") return { ok: false, reason: outcome.message };
      const read = readStartWorktree(outcome.result);
      if (read.ok) await refreshSessions();
      return read;
    },
    [chatStore, refreshSessions]
  );

  const loadSessionWorktree = useCallback(
    async (sessionId: string): Promise<WorktreeSummaryOutcome> => {
      const outcome = await chatStore.executeRaw("loadSessionWorktree", { sessionId });
      return outcome.kind === "ok"
        ? readWorktreeSummary(outcome.result)
        : { ok: false, reason: outcome.message };
    },
    [chatStore]
  );

  const mergeSessionWorktree = useCallback(
    async (sessionId: string, message?: string): Promise<MergeOutcome> => {
      const outcome = await chatStore.executeRaw(
        "mergeSessionWorktree",
        mergeParams(sessionId, message)
      );
      if (outcome.kind !== "ok") {
        return { kind: "refused", code: "transport", message: outcome.message, files: [] };
      }
      const read = readMergeOutcome(outcome.result);
      if (read.kind === "merged") await refreshSessions();
      return read;
    },
    [chatStore, refreshSessions]
  );

  const draftWorktreeCommit = useCallback(
    (paths: readonly string[]) => createGitCommitPort(chatStore).draft({ paths, parts: [] }),
    [chatStore]
  );

  const gitHistory = useMemo(() => createGitHistoryPort(chatStore), [chatStore]);

  return {
    gitHistory,
    startSessionWorktree,
    loadSessionWorktree,
    mergeSessionWorktree,
    draftWorktreeCommit,
    discardSessionWorktree
  };
}
