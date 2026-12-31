/** The git strip's and its commit card's calls to the runtime; every one is about the displayed chat's workspace. */

import { selectGenerating, type ChatStore, type ChatStoreView } from "../application/chat-store.js";
import type { GitStripAction } from "../domain/git-strip.js";
import { isRecord } from "../domain/is-record.js";
import type { GitCommitFile, GitCommitPort } from "../features/chat/use-git-commit.js";
import type { GitStripPort } from "../features/chat/GitStrip.js";
import { uiText } from "../i18n/ui-text.js";
import { worktreeMergePort, type WorktreeMergeCommands } from "./worktree-merge-port.js";
import { call, openWebUrl } from "./workbench-actions.js";

function readFile(raw: unknown): GitCommitFile[] {
  if (!isRecord(raw) || typeof raw.path !== "string") return [];
  const { path, change, insertions, deletions, included } = raw;
  if (change !== "added" && change !== "modified" && change !== "deleted") return [];
  return [
    {
      path,
      change,
      insertions: typeof insertions === "number" ? insertions : 0,
      deletions: typeof deletions === "number" ? deletions : 0,
      included: included === true,
      ...(raw.sensitive === true ? { sensitive: true } : {}),
      ...(raw.otherChanges === true ? { otherChanges: true } : {})
    }
  ];
}

export function createGitCommitPort(chatStore: Pick<ChatStore, "executeRaw">): GitCommitPort {
  const ask = async (method: string, params?: unknown): Promise<Record<string, unknown>> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") return { error: outcome.message };
    return isRecord(outcome.result) ? outcome.result : {};
  };
  const errorOf = (result: Record<string, unknown>, fallback: string): string =>
    typeof result.error === "string" && result.error ? result.error : fallback;
  return {
    files: async () => {
      const result = await ask("loadGitCommitFiles");
      return result.success === true && Array.isArray(result.files)
        ? { files: result.files.flatMap(readFile) }
        : { reason: errorOf(result, uiText("changesReview.readFailed")) };
    },
    draft: async (paths) => {
      const { message } = await ask("draftGitCommitMessage", { paths });
      return typeof message === "string" ? message : null;
    },
    commit: async (paths, message) => {
      const result = await ask("commitGitFiles", { paths, message });
      if (result.success === true) return { ok: true };
      return {
        ok: false,
        reason: errorOf(result, uiText("changesReview.commitFailed")),
        identityMissing: result.identityMissing === true
      };
    }
  };
}

/** `view` is the displayed chat's; only one that works in its own worktree can be merged. */
export function createGitStripPort(
  chatStore: Pick<ChatStore, "executeRaw">,
  view: ChatStoreView,
  commands: WorktreeMergeCommands
): GitStripPort {
  const own = view.stream.workingCopyRoot !== null;
  return {
    ...(own
      ? { worktree: { running: selectGenerating(view), merge: worktreeMergePort(commands) } }
      : {}),
    run: (action: GitStripAction) =>
      call(chatStore, "runGitStripAction", { action }, uiText("app.errors.actionNotStarted")),
    openUrl: openWebUrl,
    setCare: (options) =>
      call(chatStore, "setPullRequestCare", { options }, uiText("chat.git.actionFailed")),
    commit: createGitCommitPort(chatStore)
  };
}
