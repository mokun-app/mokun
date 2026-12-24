/**
 * A writing sub-agent works in its own git worktree.
 *
 * The worktree starts from the parent's CURRENT state — HEAD plus the parent's
 * uncommitted edits and untracked files — committed there as a private base.
 * The sub-agent's tools run against the worktree (`runWithToolWorkspace`), so
 * two agents never write the same file at the same time and a half-finished
 * run never leaves the parent's tree broken. When the run ends, every file the
 * sub-agent changed relative to the base is merged back into the parent
 * through the checkpoint plane (`recordBeforeWrite` before each write, so
 * /rewind covers it). A file the parent ALSO changed since the spawn is a
 * conflict: it is not written, and the report names it with the path of the
 * sub-agent's version inside the kept worktree. The merge runs on the host,
 * outside the sandbox, so it never follows a link (`sub-agent-worktree-entries.ts`);
 * git-ignored files the sub-agent made are merged or reported as not applied,
 * which keeps the worktree; only a folder tagged as a cache is left behind.
 *
 * Not a git repository, or a dirty tree too large to mirror: the sub-agent
 * shares the parent's workspace as before, and its report says so.
 */

import { randomBytes } from "node:crypto";
import { lstatSync, readdirSync, readlinkSync, realpathSync, symlinkSync } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { gitDeadline, settleExecFailure } from "../../platform/learned-exec.js";
import { hostGitBuffer } from "../../tools/host-git.js";
import { openHarnessOwnedDir } from "../../tools/workspace-write/harness-fs.js";
import { startLearnedDeadline } from "../../utils/learned-deadline.js";
import { isGitRepository } from "../session-worktree.js";
import { isLinkedDependency, linkDependencyDirs } from "./sub-agent-dependency-links.js";
import {
  compareBudget,
  entryRoots,
  linkTargetRefusal,
  MergeRefusal,
  readEntry,
  sameEntry,
  unmergedInFolder,
  writeEntry,
  type EntryRoots,
  type WorktreeEntry
} from "./sub-agent-worktree-entries.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  forgetWorktreeOwner,
  isWorktreeOwnerGone,
  listOwnedWorktrees,
  markWorktreeKept,
  writeWorktreeOwner
} from "./sub-agent-worktree-owner.js";

const GIT_IDENTITY = ["-c", "user.name=Mokun", "-c", "user.email=mokun@localhost"];
/**
 * Untracked parent files copied into the worktree, at most.
 * @provenance cap
 */
const MAX_MIRRORED_UNTRACKED_FILES = 2_000;
/**
 * Git-ignored files the sub-agent created that are merged, at most (more = build output).
 * @provenance cap
 */
const MAX_MERGED_IGNORED_FILES = 200;

export interface SubAgentWorktree {
  repoRoot: string;
  root: string;
  branch: string;
  /** The commit holding the parent's state at spawn. */
  baseCommit: string;
}

export interface SubAgentMergeTarget {
  /**
   * Called before each parent write / delete (checkpoint plane). A
   * `{ status: "failed" }` answer means no restorable pre-image: the file is
   * not written (fail closed, like every tool write).
   */
  recordBeforeWrite?: (relativePath: string) => unknown;
  recordAfterWrite?: (relativePath: string) => void;
}

export type SubAgentMergeConflictReason =
  /** The parent changed the file since the spawn. */
  | "parent-changed"
  /** A git-ignored file the parent already has its own version of. */
  | "ignored-exists"
  /** A git-ignored folder, too large to merge file by file, holding what the parent does not. */
  | "ignored-bulk"
  /** No undo snapshot could be taken. */
  | "checkpoint"
  /** A link (or a folder through one) that leaves the workspace — never followed. */
  | "unsafe-link"
  /** A folder / nested repository / special file on one side. */
  | "unsupported"
  /** Reading or writing this entry failed; the rest of the merge went on. */
  | "error";

export interface SubAgentMergeResult {
  applied: string[];
  /** Entries NOT applied whose worktree version must stay readable (keep the worktree). */
  conflicts: Array<{
    path: string;
    theirs: string;
    reason: SubAgentMergeConflictReason;
    detail?: string;
  }>;
  /** Git-ignored cache folders, tagged as such: not merged, and no reason to keep the worktree. */
  skipped: Array<{ path: string; reason: "cache-tagged"; files: number }>;
}

async function git(cwd: string, args: string[], input?: string | Buffer): Promise<string> {
  // The verb is a literal of this file, never user text (`-c key=value` pairs precede it).
  const verb = args.find((arg, i) => arg !== "-c" && args[i - 1] !== "-c");
  const run = startLearnedDeadline(gitDeadline(`subagent-${verb}`, 60_000));
  try {
    const child = hostGitBuffer(args, {
      cwd,
      timeout: run.deadline.ms,
      maxBuffer: 256 * 1024 * 1024
    });
    if (input !== undefined) child.child.stdin?.end(input);
    const { stdout } = await child;
    run.settle("ok");
    return Buffer.from(stdout).toString("utf8");
  } catch (error) {
    settleExecFailure(run, error);
    throw error;
  }
}

function isHarnessPath(relativePath: string): boolean {
  return relativePath === ".mokun" || relativePath.startsWith(".mokun/");
}

/** Create the worktree and mirror the parent's working state into a base commit. */
export async function createSubAgentWorktree(
  workspaceRoot: string,
  agentId: string
): Promise<SubAgentWorktree | { skipped: string }> {
  const repoRoot = path.resolve(workspaceRoot);
  if (!(await isGitRepository(repoRoot))) {
    return { skipped: "the workspace is not a git repository" };
  }
  const top = (await git(repoRoot, ["rev-parse", "--show-toplevel"])).trim();
  if (realpathSync(path.resolve(top)) !== realpathSync(repoRoot)) {
    return { skipped: "the workspace is a subfolder of a git repository" };
  }
  const untracked = (await git(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    .filter((entry) => entry && !entry.endsWith("/") && !isHarnessPath(entry));
  if (untracked.length > MAX_MIRRORED_UNTRACKED_FILES) {
    return { skipped: `${untracked.length} untracked files are too many to mirror` };
  }

  // Unique per call: an earlier worktree of the same agent may still hold unmerged
  // versions (kept on conflict), and another runtime process on this checkout can
  // generate the same agent id. Nothing here ever removes a directory it did not make.
  const short = agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "agent";
  const unique = `${short}-${randomBytes(4).toString("hex")}`;
  const root = path.join(repoRoot, ".mokun", "worktrees", `subagent-${unique}`);
  const branch = `mokun/subagent-${unique}`;
  await openHarnessOwnedDir(repoRoot, ".mokun/worktrees");
  await sweepOnce(repoRoot);
  writeWorktreeOwner(repoRoot, path.basename(root));
  await git(repoRoot, ["worktree", "add", "--detach", root, "HEAD"]);
  const created = { branch: false };
  try {
    const baseCommit = await populateWorktree(repoRoot, root, branch, untracked, created);
    return { repoRoot, root, branch, baseCommit };
  } catch (error) {
    // A half-built worktree would sit in the user's repo with no owner to settle it.
    await discardPartialWorktree(repoRoot, root, created.branch ? branch : undefined);
    throw error;
  }
}

async function populateWorktree(
  repoRoot: string,
  root: string,
  branch: string,
  untracked: string[],
  created: { branch: boolean }
): Promise<string> {
  const tracked = await git(repoRoot, ["diff", "HEAD", "--binary"]);
  if (tracked.trim()) await git(root, ["apply", "--binary", "--whitespace=nowarn", "-"], tracked);
  for (const relative of untracked) {
    const target = path.join(root, relative);
    await mkdir(path.dirname(target), { recursive: true });
    const source = path.join(repoRoot, relative);
    // A link stays a link: the host never copies a target's bytes into the sandbox's tree.
    if (lstatSync(source).isSymbolicLink()) symlinkSync(readlinkSync(source), target);
    else await copyFile(source, target);
  }
  linkDependencyDirs(repoRoot, root);
  await git(root, ["checkout", "-q", "-b", branch]);
  created.branch = true;
  await git(root, ["add", "-A"]);
  await git(root, [
    ...GIT_IDENTITY,
    "commit",
    "-q",
    "--no-verify",
    "--allow-empty",
    "-m",
    "mokun: sub-agent base"
  ]);
  return (await git(root, ["rev-parse", "HEAD"])).trim();
}

async function discardPartialWorktree(
  repoRoot: string,
  root: string,
  createdBranch: string | undefined
): Promise<void> {
  await dropWorktreeDirectory(repoRoot, root);
  if (createdBranch) {
    await git(repoRoot, ["branch", "-D", createdBranch]).catch((error: unknown) =>
      noteSuppressedError("sub-agent-worktree.discard-branch", error, "best-effort")
    );
  }
}

async function dropWorktreeDirectory(repoRoot: string, root: string): Promise<void> {
  forgetWorktreeOwner(repoRoot, path.basename(root));
  try {
    await git(repoRoot, ["worktree", "remove", "--force", root]);
  } catch (error) {
    console.warn(`[sub-agent] could not remove worktree ${root}: ${unknownErrorMessage(error)}`);
    await rm(root, { recursive: true, force: true });
    await git(repoRoot, ["worktree", "prune"]).catch((pruneError: unknown) =>
      noteSuppressedError("sub-agent-worktree.prune", pruneError, "best-effort")
    );
  }
}

async function baseEntry(worktree: SubAgentWorktree, relative: string): Promise<WorktreeEntry> {
  const listing = await git(worktree.root, ["ls-tree", "-z", worktree.baseCommit, "--", relative]);
  const match = /^(\d+) (\w+) ([0-9a-f]+)\t/.exec(listing);
  if (!match) return null; // Not in the base commit: the sub-agent created it.
  const [, mode, type, sha] = match;
  if (type !== "blob") throw new MergeRefusal("unsupported", "a nested repository in the base");
  const { stdout } = await hostGitBuffer(["cat-file", "blob", sha!], {
    cwd: worktree.root,
    maxBuffer: 256 * 1024 * 1024
  });
  const data = Buffer.from(stdout);
  return mode === "120000"
    ? { kind: "link", target: data.toString("utf8") }
    : { kind: "file", data, mode: mode === "100755" ? 0o755 : 0o644 };
}

/**
 * Whether the parent's entry is still what the base commit holds. The blob has
 * the object form of a file and the workspace its working form (line endings,
 * clean filters), so differing bytes are hashed the way git would store them.
 */
async function parentIsAtBase(
  worktree: SubAgentWorktree,
  relative: string,
  parentNow: WorktreeEntry
): Promise<boolean> {
  const base = await baseEntry(worktree, relative);
  if (sameEntry(base, parentNow)) return true;
  if (base?.kind !== "file" || parentNow?.kind !== "file") return false;
  const stored = await git(worktree.root, ["rev-parse", `${worktree.baseCommit}:${relative}`]);
  const hashed = await git(
    worktree.repoRoot,
    ["hash-object", `--path=${relative}`, "--stdin"],
    parentNow.data
  );
  return hashed.trim() === stored.trim();
}

/** How a folder declares that everything in it can be rebuilt (bford.info/cachedir). */
const CACHE_TAG_SIGNATURE = "Signature: 8a477f597d28d172789f06886806bc55";

/** Whether `folder` or one above it, inside the worktree, carries a cache tag. */
async function isTaggedCache(mine: EntryRoots, folder: string): Promise<boolean> {
  for (let dir = path.normalize(folder); dir !== "."; dir = path.dirname(dir)) {
    try {
      const tag = await readEntry(mine, path.join(dir, "CACHEDIR.TAG"));
      if (tag?.kind === "file" && tag.data.toString("utf8").startsWith(CACHE_TAG_SIGNATURE)) {
        return true;
      }
    } catch (error) {
      // A tag that cannot be read declares nothing.
      noteSuppressedError("sub-agent-worktree.cache-tag", error, "probe");
    }
  }
  return false;
}

function nulList(output: string): string[] {
  return output
    .split("\0")
    .filter((entry) => entry && !isHarnessPath(entry) && !isLinkedDependency(entry));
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

interface ChangedEntries {
  tracked: string[];
  ignored: string[];
  unreadable: Array<{ path: string; detail: string }>;
  /** Ignored folders too large to merge file by file. */
  bulk: Array<{ path: string; files: number }>;
}

/**
 * Everything the sub-agent changed: tracked + untracked (git index vs base),
 * entries git could not index, and git-ignored files (never mirrored from the
 * parent, so any ignored file in the worktree is the sub-agent's). Large
 * ignored folders are counted, not listed file by file.
 */
async function collectChangedEntries(worktree: SubAgentWorktree): Promise<ChangedEntries> {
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
  const ignoredEntries = nulList(
    await git(worktree.root, [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "-z"
    ])
  );
  const ignored: string[] = [];
  const bulk: ChangedEntries["bulk"] = [];
  let budget = MAX_MERGED_IGNORED_FILES;
  for (const entry of ignoredEntries) {
    if (!entry.endsWith("/")) {
      ignored.push(entry);
      budget -= 1;
      continue;
    }
    const files = countFiles(path.join(worktree.root, entry), Math.max(budget, 0));
    if (files > budget) {
      bulk.push({ path: entry, files });
      continue;
    }
    budget -= files;
    ignored.push(
      ...nulList(
        await git(worktree.root, [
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
  return { tracked, ignored, unreadable, bulk };
}

/**
 * Write every file the sub-agent changed back into the parent; parent edits
 * since spawn win. Each entry stands alone: a refusal or failure is reported
 * and the merge goes on.
 */
export async function mergeSubAgentWorktree(
  worktree: SubAgentWorktree,
  target: SubAgentMergeTarget
): Promise<SubAgentMergeResult> {
  let changed: ChangedEntries;
  try {
    changed = await collectChangedEntries(worktree);
  } catch (error) {
    // Nothing could be read, so nothing is merged: the worktree stays for the parent.
    return {
      applied: [],
      conflicts: [
        {
          path: ".",
          theirs: path.relative(worktree.repoRoot, worktree.root),
          reason: "error",
          detail: unknownErrorMessage(error)
        }
      ],
      skipped: []
    };
  }
  const result: SubAgentMergeResult = { applied: [], conflicts: [], skipped: [] };
  const theirs = (relative: string) =>
    path.relative(worktree.repoRoot, path.join(worktree.root, relative));
  const conflict = (relative: string, reason: SubAgentMergeConflictReason, detail?: string) =>
    result.conflicts.push({
      path: relative,
      theirs: theirs(relative),
      reason,
      ...(detail ? { detail } : {})
    });
  for (const entry of changed.unreadable) conflict(entry.path, "error", entry.detail);

  const parent = entryRoots(worktree.repoRoot);
  const mine = entryRoots(worktree.root);
  const skipCache = (relative: string, files: number) =>
    result.skipped.push({ path: relative, reason: "cache-tagged", files });
  const budget = compareBudget();
  for (const folder of changed.bulk) {
    try {
      if (await isTaggedCache(mine, folder.path)) skipCache(folder.path, folder.files);
      else {
        const reason = await unmergedInFolder(mine, parent, folder.path, budget);
        if (reason) conflict(folder.path, "ignored-bulk", reason);
      }
    } catch (error) {
      conflict(folder.path, "error", unknownErrorMessage(error));
    }
  }
  const mergeOne = async (relative: string, ignored: boolean): Promise<void> => {
    const ours = await readEntry(mine, relative);
    if (ours?.kind === "link") {
      const refusal = linkTargetRefusal(parent, relative, ours.target);
      if (refusal) throw new MergeRefusal("unsafe-link", refusal);
    }
    const parentNow = await readEntry(parent, relative);
    if (ignored) {
      // Unknown parent state at spawn: an existing different copy is never overwritten.
      if (sameEntry(ours, parentNow)) return;
      if (await isTaggedCache(mine, path.dirname(relative))) {
        skipCache(relative, 1);
        return;
      }
      if (parentNow !== null) {
        conflict(relative, "ignored-exists");
        return;
      }
    } else if (!(await parentIsAtBase(worktree, relative, parentNow))) {
      conflict(relative, "parent-changed");
      return;
    }
    const coverage = target.recordBeforeWrite?.(relative) as { status?: string } | undefined;
    if (coverage?.status === "failed") {
      conflict(relative, "checkpoint");
      return;
    }
    await writeEntry(parent, relative, ours);
    target.recordAfterWrite?.(relative);
    result.applied.push(relative);
  };
  const entries = [
    ...changed.tracked.map((relative) => [relative, false] as const),
    ...changed.ignored.map((relative) => [relative, true] as const)
  ];
  for (const [relative, ignored] of entries) {
    try {
      await mergeOne(relative, ignored);
    } catch (error) {
      if (error instanceof MergeRefusal) conflict(relative, error.reason, error.message);
      else conflict(relative, "error", unknownErrorMessage(error));
    }
  }
  return result;
}

export async function removeSubAgentWorktree(worktree: SubAgentWorktree): Promise<void> {
  await dropWorktreeDirectory(worktree.repoRoot, worktree.root);
  await git(worktree.repoRoot, ["branch", "-D", worktree.branch]).catch((error: unknown) =>
    noteSuppressedError("sub-agent-worktree.remove-branch", error, "best-effort")
  );
}

/** The worktree stays for the parent to read; no sweep removes it. */
export function keepSubAgentWorktree(worktree: SubAgentWorktree, conflictPaths: string[]): void {
  markWorktreeKept(worktree.repoRoot, path.basename(worktree.root), conflictPaths);
}

/**
 * Remove the worktrees (and their branches) of runtime processes that are
 * provably gone. Kept ones, ones of a live owner and ones without an owner
 * record stay. Never throws: a failed sweep is noted and the run goes on.
 */
export async function sweepSubAgentWorktrees(repoRoot: string): Promise<string[]> {
  const removed: string[] = [];
  try {
    for (const entry of listOwnedWorktrees(repoRoot)) {
      if (entry.kept || !isWorktreeOwnerGone(entry.owner)) continue;
      await removeSubAgentWorktree({
        repoRoot,
        root: path.join(repoRoot, ".mokun", "worktrees", entry.name),
        branch: `mokun/${entry.name}`,
        baseCommit: ""
      });
      removed.push(entry.name);
    }
  } catch (error) {
    noteSuppressedError("sub-agent-worktree.sweep", error, "best-effort");
  }
  return removed;
}

const sweptWorkspaces = new Set<string>();

/** The first worktree of a workspace in this process sweeps its leftovers once. */
async function sweepOnce(repoRoot: string): Promise<void> {
  const key = realpathSync(repoRoot);
  if (sweptWorkspaces.has(key)) return;
  sweptWorkspaces.add(key);
  await sweepSubAgentWorktrees(repoRoot);
}

const CONFLICT_COPY: Record<SubAgentMergeConflictReason, string> = {
  "parent-changed": "you changed this file while it worked",
  "ignored-exists": "your workspace has its own copy of this git-ignored file",
  "ignored-bulk": "git-ignored folder",
  checkpoint: "no undo snapshot could be taken",
  "unsafe-link": "refused, link not followed",
  unsupported: "not a plain file",
  error: "could not be merged"
};
/**
 * Report lines listed per section, at most (the rest is counted).
 * @provenance cap
 */
const MAX_REPORTED_LINES = 40;

function capped(lines: string[]): string[] {
  if (lines.length <= MAX_REPORTED_LINES) return lines;
  return [
    ...lines.slice(0, MAX_REPORTED_LINES),
    `- … and ${lines.length - MAX_REPORTED_LINES} more`
  ];
}

/** Report lines the parent model reads after the merge. */
export function formatSubAgentMerge(result: SubAgentMergeResult): string {
  const sections: string[] = [];
  const folders = result.conflicts.filter((conflict) => conflict.reason === "ignored-bulk");
  const files = result.conflicts.filter((conflict) => conflict.reason !== "ignored-bulk");
  if (files.length > 0) {
    const lines = files.map((conflict) => {
      const why = conflict.detail
        ? `${CONFLICT_COPY[conflict.reason]}: ${conflict.detail}`
        : CONFLICT_COPY[conflict.reason];
      return `- ${conflict.path} (its version: ${conflict.theirs}; ${why})`;
    });
    sections.push(
      "[worktree merge] The sub-agent's versions of these files were NOT applied. " +
        "Compare and merge them yourself:\n" +
        capped(lines).join("\n")
    );
  }
  if (folders.length > 0) {
    const lines = folders.map(
      (folder) => `- ${folder.path} (in ${folder.theirs}; ${folder.detail})`
    );
    sections.push(
      "[worktree merge] Git-ignored folders were not merged. The sub-agent's worktree is kept " +
        "because of them:\n" +
        capped(lines).join("\n")
    );
  }
  if ((result.skipped ?? []).length > 0) {
    const lines = result.skipped.map(
      (entry) => `- ${entry.path} (git-ignored cache folder, tagged CACHEDIR.TAG)`
    );
    sections.push(
      "[worktree merge] Not merged — regenerate in your workspace if you need them:\n" +
        capped(lines).join("\n")
    );
  }
  return sections.join("\n\n");
}
