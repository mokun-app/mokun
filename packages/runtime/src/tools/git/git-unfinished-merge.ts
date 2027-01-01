/**
 * A commit that finishes a merge: git takes it only whole, and `git add` marks a
 * conflict as resolved whatever the file says. Both are checked before anything is staged.
 */

import { gitDeadline } from "../../platform/learned-exec.js";
import { gitRead } from "./git-read.js";
import { refTip } from "./git-failure.js";

/** With one of these there, git refuses a commit of named paths. */
const ONE_COMMIT_REFS = ["MERGE_HEAD", "CHERRY_PICK_HEAD"];

/** Why the commit cannot finish the merge yet; both relative to the folder. */
export interface UnfinishedMerge {
  /** Chosen files that still hold the marks between the two versions. */
  conflicts: string[];
  /** Files of the merge the commit would leave out. */
  leftOut: string[];
}

export type MergeState = { merging: false } | { merging: true; problem?: UnfinishedMerge };

export function covers(named: string, file: string): boolean {
  return named === "." || file === named || file.startsWith(`${named}/`);
}

async function names(workspaceRoot: string, args: string[]): Promise<string[]> {
  const { stdout } = await gitRead(["diff", "--name-only", "--relative", "--no-renames", ...args], {
    cwd: workspaceRoot,
    maxBuffer: 4 * 1024 * 1024,
    learn: gitDeadline("diff", 30_000)
  });
  return stdout.split("\0").filter(Boolean);
}

/** A combined diff marks lines only on conflicted text; `-G` keeps the files that still have one. */
async function stillMarked(workspaceRoot: string, unmerged: string[]): Promise<string[]> {
  if (unmerged.length === 0) return [];
  const marked = await names(workspaceRoot, [
    "--ours",
    "-z",
    "-G^(<<<<<<<|>>>>>>>)( |$)",
    "--",
    ...unmerged.map((file) => `:(literal)${file}`)
  ]);
  return unmerged.filter((file) => marked.includes(file));
}

/**
 * @param paths what the commit names, `/`-separated from the folder; empty for one of everything.
 */
export async function mergeStateFor(
  workspaceRoot: string,
  paths: readonly string[]
): Promise<MergeState> {
  const refs = await Promise.all(ONE_COMMIT_REFS.map((ref) => refTip(workspaceRoot, ref)));
  if (!refs.some(Boolean)) return { merging: false };
  const [staged, unmerged] = await Promise.all([
    names(workspaceRoot, ["--cached", "-z"]),
    names(workspaceRoot, ["--diff-filter=U", "-z"])
  ]);
  const chosen = (file: string) => paths.length === 0 || paths.some((named) => covers(named, file));
  const conflicts = await stillMarked(workspaceRoot, unmerged.filter(chosen));
  const leftOut = [...new Set([...staged, ...unmerged])].filter((file) => !chosen(file));
  if (conflicts.length === 0 && leftOut.length === 0) return { merging: true };
  return { merging: true, problem: { conflicts, leftOut } };
}

export function unfinishedMergeError({ conflicts, leftOut }: UnfinishedMerge): string {
  const reasons = [
    ...(conflicts.length > 0
      ? [`these files still hold both versions between conflict markers: ${conflicts.join(", ")}`]
      : []),
    ...(leftOut.length > 0
      ? [`a merge goes into one commit, and this one leaves out: ${leftOut.join(", ")}`]
      : [])
  ];
  return `No commit was made and nothing was staged. A merge is not finished: ${reasons.join("; ")}.`;
}
