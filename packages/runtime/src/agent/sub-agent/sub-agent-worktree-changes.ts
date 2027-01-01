/**
 * What a sub-agent's worktree holds that its base did not, and whether the
 * parent has it: read by the merge after a run and by the sweep over the
 * worktrees of runs that never reached one.
 */

import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";

import { gitDeadline, settleExecFailure } from "../../platform/learned-exec.js";
import { hostGitBuffer } from "../../workspace/host-git.js";
import { startLearnedDeadline } from "../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isLinkedDependency } from "../../tools/worktree-dependency-links.js";
import {
  compareBudget,
  entryRoots,
  readEntry,
  sameEntry,
  unmergedInFolder,
  writeEntry,
  type EntryRoots
} from "./sub-agent-worktree-entries.js";
import { MOKUN_CONTENT_ENTRIES, worktreeEntryScopes } from "./sub-agent-worktree-scope.js";
import { childInput } from "../../utils/child-input.js";

/** The subject of the commit that holds the parent's state at spawn. */
export const BASE_COMMIT_SUBJECT = "mokun: sub-agent base";

/**
 * Git-ignored files the sub-agent created that are merged, at most (more = build output).
 * @provenance cap
 */
const MAX_MERGED_IGNORED_FILES = 200;
/**
 * `.mokun/` content files copied into a worktree, at most.
 * @provenance cap
 */
const MAX_MIRRORED_MOKUN_FILES = 2_000;
/**
 * Bytes of `.mokun/` content copied into a worktree, at most.
 * @provenance cap
 */
const MAX_MIRRORED_MOKUN_BYTES = 64 * 1024 * 1024;

export async function git(cwd: string, args: string[], input?: string | Buffer): Promise<string> {
  // The verb is a literal of this file, never user text (`-c key=value` pairs precede it).
  const verb = args.find((arg, i) => arg !== "-c" && args[i - 1] !== "-c");
  const run = startLearnedDeadline(gitDeadline(`subagent-${verb}`, 60_000));
  try {
    const child = hostGitBuffer(args, {
      cwd,
      timeout: run.deadline.ms,
      maxBuffer: 256 * 1024 * 1024
    });
    if (input !== undefined) childInput(child.child, "sub-agent-worktree")?.end(input);
    const { stdout } = await child;
    run.settle("ok");
    return Buffer.from(stdout).toString("utf8");
  } catch (error) {
    settleExecFailure(run, error);
    throw error;
  }
}

export function isHarnessPath(relativePath: string): boolean {
  return relativePath === ".mokun" || relativePath.startsWith(".mokun/");
}

/** How a folder declares that everything in it can be rebuilt (bford.info/cachedir). */
const CACHE_TAG_SIGNATURE = "Signature: 8a477f597d28d172789f06886806bc55";

/** Whether `folder` or one above it, inside the worktree, carries a cache tag. */
export async function isTaggedCache(mine: EntryRoots, folder: string): Promise<boolean> {
  for (let dir = path.normalize(folder); dir !== "."; dir = path.dirname(dir)) {
    try {
      const tag = await readEntry(mine, path.join(dir, "CACHEDIR.TAG"));
      if (tag?.kind === "file" && tag.data.toString("utf8").startsWith(CACHE_TAG_SIGNATURE)) {
        return true;
      }
    } catch (error) {
      // A tag that cannot be read declares nothing.
      noteSuppressedError("sub-agent-worktree-changes.cache-tag", error, "probe");
    }
  }
  return false;
}

function nulList(output: string): string[] {
  return output.split("\0").filter((entry) => entry && !isLinkedDependency(entry));
}

/** Count regular files under `dir` (lstat walk, links not followed), up to `limit + 1`. */
function countFiles(dir: string, limit: number): number {
  let count = 0;
  const pending = [dir];
  while (pending.length > 0 && count <= limit) {
    const current = pending.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) pending.push(path.join(current, entry.name));
      else count += 1;
    }
  }
  return count;
}

export interface ChangedEntries {
  tracked: string[];
  ignored: string[];
  unreadable: Array<{ path: string; detail: string }>;
  /** Ignored folders too large to merge file by file. */
  bulk: Array<{ path: string; files: number }>;
  /** Consent files the sub-agent wrote: never merged. */
  consent: string[];
}

/** The sub-agent's git-ignored files, and the folders too large to list file by file. */
async function listIgnoredEntries(
  root: string
): Promise<{ ignored: string[]; bulk: ChangedEntries["bulk"] }> {
  const ignoredEntries = nulList(
    await git(root, [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "-z"
    ])
  ).filter((entry) => !isHarnessPath(entry.replace(/\/$/, "")));
  const ignored: string[] = [];
  const bulk: ChangedEntries["bulk"] = [];
  let budget = MAX_MERGED_IGNORED_FILES;
  for (const entry of ignoredEntries) {
    if (!entry.endsWith("/")) {
      ignored.push(entry);
      budget -= 1;
      continue;
    }
    const files = countFiles(path.join(root, entry), Math.max(budget, 0));
    if (files > budget) {
      bulk.push({ path: entry, files });
      continue;
    }
    budget -= files;
    ignored.push(
      ...nulList(
        await git(root, [
          "ls-files",
          "--others",
          "--ignored",
          "--exclude-standard",
          "-z",
          "--",
          entry
        ])
      )
    );
  }
  // `.mokun` is listed file by file: its state must not count against the folder budget.
  ignored.push(
    ...nulList(
      await git(root, [
        "ls-files",
        "--others",
        "--ignored",
        "--exclude-standard",
        "-z",
        "--",
        ".mokun"
      ])
    )
  );
  return { ignored, bulk };
}

/**
 * Everything the sub-agent changed: tracked + untracked (git index vs base),
 * entries git could not index, and git-ignored files (never mirrored from the
 * parent, so any ignored file in the worktree is the sub-agent's). Large
 * ignored folders are counted, not listed file by file.
 */
export async function collectChangedEntries(worktree: {
  repoRoot: string;
  root: string;
  baseCommit: string;
}): Promise<ChangedEntries> {
  let indexError = "";
  try {
    await git(worktree.root, ["add", "-A", "--ignore-errors"]);
  } catch (error) {
    const message = unknownErrorMessage(error);
    indexError = message.split("\n")[1] ?? message;
  }
  const tracked = nulList(
    await git(worktree.root, [
      "diff",
      "--cached",
      "--name-only",
      "-z",
      "--no-renames",
      worktree.baseCommit
    ])
  );
  const unreadable = nulList(
    await git(worktree.root, ["ls-files", "--others", "--exclude-standard", "-z"])
  ).map((entry) => ({ path: entry, detail: indexError || "git could not read it" }));
  const { ignored, bulk } = await listIgnoredEntries(worktree.root);
  const scopeOf = worktreeEntryScopes(worktree.repoRoot);
  const consent: string[] = [];
  /** Drops `.mokun` state and sets consent files aside; the rest merges. */
  const mergeable = (relative: string): boolean => {
    const scope = scopeOf(relative);
    if (scope === "consent") consent.push(relative);
    return scope === "ordinary";
  };
  return {
    tracked: tracked.filter(mergeable),
    ignored: ignored.filter(mergeable),
    unreadable: unreadable.filter((entry) => scopeOf(entry.path) !== "state"),
    bulk,
    consent
  };
}

/**
 * Copy the parent's `.mokun/` content that git does not carry into a new
 * worktree, so the sub-agent sees what it may change, and return the paths for
 * the base commit. Plain files only (no link is followed or made), never a
 * consent file. A file past the bounds is left out: the sub-agent does not see
 * it, and a file it writes under that name is kept as a conflict.
 */
export async function mirrorMokunContent(repoRoot: string, root: string): Promise<string[]> {
  const listed = await git(repoRoot, [
    "ls-files",
    "--others",
    "-z",
    "--",
    ...MOKUN_CONTENT_ENTRIES.map((entry) => `.mokun/${entry}`)
  ]);
  const scopeOf = worktreeEntryScopes(repoRoot);
  const parent = entryRoots(repoRoot);
  const mine = entryRoots(root);
  const mirrored: string[] = [];
  let bytes = MAX_MIRRORED_MOKUN_BYTES;
  let left = 0;
  for (const relative of nulList(listed)) {
    if (relative.endsWith("/") || scopeOf(relative) !== "ordinary") continue;
    try {
      const size = lstatSync(path.join(repoRoot, relative)).size;
      if (mirrored.length >= MAX_MIRRORED_MOKUN_FILES || size > bytes) {
        left += 1;
        continue;
      }
      const entry = await readEntry(parent, relative);
      if (entry?.kind !== "file") continue;
      await writeEntry(mine, relative, entry);
      mirrored.push(relative);
      bytes -= size;
    } catch (error) {
      noteSuppressedError("sub-agent-worktree-changes.mirror", error, "best-effort");
    }
  }
  if (left > 0) console.info(`[sub-agent] ${left} .mokun files past the copy bounds were left out`);
  return mirrored;
}

/** One entry of an abandoned worktree the parent does not hold; `detail` when it says more. */
export interface UnmergedEntry {
  path: string;
  detail?: string;
}

/** The base commit of an abandoned worktree, while its own branch is still checked out. */
async function abandonedBase(root: string, branch: string): Promise<string> {
  const head = (await git(root, ["symbolic-ref", "--short", "HEAD"])).trim();
  if (head !== branch) throw new Error(`the worktree is no longer on ${branch}`);
  const base = await git(root, [
    "log",
    "-n",
    "1",
    "--format=%H",
    "--fixed-strings",
    `--grep=${BASE_COMMIT_SUBJECT}`
  ]);
  if (!base.trim()) throw new Error("the worktree has no base commit");
  return base.trim();
}

/**
 * The changes of a run that never merged which the parent does not already
 * hold byte for byte; nothing is written to the parent. Whatever cannot be
 * compared counts as unmerged, so an empty answer means nothing would be lost
 * with the worktree.
 */
export async function unmergedInAbandonedWorktree(
  repoRoot: string,
  root: string,
  branch: string
): Promise<UnmergedEntry[]> {
  try {
    const baseCommit = await abandonedBase(root, branch);
    const changed = await collectChangedEntries({ repoRoot, root, baseCommit });
    const parent = entryRoots(repoRoot);
    const mine = entryRoots(root);
    const unmerged: UnmergedEntry[] = [...changed.unreadable];
    const held = async (relative: string): Promise<boolean> =>
      sameEntry(await readEntry(mine, relative), await readEntry(parent, relative));
    for (const relative of [...changed.tracked, ...changed.ignored, ...changed.consent]) {
      try {
        if (await held(relative)) continue;
        const cache =
          changed.ignored.includes(relative) && (await isTaggedCache(mine, path.dirname(relative)));
        if (!cache) unmerged.push({ path: relative });
      } catch (error) {
        unmerged.push({ path: relative, detail: unknownErrorMessage(error) });
      }
    }
    const budget = compareBudget();
    for (const folder of changed.bulk) {
      if (await isTaggedCache(mine, folder.path)) continue;
      const reason = await unmergedInFolder(mine, parent, folder.path, budget);
      if (reason) unmerged.push({ path: folder.path, detail: reason });
    }
    return unmerged;
  } catch (error) {
    return [{ path: ".", detail: unknownErrorMessage(error) }];
  }
}
