/**
 * Shell ghost snapshots — pre-images for files a SHELL command changes
 * (`sed -i`, codegen, npm scripts, `git checkout`, `rm`), which no tool-write
 * pre-image covers. "Ghost commit" style, adapted to the checkpoint plane:
 *
 *  - capture (before the command): bring the private index up to date with
 *    the workspace — `add -u` re-hashes what changed since the last snapshot,
 *    new non-ignored files are added within the copy budget — so the index IS
 *    a content-addressed snapshot, O(changed files) after the first.
 *  - observe (after it settles): `diff-files` against that index lists what
 *    the command modified or deleted, untracked listing what it created; the
 *    pre-images are checked out of the index into a staging dir (raw bytes,
 *    exec bit, symlinks) for `checkpoint-shell-record.ts` to adopt as
 *    ordinary checkpoint entries.
 *
 * Budgets are the checkpoint-preimage ones: a capture hashes at most
 * MAX_TREE_SNAPSHOT_ENTRIES new files / MAX_TREE_SNAPSHOT_BYTES (files over
 * MAX_SNAPSHOT_BYTES never); the rest are only stat-tracked, and a change to
 * one is recorded as NOT restorable — never silently skipped.
 */

import { copyFileSync, existsSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  lstatOrNull,
  MAX_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_ENTRIES,
  sameSignature,
  statSignature,
  type StatSignature
} from "./checkpoint-entry.js";
import type { ShellObservedChange } from "./checkpoint-types.js";
import { addHashedBytes, ensureGhostRepo } from "./shell-ghost-repo.js";
import { ghostGit, scopePathspec, type GhostRepo } from "./shell-ghost-git.js";
import {
  checkoutBefore,
  filesBroughtByGit,
  type ChangedBlob,
  type CheckoutBefore
} from "./shell-ghost-arrivals.js";

export interface ShellGhostBudget {
  entries: number;
  bytes: number;
  fileBytes: number;
}

export const DEFAULT_SHELL_GHOST_BUDGET: ShellGhostBudget = {
  entries: MAX_TREE_SNAPSHOT_ENTRIES,
  bytes: MAX_TREE_SNAPSHOT_BYTES,
  fileBytes: MAX_SNAPSHOT_BYTES
};

/**
 * Stat signatures kept for files outside the snapshot; beyond, names only.
 * @provenance cap
 */
const MAX_UNCOVERED_SIGNATURES = 20_000;

export interface ShellGhost {
  workspaceRoot: string;
  repo: GhostRepo;
  /** This command's index: the pre-command state. */
  indexFile: string;
  budget: ShellGhostBudget;
  /** Work-tree-relative files present before the command but not snapshotted. */
  uncovered: Map<string, StatSignature | null>;
  checkout: CheckoutBefore | null;
}

export interface ShellGhostObservation {
  changes: ShellObservedChange[];
  /** Changes beyond the per-command entry budget (not recorded). */
  omitted: number;
  /** Uncovered files whose change could not be detected (beyond the signature cap). */
  untrackedUnknown: number;
  stageDir: string;
}

const OVER_BUDGET = "not snapshotted before the command (over the snapshot budget)";

function nulList(stdout: string): string[] {
  return stdout.split("\0").filter(Boolean);
}

function absOf(repo: GhostRepo, workTreeRel: string): string {
  return path.join(repo.workTree, ...workTreeRel.split("/"));
}

function signatureOf(abs: string): StatSignature | null {
  const stat = lstatOrNull(abs);
  return stat ? statSignature(stat) : null;
}

/**
 * Snapshot the workspace before a shell command. Throws when the private
 * repository cannot be used (no git, unreadable workspace) — the caller
 * reports the command's changes as not undoable.
 */
export async function captureShellGhost(
  workspaceRoot: string,
  budget: ShellGhostBudget = DEFAULT_SHELL_GHOST_BUDGET
): Promise<ShellGhost> {
  const repo = await ensureGhostRepo(workspaceRoot);
  const indexFile = path.join(repo.ghostDir, `cmd-${randomUUID().slice(0, 12)}.index`);
  if (existsSync(repo.cacheIndex)) copyFileSync(repo.cacheIndex, indexFile);
  const spec = scopePathspec(repo);
  try {
    // `add -u` for the workspace only: re-hash what changed since the last snapshot.
    const dirty = nulList(
      await ghostGit(repo, indexFile, [
        "diff-files",
        "--name-only",
        "-z",
        "--ignore-submodules",
        "--",
        spec
      ])
    );
    if (dirty.length > 0) {
      await ghostGit(repo, indexFile, ["update-index", "--add", "--remove", "-z", "--stdin"], {
        input: `${dirty.join("\0")}\0`
      });
    }
    const untracked = nulList(
      await ghostGit(repo, indexFile, ["ls-files", "-o", "--exclude-standard", "-z", "--", spec])
    ).filter((rel) => !rel.endsWith("/"));
    const covered: string[] = [];
    const uncovered = new Map<string, StatSignature | null>();
    let bytes = 0;
    for (const rel of untracked.sort()) {
      const stat = lstatOrNull(absOf(repo, rel));
      if (!stat) continue;
      const size = stat.isFile() ? stat.size : 0;
      const fits =
        (stat.isFile() || stat.isSymbolicLink()) &&
        size <= budget.fileBytes &&
        covered.length < budget.entries &&
        bytes + size <= budget.bytes;
      if (fits) {
        covered.push(rel);
        bytes += size;
      } else {
        uncovered.set(rel, uncovered.size < MAX_UNCOVERED_SIGNATURES ? statSignature(stat) : null);
      }
    }
    if (covered.length > 0) {
      await ghostGit(repo, indexFile, ["update-index", "--add", "--remove", "-z", "--stdin"], {
        input: `${covered.join("\0")}\0`
      });
      addHashedBytes(repo, bytes);
    }
    // The cache advances to this state: the next capture re-hashes only what changed since.
    if (existsSync(indexFile)) {
      const temp = `${repo.cacheIndex}.${process.pid}.${randomUUID().slice(0, 6)}.tmp`;
      copyFileSync(indexFile, temp);
      renameSync(temp, repo.cacheIndex);
    }
    const checkout = await checkoutBefore(repo);
    return { workspaceRoot, repo, indexFile, budget, uncovered, checkout };
  } catch (error) {
    rmSync(indexFile, { force: true });
    throw error;
  }
}

/** Release a ghost that will never be observed. */
export function disposeShellGhost(ghost: ShellGhost): void {
  rmSync(ghost.indexFile, { force: true });
}

interface IndexChange {
  rel: string;
  mode: string;
  oid: string;
  status: string;
}

/** `diff-files --raw -z`: `:<srcmode> <dstmode> <srcoid> <dstoid> <status>\0<path>\0`. */
function parseRawDiff(stdout: string): IndexChange[] {
  const parts = stdout.split("\0");
  const changes: IndexChange[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const header = parts[i]!;
    const rel = parts[i + 1]!;
    const fields = header.replace(/^:/, "").split(" ");
    if (fields.length < 5 || !rel) continue;
    changes.push({ rel, mode: fields[0]!, oid: fields[2]!, status: fields[4]! });
  }
  return changes;
}

async function blobSizes(ghost: ShellGhost, oids: string[]): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (oids.length === 0) return sizes;
  const out = await ghostGit(ghost.repo, ghost.indexFile, ["cat-file", "--batch-check"], {
    input: `${[...new Set(oids)].join("\n")}\n`
  });
  for (const line of out.split("\n")) {
    const [oid, type, size] = line.split(" ");
    if (oid && type === "blob" && size) sizes.set(oid, Number(size));
  }
  return sizes;
}

/** What differs from the ghost index: snapshotted files changed or gone, and every untracked file. */
async function diffSinceCapture(
  ghost: ShellGhost
): Promise<{ diffed: IndexChange[]; postUntracked: string[] }> {
  const { repo, indexFile } = ghost;
  const spec = scopePathspec(repo);
  await ghostGit(repo, indexFile, ["update-index", "-q", "--refresh", "--ignore-submodules"], {
    allowFailure: true
  });
  const diffed = parseRawDiff(
    await ghostGit(repo, indexFile, [
      "diff-files",
      "-z",
      "--raw",
      "--no-renames",
      "--ignore-submodules",
      "--",
      spec
    ])
  ).filter((change) => change.mode !== "160000");
  const postUntracked = nulList(
    await ghostGit(repo, indexFile, ["ls-files", "-o", "--exclude-standard", "-z", "--", spec])
  ).filter((rel) => !rel.endsWith("/"));
  return { diffed, postUntracked };
}

/** Modified / deleted snapshotted files: pre-images from the index, within budget. */
async function stagePreImages(
  ghost: ShellGhost,
  diffed: IndexChange[],
  stageDir: string
): Promise<Set<string>> {
  const { repo, indexFile, budget } = ghost;
  const sizes = await blobSizes(
    ghost,
    diffed.map((change) => change.oid)
  );
  const staged: IndexChange[] = [];
  let bytes = 0;
  for (const change of diffed) {
    const size = sizes.get(change.oid);
    if (size === undefined || size > budget.fileBytes || bytes + size > budget.bytes) continue;
    if (staged.length >= budget.entries) break;
    staged.push(change);
    bytes += size;
  }
  if (staged.length > 0) {
    await ghostGit(
      repo,
      indexFile,
      ["checkout-index", "-f", "-z", "--stdin", `--prefix=${stageDir}/`],
      {
        input: `${staged.map((change) => change.rel).join("\0")}\0`
      }
    );
  }
  return new Set(staged.map((change) => change.rel));
}

function reportSnapshotted(
  repo: GhostRepo,
  diffed: IndexChange[],
  stagedSet: Set<string>,
  stageDir: string,
  push: (change: ShellObservedChange) => void
): void {
  for (const change of diffed) {
    const absPath = absOf(repo, change.rel);
    const kind = change.status === "D" || !lstatOrNull(absPath) ? "deleted" : "modified";
    const preImage = path.join(stageDir, ...change.rel.split("/"));
    if (stagedSet.has(change.rel) && lstatOrNull(preImage)) {
      push({ absPath, change: kind, preImage });
    } else {
      push({ absPath, change: kind, unrestorable: OVER_BUDGET });
    }
  }
}

/**
 * Files outside the snapshot: a changed signature is reported, never restored.
 * Returns how many could not be compared.
 */
function reportUncovered(
  ghost: ShellGhost,
  postUntracked: string[],
  push: (change: ShellObservedChange) => void
): number {
  let untrackedUnknown = 0;
  const post = new Set(postUntracked);
  for (const [rel, before] of ghost.uncovered) {
    const absPath = absOf(ghost.repo, rel);
    const now = signatureOf(absPath);
    if (before === null) {
      untrackedUnknown += 1;
      continue;
    }
    if (now === null) push({ absPath, change: "deleted", unrestorable: OVER_BUDGET });
    else if (post.has(rel) && !sameSignature(before, now)) {
      push({ absPath, change: "modified", unrestorable: OVER_BUDGET });
    }
  }
  return untrackedUnknown;
}

async function markBrought(
  { repo, checkout }: ShellGhost,
  diffed: readonly IndexChange[],
  changes: readonly ShellObservedChange[]
): Promise<void> {
  const before = new Map(diffed.map((change) => [absOf(repo, change.rel), change]));
  const blobs = changes.flatMap(({ absPath, change }): ChangedBlob[] => {
    const known = before.get(absPath);
    if (known) return [{ rel: known.rel, before: known.oid }];
    const rel = path.relative(repo.workTree, absPath).split(path.sep).join("/");
    return change === "created" ? [{ rel, before: null }] : [];
  });
  const brought = await filesBroughtByGit(repo, checkout, blobs);
  for (const change of changes) {
    const rel = path.relative(repo.workTree, change.absPath).split(path.sep).join("/");
    if (brought.has(rel)) change.broughtByGit = true;
  }
}

/**
 * Compare the workspace with the ghost after the command settled. Consumes
 * the ghost (its index is removed); the caller owns `stageDir` and removes it
 * after the pre-images were adopted.
 */
export async function observeShellGhost(ghost: ShellGhost): Promise<ShellGhostObservation> {
  const { repo, indexFile, budget } = ghost;
  const stageDir = path.join(repo.ghostDir, `stage-${randomUUID().slice(0, 12)}`);
  try {
    const { diffed, postUntracked } = await diffSinceCapture(ghost);

    const changes: ShellObservedChange[] = [];
    let omitted = 0;
    const push = (change: ShellObservedChange): void => {
      if (changes.length >= budget.entries) omitted += 1;
      else changes.push(change);
    };

    const stagedSet = await stagePreImages(ghost, diffed, stageDir);
    reportSnapshotted(repo, diffed, stagedSet, stageDir, push);
    const untrackedUnknown = reportUncovered(ghost, postUntracked, push);
    // Created: neither in the snapshot nor known before.
    for (const rel of postUntracked.sort()) {
      if (ghost.uncovered.has(rel)) continue;
      push({ absPath: absOf(repo, rel), change: "created" });
    }
    await markBrought(ghost, diffed, changes);
    return { changes, omitted, untrackedUnknown, stageDir };
  } catch (error) {
    rmSync(stageDir, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(indexFile, { force: true });
  }
}
