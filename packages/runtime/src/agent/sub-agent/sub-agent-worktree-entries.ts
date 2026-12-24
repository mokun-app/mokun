/**
 * One worktree entry, moved by the HOST process on a sandboxed agent's behalf.
 *
 * The merge runs outside every OS sandbox, so it must never be the sandbox's
 * way out: no entry is read or written through a symlink (`O_NOFOLLOW`, lstat
 * first), a symlink is carried over AS a link only when its target stays in
 * the parent workspace (and off the sandbox's secret deny list), a hard-linked
 * file is refused (its other name may be a secret), and no write lands in a
 * parent folder whose real path leaves the workspace. A refusal is a
 * `MergeRefusal` the merge reports per entry — never a dereferenced read.
 */

import {
  constants as fsConstants,
  lstatSync,
  readdirSync,
  realpathSync,
  type Stats
} from "node:fs";
import { mkdir, open, readlink, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";

import { isSandboxSecretPath } from "../../tools/shell-sandbox/cache-paths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type WorktreeEntry =
  { kind: "file"; data: Buffer; mode: number } | { kind: "link"; target: string } | null;

export type MergeRefusalReason = "unsafe-link" | "unsupported";

export class MergeRefusal extends Error {
  constructor(
    readonly reason: MergeRefusalReason,
    message: string
  ) {
    super(message);
  }
}

// Windows has no O_NOFOLLOW; lstat-before-open still refuses links there.
const NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;

export function sameEntry(a: WorktreeEntry, b: WorktreeEntry): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "link") return b.kind === "link" && a.target === b.target;
  return b.kind === "file" && a.data.equals(b.data);
}

function lstatOrNull(filePath: string): Stats | null {
  try {
    return lstatSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function isInside(root: string, candidate: string): boolean {
  return isPathInsideOrSame(root, candidate);
}

/** Real path of `dir`, or of its nearest existing ancestor (not created yet). */
function realpathOfExistingAncestor(dir: string): string {
  let current = dir;
  for (;;) {
    try {
      return realpathSync(current);
    } catch (error) {
      const parent = path.dirname(current);
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === current) throw error;
      current = parent;
    }
  }
}

/** Workspace roots: the lexical one and its real path (macOS /var → /private/var). */
export interface EntryRoots {
  root: string;
  real: string;
}

export function entryRoots(root: string): EntryRoots {
  const resolved = path.resolve(root);
  return { root: resolved, real: realpathSync(resolved) };
}

function assertFolderInside(roots: EntryRoots, filePath: string): void {
  const folderReal = realpathOfExistingAncestor(path.dirname(filePath));
  if (!isInside(roots.real, folderReal)) {
    throw new MergeRefusal(
      "unsafe-link",
      `its folder resolves outside the workspace (${folderReal})`
    );
  }
}

async function readRegularFile(filePath: string, stat: Stats): Promise<WorktreeEntry> {
  if (stat.nlink > 1) {
    throw new MergeRefusal(
      "unsafe-link",
      "a hard link (its other name may be outside the workspace)"
    );
  }
  const handle = await open(filePath, fsConstants.O_RDONLY | NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== stat.ino || opened.nlink > 1) {
      throw new MergeRefusal("unsafe-link", "the file changed into a link while it was read");
    }
    return { kind: "file", data: await handle.readFile(), mode: opened.mode & 0o777 };
  } finally {
    await handle.close();
  }
}

/** Read one entry under `roots` without following any link. */
export async function readEntry(roots: EntryRoots, relative: string): Promise<WorktreeEntry> {
  const filePath = path.join(roots.root, relative);
  assertFolderInside(roots, filePath);
  const stat = lstatOrNull(filePath);
  if (!stat) return null;
  if (stat.isSymbolicLink()) return { kind: "link", target: await readlink(filePath) };
  if (stat.isDirectory()) {
    throw new MergeRefusal("unsupported", "a folder on one side (nested repository?)");
  }
  if (!stat.isFile()) throw new MergeRefusal("unsupported", "not a regular file or link");
  return readRegularFile(filePath, stat);
}

/**
 * Why a link with `target`, placed at `relative` in the parent, may not be
 * merged — or null when it stays inside the workspace and off the secret list.
 */
export function linkTargetRefusal(
  parent: EntryRoots,
  relative: string,
  target: string
): string | null {
  const resolved = path.resolve(path.dirname(path.join(parent.root, relative)), target);
  const lexicalInside = isInside(parent.root, resolved) || isInside(parent.real, resolved);
  if (!lexicalInside) return `points outside the workspace (${target})`;
  const harness = [path.join(parent.root, ".mokun"), path.join(parent.real, ".mokun")];
  if (harness.some((dir) => isInside(dir, resolved)))
    return `points into Mokun's own state (${target})`;
  let real: string;
  try {
    real = realpathOfExistingAncestor(resolved);
  } catch {
    return `cannot be resolved (${target})`;
  }
  if (!isInside(parent.real, real)) return `resolves outside the workspace (${real})`;
  if (isSandboxSecretPath(resolved) || isSandboxSecretPath(real)) {
    return `points at a credential store (${target})`;
  }
  return null;
}

/** Write (or delete, for `null`) one entry in the parent; never through a link. */
export async function writeEntry(
  parent: EntryRoots,
  relative: string,
  entry: WorktreeEntry
): Promise<void> {
  const filePath = path.join(parent.root, relative);
  assertFolderInside(parent, filePath);
  const destination = path.join(
    realpathOfExistingAncestor(path.dirname(filePath)),
    path.basename(filePath)
  );
  if (isSandboxSecretPath(destination)) {
    throw new MergeRefusal("unsafe-link", "its destination is a credential store");
  }
  const existing = lstatOrNull(filePath);
  if (existing?.isDirectory()) {
    throw new MergeRefusal("unsupported", "a folder in your workspace has this name");
  }
  if (entry === null) {
    if (existing) await unlink(filePath);
    return;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  // The folder may have been created through a link that appeared meanwhile.
  assertFolderInside(parent, filePath);
  // Replace a link (or a file, when a link is coming) instead of writing through it.
  if (existing && (existing.isSymbolicLink() || entry.kind === "link")) await unlink(filePath);
  if (entry.kind === "link") {
    await symlink(entry.target, filePath);
    return;
  }
  const handle = await open(
    filePath,
    fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | NOFOLLOW,
    entry.mode || 0o644
  );
  try {
    await handle.writeFile(entry.data);
    if (!existing && entry.mode) await handle.chmod(entry.mode);
  } finally {
    await handle.close();
  }
}

/**
 * Files of ignored folders compared with the parent's copy, at most, per merge.
 * @provenance cap
 */
const MAX_COMPARED_FILES = 20_000;
/**
 * Bytes of ignored folders compared with the parent's copy, at most, per merge.
 * @provenance cap
 */
const MAX_COMPARED_BYTES = 256 * 1024 * 1024;

/** What one merge may still spend on comparing ignored folders. */
export interface CompareBudget {
  files: number;
  bytes: number;
}

export function compareBudget(): CompareBudget {
  return { files: MAX_COMPARED_FILES, bytes: MAX_COMPARED_BYTES };
}

/** Why one worktree file is not known to be in the parent already, or null when it is. */
async function unmergedFile(
  mine: EntryRoots,
  parent: EntryRoots,
  relative: string,
  budget: CompareBudget
): Promise<string | null> {
  const uncompared = "too large to compare with your copy";
  if ((budget.files -= 1) < 0) return uncompared;
  const own = lstatSync(path.join(mine.root, relative));
  const other = lstatOrNull(path.join(parent.root, relative));
  if (!other) return `${relative} is not in your workspace`;
  const differs = `${relative} differs from your copy`;
  if (own.isFile()) {
    if (!other.isFile() || other.size !== own.size) return differs;
    if ((budget.bytes -= own.size) < 0) return uncompared;
  }
  try {
    const same = sameEntry(await readEntry(mine, relative), await readEntry(parent, relative));
    return same ? null : differs;
  } catch (error) {
    noteSuppressedError("sub-agent-worktree-entries.compare", error, "probe");
    return `${relative} could not be compared with your copy`;
  }
}

/**
 * The first thing in the worktree's `folder` that would be lost with the
 * worktree, or null when the parent holds every file of it byte for byte.
 * Sizes are compared before contents; links are never followed.
 */
export async function unmergedInFolder(
  mine: EntryRoots,
  parent: EntryRoots,
  folder: string,
  budget: CompareBudget
): Promise<string | null> {
  const pending = [folder.replace(/\/$/, "")];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of readdirSync(path.join(mine.root, current), { withFileTypes: true })) {
      const relative = `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        pending.push(relative);
        continue;
      }
      const reason = await unmergedFile(mine, parent, relative, budget);
      if (reason) return reason;
    }
  }
  return null;
}
