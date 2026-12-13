/**
 * Pre-image capture for checkpoint entries (the COPY strategy — see
 * `checkpoint-entry.ts` for the entry model; deletes and moves relocate
 * instead, see `checkpoint-relocate.ts`).
 *
 * A write subject is not always a regular file: a symlink must come back as a
 * link — not as a copy of its target — and a directory as exactly the names
 * it held. Capture is all-or-nothing and bounded: a tree over the entry/byte
 * budget, a file over the per-file cap, or an unreadable node yields a
 * failure and captures nothing, so the caller can refuse instead of claiming
 * the change is undoable. File bytes are copied by the kernel (clone where
 * the volume supports it) — never read into memory.
 */

import { readdirSync, readlinkSync, type Stats } from "node:fs";
import path from "node:path";

import {
  formatMb,
  lstatOrNull,
  MAX_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_ENTRIES,
  sameSignature,
  statSignature,
  type CheckpointFileEntry
} from "./checkpoint-entry.js";

export {
  isEntryRestorable,
  isEntryUnder,
  lstatOrNull,
  MAX_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_ENTRIES,
  type CheckpointEntryKind,
  type CheckpointFileEntry
} from "./checkpoint-entry.js";

export interface PlannedPreImage {
  entry: CheckpointFileEntry;
  /** Absolute file to copy as the entry's snapshot. */
  source?: string;
}

export type PreImagePlan = { ok: true; entries: PlannedPreImage[] } | { ok: false; reason: string };

/** Converts between absolute paths and the entry path form of one write root. */
export interface EntryPathSpace {
  /** Absolute root the entry lives under (workspace root or an extra write root). */
  rootAbs: string;
  /** Entry form of an absolute path under `rootAbs`. */
  toEntryPath(absPath: string): string;
}

/**
 * Ancestors of `absPath` (below the root) that do not exist yet, deepest
 * first, in entry form. A create writes them implicitly (`mkdir -p`), so they
 * belong to the run's footprint just like the file itself.
 */
function missingParentDirs(absPath: string, space: EntryPathSpace): string[] {
  const missing: string[] = [];
  const root = path.resolve(space.rootAbs);
  let abs = path.dirname(absPath);
  while (abs !== root && abs.startsWith(root + path.sep) && !lstatOrNull(abs)) {
    missing.push(space.toEntryPath(abs));
    abs = path.dirname(abs);
  }
  return missing;
}

function fileTooLarge(relPath: string, size: number): string {
  return `${relPath} is ${formatMb(size)} — over the ${formatMb(MAX_SNAPSHOT_BYTES)} snapshot cap`;
}

function leafEntry(
  absPath: string,
  entryPath: string,
  stat: Stats
): PlannedPreImage | { error: string } {
  const preStat = statSignature(stat);
  if (stat.isSymbolicLink()) {
    return {
      entry: {
        relPath: entryPath,
        existed: true,
        kind: "symlink",
        linkTarget: readlinkSync(absPath),
        preStat
      }
    };
  }
  if (stat.isFile()) {
    if (stat.size > MAX_SNAPSHOT_BYTES) return { error: fileTooLarge(entryPath, stat.size) };
    return { entry: { relPath: entryPath, existed: true, kind: "file", preStat }, source: absPath };
  }
  return { error: `${entryPath} is not a regular file, directory, or symlink` };
}

/**
 * Plan the copied pre-image for one write subject. `isRecorded` skips
 * descendants the current run already owns (their earlier entry is
 * authoritative).
 */
export function planPreImage(
  absPath: string,
  entryPath: string,
  space: EntryPathSpace,
  isRecorded: (entryPath: string) => boolean
): PreImagePlan {
  const stat = lstatOrNull(absPath);
  if (!stat) {
    const createdDirs = missingParentDirs(absPath, space);
    const entry: CheckpointFileEntry = { relPath: entryPath, existed: false };
    if (createdDirs.length > 0) entry.createdDirs = createdDirs;
    return { ok: true, entries: [{ entry }] };
  }
  if (!stat.isDirectory()) {
    const leaf = leafEntry(absPath, entryPath, stat);
    return "error" in leaf ? { ok: false, reason: leaf.error } : { ok: true, entries: [leaf] };
  }

  const entries: PlannedPreImage[] = [];
  let totalBytes = 0;
  const queue: Array<{ abs: string; rel: string; stat: Stats }> = [
    { abs: absPath, rel: entryPath, stat }
  ];
  while (queue.length > 0) {
    const dir = queue.shift()!;
    const names = readdirSync(dir.abs).sort();
    entries.push({
      entry: {
        relPath: dir.rel,
        existed: true,
        kind: "dir",
        children: names,
        preStat: statSignature(dir.stat)
      }
    });
    for (const name of names) {
      const childAbs = path.join(dir.abs, name);
      const childRel = path.join(dir.rel, name);
      if (isRecorded(childRel)) continue;
      if (entries.length + queue.length >= MAX_TREE_SNAPSHOT_ENTRIES) {
        return {
          ok: false,
          reason: `${entryPath} holds more than ${MAX_TREE_SNAPSHOT_ENTRIES} entries — too many to snapshot`
        };
      }
      const child = lstatOrNull(childAbs);
      if (!child) continue;
      if (child.isDirectory() && !child.isSymbolicLink()) {
        queue.push({ abs: childAbs, rel: childRel, stat: child });
        continue;
      }
      const leaf = leafEntry(childAbs, childRel, child);
      if ("error" in leaf) return { ok: false, reason: leaf.error };
      if (child.isFile()) {
        totalBytes += child.size;
        if (totalBytes > MAX_TREE_SNAPSHOT_BYTES) {
          return {
            ok: false,
            reason: `${entryPath} holds more than ${formatMb(MAX_TREE_SNAPSHOT_BYTES)} — too large to snapshot`
          };
        }
      }
      entries.push(leaf);
    }
  }
  return { ok: true, entries };
}

/**
 * The path still holds exactly the recorded pre-image — the write this entry
 * was recorded for never happened (rejected by the handler, failed early).
 * Relocations and moves always changed something.
 */
export function entryUnchangedSinceRecord(
  entry: CheckpointFileEntry,
  toAbs: (entryPath: string) => string
): boolean {
  if (entry.trash || entry.movedTo) return false;
  const stat = lstatOrNull(toAbs(entry.relPath));
  if (!entry.existed) {
    // Implicitly created parents are part of the footprint too.
    return !stat && (entry.createdDirs ?? []).every((dir) => !lstatOrNull(toAbs(dir)));
  }
  if (!stat || !entry.preStat) return false;
  return sameSignature(entry.preStat, statSignature(stat));
}
