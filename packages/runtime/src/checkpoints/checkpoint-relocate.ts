/**
 * RELOCATION strategy — deletes and moves are made reversible without copying.
 *
 * A delete renames the subject into the run's trash (same volume: O(1) at
 * any size, so a 2 GB file or a 50k-entry tree is as undoable as a note); a
 * move is performed here and recorded as a move, with a displaced
 * destination relocated into trash first. Restores rename them back. Only a
 * subject on another volume than the checkpoint store falls back to a copied
 * pre-image (bounded) — or a refusal the caller reports.
 */

import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import {
  kindOf,
  lstatOrNull,
  snapshotFileName,
  type CheckpointFileEntry
} from "./checkpoint-entry.js";
import type { LocatedPath } from "./checkpoint-paths.js";
import { planPreImage } from "./checkpoint-preimage.js";
import { restoreEntriesInOrder, type RestoreSpace } from "./checkpoint-restore.js";
import type {
  CheckpointCoverage,
  CheckpointManifest,
  CheckpointedMutation,
  RecordBeforeWriteOptions
} from "./checkpoint-types.js";

export type TrackedPath = Extract<LocatedPath, { status: "tracked" }>;

/** What relocation needs from the manager. */
export interface RelocationHost {
  runDir(manifest: CheckpointManifest): string;
  uniqueName(entryPath: string): string;
  push(
    manifest: CheckpointManifest,
    entry: CheckpointFileEntry,
    extraRoot: string | undefined,
    callId: string | undefined
  ): void;
  flush(): void;
  restoreSpace(manifest: CheckpointManifest): RestoreSpace;
  /** Copy-strategy capture (the cross-volume fallback). */
  recordCopy(filePath: string, options: RecordBeforeWriteOptions): CheckpointCoverage;
}

/** Rename the subject into trash and push its entry; false when not on the store's volume. */
export function relocateToTrash(
  host: RelocationHost,
  manifest: CheckpointManifest,
  located: TrackedPath,
  callId: string | undefined,
  group?: string
): boolean {
  const stat = lstatOrNull(located.abs);
  if (!stat) return false;
  const trashDir = path.join(host.runDir(manifest), "trash");
  mkdirSync(trashDir, { recursive: true });
  const name = snapshotFileName(host.uniqueName(located.entryPath));
  const kind = kindOf(stat);
  // Write-ahead: the entry is on disk before the rename, so a kill in between
  // never leaves the only copy in trash/ without a manifest row to restore it.
  const mark = manifest.files.length;
  host.push(
    manifest,
    {
      relPath: located.entryPath,
      existed: true,
      ...(kind === "other" ? {} : { kind }),
      trash: name,
      ...(group ? { group } : {})
    },
    located.extraRoot,
    callId
  );
  host.flush();
  try {
    renameSync(located.abs, path.join(trashDir, name));
  } catch (error) {
    manifest.files.splice(mark);
    host.flush();
    if ((error as NodeJS.ErrnoException).code === "EXDEV") return false;
    throw error;
  }
  return true;
}

let groupSeq = 0;

/**
 * Perform `from` → `to` and record it as a move. Both ends share a group, so
 * any undo reverts the move as a unit. A failed rename puts a displaced
 * destination back and records nothing.
 */
export function moveWithCheckpoint(
  host: RelocationHost,
  manifest: CheckpointManifest,
  fromLoc: TrackedPath,
  toLoc: TrackedPath,
  to: string,
  options: RecordBeforeWriteOptions
): CheckpointedMutation {
  const fromStat = lstatOrNull(fromLoc.abs);
  if (!fromStat) throw new Error(`source not found: ${fromLoc.entryPath}`);
  const group = `move-${++groupSeq}-${Date.now().toString(36)}`;
  const mark = manifest.files.length;
  if (lstatOrNull(toLoc.abs)) {
    if (!relocateToTrash(host, manifest, toLoc, options.callId, group)) {
      const coverage = host.recordCopy(to, { ...options, requireRestorable: true });
      if (coverage.status !== "captured") return { coverage, performed: false };
      rmSync(toLoc.abs, { recursive: true, force: true });
    }
  } else {
    const plan = planPreImage(toLoc.abs, toLoc.entryPath, toLoc.space, () => false);
    const entry = plan.ok ? plan.entries[0]!.entry : { relPath: toLoc.entryPath, existed: false };
    host.push(manifest, { ...entry, group }, toLoc.extraRoot, options.callId);
  }
  try {
    mkdirSync(path.dirname(toLoc.abs), { recursive: true });
    renameSync(fromLoc.abs, toLoc.abs);
  } catch (error) {
    const added = manifest.files.splice(mark);
    restoreEntriesInOrder(
      host.restoreSpace(manifest),
      added.filter((entry) => entry.trash)
    );
    host.flush();
    throw error;
  }
  const kind = kindOf(fromStat);
  host.push(
    manifest,
    {
      relPath: fromLoc.entryPath,
      existed: true,
      ...(kind === "other" ? {} : { kind }),
      movedTo: toLoc.entryPath,
      group
    },
    fromLoc.extraRoot,
    options.callId
  );
  host.flush();
  return { coverage: { status: "captured", path: to }, performed: true };
}
