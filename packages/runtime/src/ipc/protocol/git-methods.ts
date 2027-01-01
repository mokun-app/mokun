import type { PullRequestCareOptions } from "../../agent/pull-request-care/pull-request-care.js";
import type { GitRevertResult } from "../../tools/git/git-revert.js";
import type { GitHistory, GitHistoryDetail } from "../workspace-git-history.js";
import type { GitCommitFiles, GitCommitResult } from "../workspace-git-commit.js";
import type { GitCommitHunks, GitCommitPart } from "../workspace-git-commit-parts.js";

/** The changes, commits and pull request of the folder a chat works in. */
export interface IpcGitMethods {
  /**
   * Working-tree changes (status + one patch per file). A full answer carries
   * `revision`, a fingerprint of the tree; sending it back as `ifRevisionNot`
   * turns a poll into `{unchanged:true, revision}` without patches when
   * nothing changed. Clients that omit it always get the full list.
   *
   * The result carries `repo`: false when the workspace is not inside a git
   * work tree (then `files` is empty and `revision` is ""), so clients need
   * not probe `.git` themselves.
   *
   * `sessionId` names the chat whose working copy is meant (a worktree chat has
   * its own); without it the project folder is. The discards take it alike.
   */
  loadWorkspaceGitChanges: {
    params: { ifRevisionNot?: string; sessionId?: string } | undefined;
    result: unknown;
  };
  /** What a commit can hold: every uncommitted file below the folder the chat works in (`ipc/workspace-git-commit.ts`). */
  loadGitCommitFiles: { params: undefined; result: GitCommitFiles };
  /** The hunks of one of them that is `divisible`, to choose from. */
  loadGitCommitHunks: { params: { path: string }; result: GitCommitHunks };
  /**
   * A commit message for these files, drafted by the chat's model. Commits
   * nothing. `reason` says why there is no draft (a turn is running, no model).
   */
  draftGitCommitMessage: {
    params: { paths: string[]; parts?: GitCommitPart[] };
    result: { success: true; message: string } | { success: false; reason: string };
  };
  /**
   * Commits exactly these files under this message, of a file in `parts` only the named hunks.
   * `identityMissing`: git knows no author.
   */
  commitGitFiles: {
    params: { paths: string[]; message: string; parts?: GitCommitPart[] };
    result: GitCommitResult;
  };
  /** The commits of the branch the chat works on, a page at a time (`ipc/workspace-git-history.ts`). */
  loadGitHistory: { params: { query?: string; skip?: number } | undefined; result: GitHistory };
  /** One of them with its files. `about` is the text a client attaches when the user asks about it. */
  loadGitHistoryCommit: { params: { id: string }; result: GitHistoryDetail };
  /** Takes a commit back in a new one; on any failure the working copy is as before. */
  revertGitCommit: {
    params: { id: string };
    result: GitRevertResult | { success: false; reason: "running"; error: string };
  };
  /**
   * Git strip actions (commit / push / PR / fix CI): the runtime words the
   * request and submits it to the chat like a typed message
   * (`ipc/git-strip-actions.ts`).
   */
  runGitStripAction: {
    params: { action: "commit" | "commit_push" | "create_pr" | "create_draft_pr" | "fix_ci" };
    result: { success: boolean; reason?: string };
  };
  /**
   * The chat looks after the pull request its git strip shows until it is merged or closed
   * (`agent/pull-request-care`); `options: null` ends that. The state is `gitStrip.care`.
   */
  setPullRequestCare: {
    params: { options: PullRequestCareOptions | null };
    result: { success: boolean; reason?: string };
  };
}
