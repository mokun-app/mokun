/**
 * Restore side of the checkpoint plane — ONE subject→entries resolution and
 * ONE ordered restore, shared by full rewind, per-file Undo, and model revert.
 *
 *  - `resolveSubjectClosure` expands a requested path to every entry it
 *    depends on: entries under it, both ends of a move (a move is undone as a
 *    unit), and entries under a move's other end. Undoing half a move either
 *    deletes the moved tree or restores an empty directory.
 *  - `restoreEntriesInOrder` restores in reverse record order (the entry
 *    stack unwinds), and every restore first makes its parent chain real
 *    directories again — a type change (file where a directory was) never
 *    fails a child with ENOTDIR.
 *  - Every entry path goes through the caller's `toAbs`, which refuses paths
 *    that escape the authorized roots or touch the checkpoint store.
 */

import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync
} from "node:fs";
import path from "node:path";

import { isEntryRestorable, lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import type { CheckpointManifest } from "./checkpoint-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface RestoreSpace {
  runDir: string;
  /** Absolute path of an entry path; throws when it escapes the authorized roots. */
  toAbs(entryPath: string): string;
  /** Absolute root bounding the entry (parent chains are repaired only below it). */
  rootOf(entryPath: string): string;
  /** Comparison key of an entry path (case-folded on case-insensitive volumes). */
  keyOf(entryPath: string): string;
  /** Where a path of a unit the chat has since kept in the project sits now; its pre-image goes there, never to a ghost at the old path. */
  kept?(entryPath: string): { abs: string; root: string } | null;
}

/** Where the entries of one run are restored from and to. */
export function restoreSpaceFor(
  paths: CheckpointPathSpace,
  runDir: string,
  manifest: CheckpointManifest
): RestoreSpace {
  const roots = manifest.roots ?? [];
  return {
    runDir,
    toAbs: (entryPath) => paths.restoreTarget(entryPath, roots),
    rootOf: (entryPath) => paths.rootOf(entryPath, roots),
    keyOf: (entryPath) => paths.keyOf(entryPath),
    kept: (entryPath) => paths.kept(entryPath)
  };
}

export type RestoreOutcome = "restored" | "deleted" | "unchanged";

/** Remove whatever sits at `absPath` (file, link, or tree). */
function clearPath(absPath: string): void {
  const stat = lstatOrNull(absPath);
  if (!stat) return;
  if (stat.isDirectory()) rmSync(absPath, { recursive: true, force: true });
  else unlinkSync(absPath);
}

/**
 * Make every ancestor of `absPath` below `rootAbs` a real directory. A
 * non-directory there was put in place by the run (the pre-image had a
 * directory, or this entry could not have existed under it).
 */
function ensureParentDirs(absPath: string, rootAbs: string): void {
  const root = path.resolve(rootAbs);
  const chain: string[] = [];
  for (let dir = path.dirname(absPath); dir.startsWith(root + path.sep); dir = path.dirname(dir)) {
    chain.unshift(dir);
  }
  for (const dir of chain) {
    const stat = lstatOrNull(dir);
    if (stat?.isDirectory()) continue;
    // A link to a directory still serves as one (toAbs already vetted where it leads).
    if (stat?.isSymbolicLink() && existsSync(dir) && statSync(dir).isDirectory()) continue;
    if (stat) unlinkSync(dir);
    mkdirSync(dir);
  }
}

/**
 * Remove the implicitly created parents of a deleted create, deepest first.
 * Stops at the first directory that is not empty (the user or a later entry
 * still owns something in it) — its ancestors cannot be empty either.
 */
function removeCreatedDirs(space: RestoreSpace, createdDirs: readonly string[] | undefined): void {
  for (const dir of createdDirs ?? []) {
    try {
      rmdirSync(space.toAbs(dir));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Already gone (an outer restore removed it) is fine; anything else keeps the rest.
      if (code !== "ENOENT") break;
    }
  }
}

function restoreFile(
  space: RestoreSpace,
  entry: CheckpointFileEntry,
  where: { abs: string; root: string },
  atomic: boolean
): void {
  const absPath = where.abs;
  const source = path.join(space.runDir, entry.snapshot!);
  const stat = lstatOrNull(absPath);
  // Writing through a link would change its target; a directory at the path
  // was put there by the run.
  if (stat && !stat.isFile()) clearPath(absPath);
  ensureParentDirs(absPath, where.root);
  if (atomic) {
    const temp = `${absPath}.${process.pid}.revert.tmp`;
    copyFileSync(source, temp);
    renameSync(temp, absPath);
  } else {
    copyFileSync(source, absPath);
  }
}

/** Put one entry's pre-image back. Callers restore in reverse record order. */
export function restoreEntry(
  space: RestoreSpace,
  entry: CheckpointFileEntry,
  options: { atomic?: boolean; preserveSnapshots?: boolean } = {}
): RestoreOutcome {
  // A move entry names the unit itself: only plain entries follow a keep.
  const where = (!entry.movedTo && space.kept?.(entry.relPath)) || {
    abs: space.toAbs(entry.relPath),
    root: space.rootOf(entry.relPath)
  };
  const absPath = where.abs;
  if (!entry.existed) {
    const present = lstatOrNull(absPath) !== null;
    if (present) clearPath(absPath);
    removeCreatedDirs(space, entry.createdDirs);
    return present ? "deleted" : "unchanged";
  }
  if (entry.trash) {
    const relocated = path.join(space.runDir, "trash", entry.trash);
    if (!lstatOrNull(relocated))
      throw new Error("the relocated pre-image is missing from the checkpoint");
    clearPath(absPath);
    ensureParentDirs(absPath, where.root);
    // Into another tree (a Done-check baseline) the checkpoint must stay intact.
    if (options.preserveSnapshots)
      cpSync(relocated, absPath, { recursive: true, verbatimSymlinks: true });
    else renameSync(relocated, absPath);
    return "restored";
  }
  if (entry.movedTo) {
    const movedAbs = space.toAbs(entry.movedTo);
    if (!lstatOrNull(movedAbs)) {
      throw new Error(`it was moved to ${entry.movedTo}, which no longer exists`);
    }
    clearPath(absPath);
    ensureParentDirs(absPath, where.root);
    renameSync(movedAbs, absPath);
    return "restored";
  }
  if (!isEntryRestorable(entry)) {
    throw new Error("pre-image was not captured — not restored");
  }
  const kind = entry.kind ?? "file";
  if (kind === "dir") {
    const stat = lstatOrNull(absPath);
    if (stat && !stat.isDirectory()) clearPath(absPath);
    ensureParentDirs(absPath, where.root);
    mkdirSync(absPath, { recursive: true });
    if (entry.children) {
      // Exact: names the pre-image did not hold were added by the run.
      const keep = new Set(entry.children);
      for (const name of readdirSync(absPath)) {
        if (!keep.has(name)) clearPath(path.join(absPath, name));
      }
    }
    return "restored";
  }
  if (kind === "symlink") {
    clearPath(absPath);
    ensureParentDirs(absPath, where.root);
    symlinkSync(entry.linkTarget!, absPath);
    return "restored";
  }
  restoreFile(space, entry, where, options.atomic === true);
  return "restored";
}

function isUnderKey(entryKey: string, subjectKey: string): boolean {
  return entryKey === subjectKey || entryKey.startsWith(subjectKey + path.sep);
}

/**
 * Every entry a requested subject depends on, in record order: entries under
 * it, both ends of any move among them, and entries under a move's other end.
 */
export function resolveSubjectClosure(
  files: readonly CheckpointFileEntry[],
  subjects: readonly string[],
  keyOf: (entryPath: string) => string
): CheckpointFileEntry[] {
  const selected = new Set<CheckpointFileEntry>();
  const seen = new Set<string>();
  const pending = subjects.map((subject) => keyOf(path.normalize(subject)));
  while (pending.length > 0) {
    const subjectKey = pending.pop()!;
    if (seen.has(subjectKey)) continue;
    seen.add(subjectKey);
    for (const entry of files) {
      if (selected.has(entry) || !isUnderKey(keyOf(entry.relPath), subjectKey)) continue;
      selected.add(entry);
      if (entry.movedTo) pending.push(keyOf(entry.movedTo));
      if (entry.group) {
        for (const partner of files) {
          if (partner.group === entry.group) pending.push(keyOf(partner.relPath));
        }
      }
    }
  }
  return files.filter((entry) => selected.has(entry));
}

export interface OrderedRestoreResult {
  outcomes: Map<CheckpointFileEntry, RestoreOutcome>;
  failures: Array<{ entry: CheckpointFileEntry; message: string }>;
}

/**
 * Restore `selected` (record order) newest-first. `stopOnError` aborts at the
 * first failure (transactional callers roll back); otherwise every entry is
 * attempted and failures are collected.
 */
export function restoreEntriesInOrder(
  space: RestoreSpace,
  selected: readonly CheckpointFileEntry[],
  options: { atomic?: boolean; stopOnError?: boolean; preserveSnapshots?: boolean } = {}
): OrderedRestoreResult {
  const outcomes = new Map<CheckpointFileEntry, RestoreOutcome>();
  const failures: OrderedRestoreResult["failures"] = [];
  for (const entry of [...selected].reverse()) {
    try {
      outcomes.set(
        entry,
        restoreEntry(space, entry, {
          atomic: options.atomic === true,
          preserveSnapshots: options.preserveSnapshots === true
        })
      );
    } catch (error) {
      failures.push({ entry, message: unknownErrorMessage(error, "restore failed") });
      if (options.stopOnError) break;
    }
  }
  return { outcomes, failures };
}
