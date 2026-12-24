import type {
  DiscardKeptWorktreeResult,
  KeptWorktree
} from "../../agent/sub-agent/sub-agent-kept-worktrees.js";

export interface IpcKeptWorktreeMethods {
  // Sub-agent worktrees that stay on disk (`agent/sub-agent/sub-agent-kept-worktrees.ts`):
  // a merge left something out, so the user decides. Host only (not companion):
  // the calls name folders of this machine and erase work.
  /**
   * The kept worktrees of the served project and every known project, newest
   * first. `sizeBytes` is a lower bound when `sizeComplete` is false.
   */
  listKeptWorktrees: {
    params: undefined;
    result: { success: boolean; worktrees?: KeptWorktree[]; error?: string };
  };
  /**
   * Erase one kept worktree with its git registration and branch. `id` comes
   * from the list; no path is accepted. `code`: `running` (a sub-agent works in
   * it) or `not_kept`. Already gone is `success` with `alreadyGone`.
   */
  discardKeptWorktree: {
    params: { id: string };
    result: {
      success: boolean;
      alreadyGone?: boolean;
      code?: Extract<DiscardKeptWorktreeResult, { success: false }>["code"];
      error?: string;
    };
  };
}
