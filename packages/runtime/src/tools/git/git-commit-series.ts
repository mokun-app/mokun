/**
 * Several commits in one approved call. The whole series is checked against the
 * changed files before the first commit is made, so a plan with a mistake in it
 * leaves the repository as it was; a commit that fails on the way (a hook, git
 * itself) ends the series, and the result names what was made and what was not.
 */

import path from "node:path";

import type { CommitRequest } from "../git-commit-plan.js";
import { readChangedFiles, type ChangedFiles } from "./git-changed-files.js";
import { refTip } from "./git-failure.js";

/** What making one commit reports; `error` when it was not made. */
export interface CommitOutcome {
  success: boolean;
  error?: string;
  [key: string]: unknown;
}

/** Makes one commit of exactly `paths`, staging only `stage` first. */
export type MakeCommit = (request: CommitRequest & { stage: string[] }) => Promise<CommitOutcome>;

/** Renames as their two names: both have to be in the same commit. */
const FILES_FROM_WORKSPACE = ["--relative", "--no-renames"];

function workspaceRelative(workspaceRoot: string, named: string): string {
  const absolute = path.resolve(workspaceRoot, named);
  return path.relative(workspaceRoot, absolute).split(path.sep).join("/") || ".";
}

function covers(named: string, file: string): boolean {
  return named === "." || file === named || file.startsWith(`${named}/`);
}

/** Every reason the series cannot be made as planned; empty when it can. */
function seriesProblems(commits: readonly CommitRequest[], changed: readonly string[]): string[] {
  const problems: string[] = [];
  const owner = new Map<string, number>();
  commits.forEach(({ message, paths }, index) => {
    const position = index + 1;
    if (!message) problems.push(`commit ${position} has no message`);
    if (paths.length === 0) problems.push(`commit ${position} names no paths`);
    for (const named of paths) {
      const files = changed.filter((file) => covers(named, file));
      if (files.length === 0) problems.push(`commit ${position}: nothing changed at ${named}`);
      for (const file of files) {
        const earlier = owner.get(file) ?? position;
        owner.set(file, earlier);
        if (earlier !== position) {
          problems.push(`${file} is in commit ${earlier} and commit ${position}`);
        }
      }
    }
  });
  return problems;
}

function allNames({ staged, unstaged, untracked }: ChangedFiles): string[] {
  return [...new Set([...staged, ...unstaged, ...untracked])];
}

export async function makeCommitSeries(
  workspaceRoot: string,
  planned: readonly CommitRequest[],
  makeCommit: MakeCommit
): Promise<CommitOutcome> {
  const commits = planned.map(({ message, paths }) => ({
    message,
    paths: paths.map((named) => workspaceRelative(workspaceRoot, named))
  }));
  const before = await readChangedFiles(workspaceRoot, FILES_FROM_WORKSPACE);
  const problems = seriesProblems(commits, allNames(before));
  if (problems.length > 0) {
    return {
      success: false,
      error: `No commit was made. Each changed file goes into one commit: ${problems.join("; ")}.`
    };
  }
  // `git add` refuses a path whose deletion is already staged, so only what is not staged yet is added.
  const notStaged = [...before.unstaged, ...before.untracked];
  const made: Array<{ hash: string; message: string }> = [];
  for (const [index, { message, paths }] of commits.entries()) {
    const stage = paths.filter((named) => notStaged.some((file) => covers(named, file)));
    const outcome = await makeCommit({ message, paths, stage });
    if (!outcome.success) {
      return {
        ...outcome,
        ...(commits.length > 1 && {
          error: `Commit ${index + 1} of ${commits.length} was not made and the series ended there: ${outcome.error ?? ""}`
        }),
        commits: made,
        notCommitted: commits.slice(index).map((commit) => commit.message)
      };
    }
    made.push({ hash: await refTip(workspaceRoot, "HEAD"), message });
  }
  const leftOver = allNames(await readChangedFiles(workspaceRoot, FILES_FROM_WORKSPACE));
  return { success: true, commits: made, ...(leftOver.length > 0 ? { leftOver } : {}) };
}
