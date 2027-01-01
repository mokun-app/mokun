/**
 * The operation a repository is in the middle of: git stopped it, at a conflict
 * or on purpose, and waits for it to be finished or called off.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";

export type GitOperationKind = "rebase" | "merge" | "cherry_pick" | "revert";

export interface GitUnfinishedOperation {
  kind: GitOperationKind;
  /** The branch a rebase moves: HEAD is detached for as long as it runs. */
  branch?: string;
  /** Files git still counts as conflicted; `git add` takes a file off the count. */
  conflicts: number;
}

/**
 * What git keeps in its folder while one runs. A rebase first: it stops on a
 * pick of its own, whose ref is there beside it.
 */
const STATE_FILES: ReadonlyArray<readonly [string, GitOperationKind]> = [
  ["rebase-merge", "rebase"],
  ["rebase-apply", "rebase"],
  ["MERGE_HEAD", "merge"],
  ["CHERRY_PICK_HEAD", "cherry_pick"],
  ["REVERT_HEAD", "revert"]
];

async function rebasedBranch(stateFolder: string): Promise<string | undefined> {
  try {
    const head = (await readFile(path.join(stateFolder, "head-name"), "utf8")).trim();
    return head.startsWith("refs/heads/") ? head.slice("refs/heads/".length) : undefined;
  } catch (error) {
    noteSuppressedError("git-unfinished.rebasedBranch", error, "probe");
    return undefined;
  }
}

/**
 * @param run a git call in `root`, null when it fails.
 */
export async function unfinishedGitOperation(
  root: string,
  run: (args: string[]) => Promise<string | null>
): Promise<GitUnfinishedOperation | undefined> {
  // A linked worktree keeps these files in a folder of its own.
  const gitDir = (await run(["rev-parse", "--git-dir"]))?.trim();
  if (!gitDir) return undefined;
  const at = (name: string) => path.resolve(root, gitDir, name);
  const found = STATE_FILES.find(([name]) => existsSync(at(name)));
  if (!found) return undefined;
  const [name, kind] = found;
  const branch = kind === "rebase" ? await rebasedBranch(at(name)) : undefined;
  const unmerged = (await run(["diff", "--name-only", "--diff-filter=U", "-z"])) ?? "";
  return {
    kind,
    ...(branch ? { branch } : {}),
    conflicts: new Set(unmerged.split("\0").filter(Boolean)).size
  };
}
