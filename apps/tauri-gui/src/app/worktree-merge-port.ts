/** The merge of a chat's worktree, as the branch row and the git strip both start it. */

import type { WorktreeMergePort } from "../features/sessions/use-worktree-merge.js";
import type { AppCommands } from "./use-app-commands.js";

export type WorktreeMergeCommands = Pick<
  AppCommands,
  "loadSessionWorktree" | "mergeSessionWorktree" | "draftWorktreeCommit" | "sendDirect"
>;

export function worktreeMergePort(commands: WorktreeMergeCommands): WorktreeMergePort {
  return {
    load: commands.loadSessionWorktree,
    merge: commands.mergeSessionWorktree,
    draft: commands.draftWorktreeCommit,
    combine: async (text) => {
      const sent = await commands.sendDirect(text);
      return sent.ok ? null : (sent.reason ?? null);
    }
  };
}
