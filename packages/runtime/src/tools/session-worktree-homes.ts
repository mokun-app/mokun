/**
 * Where the checkouts of a project's sessions lie, and what they are called.
 *
 * The checkout lies in Mokun's data folder, never in the project: test runners,
 * compilers and linters scan whatever sits there, so a copy of the project
 * inside it gets run along with it. Not in the project's state directory
 * either: no file tool may write there, and deleting the project's state
 * would take unmerged work with it.
 */

import path from "node:path";
import { followedRoot, projectStateId, rootIdentity } from "../project-state/project-state-dir.js";
import { mokunConfigDir } from "../utils/config-dir.js";

const shortSessionId = (sessionId: string): string =>
  sessionId.replace(/-/g, "").slice(0, 8) || "session";

/** `<data folder>/worktrees/<project name>-<id>`: the checkouts of one project's sessions. */
export function sessionWorktreesDir(repoRoot: string, configDir = mokunConfigDir()): string {
  const name = path.basename(followedRoot(repoRoot)) || "project";
  const id = projectStateId(rootIdentity(repoRoot)).slice(0, 8);
  return path.join(configDir, "worktrees", `${name}-${id}`);
}

/** The folders that may hold a project's session checkouts: today's, and the one inside the project older sessions are bound to. */
export function sessionWorktreeHomes(repoRoot: string, configDir = mokunConfigDir()): string[] {
  return [
    sessionWorktreesDir(repoRoot, configDir),
    path.join(path.resolve(repoRoot), ".mokun", "worktrees")
  ];
}

/** The branch a checkout gets when the user names none. */
export function defaultWorktreeBranch(sessionId: string): string {
  return `mokun/session-${shortSessionId(sessionId)}`;
}

/** The local branch of a run's checkout of a pull request: the pull request's own may be checked out by the user. */
export function pullRequestWorktreeBranch(sessionId: string, pullRequest: number): string {
  return `mokun/pr-${pullRequest}-${shortSessionId(sessionId)}`;
}

/** Folder name of a session's checkout inside its home. */
export function sessionWorktreeName(sessionId: string): string {
  return `mokun-${shortSessionId(sessionId)}`;
}
