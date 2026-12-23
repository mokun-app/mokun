/**
 * A user's change is undone only while its path still holds what the change
 * left: once the path holds anything else, a later write (the agent's, which a
 * side run does not order itself after) owns it, and restoring the change's
 * pre-image would discard that write. The other way round, a path that still
 * holds the user's change is off limits to a rewind of the agent's runs.
 */

import path from "node:path";

import { lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { fingerprintMatches, sha256 } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import { fingerprintPostWrite } from "./checkpoint-record.js";
import type { RestoreSpace } from "./checkpoint-restore.js";
import type { CheckpointManifest } from "./checkpoint-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Record the text a user change writes at `filePath` on the entries that own the path. */
export function stampUserWrite(
  manifest: CheckpointManifest,
  filePath: string,
  text: string,
  paths: CheckpointPathSpace
): void {
  const located = paths.locate(filePath, manifest.roots ?? []);
  if (located.status !== "tracked") return;
  const key = paths.keyOf(located.entryPath);
  for (const entry of manifest.files) {
    if (paths.keyOf(entry.relPath) === key) {
      entry.postWrite = { exists: true, sha256: sha256(text) };
    }
  }
}

/**
 * Record what the user's change left at `filePaths`. A tree too large to hash
 * stays unstamped: its undo works as if nothing wrote it since.
 */
export function stampUserState(
  manifest: CheckpointManifest,
  filePaths: readonly string[],
  paths: CheckpointPathSpace,
  space: RestoreSpace
): void {
  fingerprintPostWrite(manifest, filePaths, paths, space);
  for (const entry of manifest.files) {
    if (entry.postWrite?.exists && !entry.postWrite.sha256) delete entry.postWrite;
  }
}

/** The path keys a user's change still holds. */
export function userHeldKeys(manifest: CheckpointManifest, space: RestoreSpace): string[] {
  const replaced = new Set(supersededEntries(manifest, space));
  return manifest.files
    .filter((entry) => entry.postWrite && !replaced.has(entry))
    .map((entry) => space.keyOf(entry.relPath));
}

/**
 * The entries whose restore would touch a held path: the path itself, a tree
 * around it or a path inside it. A move is held as a unit.
 */
export function heldEntries(
  manifest: CheckpointManifest,
  held: readonly string[],
  keyOf: (entryPath: string) => string
): CheckpointFileEntry[] {
  const overlaps = (entryPath: string) => {
    const key = keyOf(entryPath);
    return held.some(
      (other) =>
        other === key || other.startsWith(key + path.sep) || key.startsWith(other + path.sep)
    );
  };
  const direct = manifest.files.filter(
    (entry) => overlaps(entry.relPath) || (entry.movedTo !== undefined && overlaps(entry.movedTo))
  );
  const groups = new Set(direct.flatMap((entry) => (entry.group ? [entry.group] : [])));
  return manifest.files.filter(
    (entry) => direct.includes(entry) || (entry.group !== undefined && groups.has(entry.group))
  );
}

/** The entries of a user change whose path holds something other than what the change wrote. */
export function supersededEntries(
  manifest: CheckpointManifest,
  space: RestoreSpace
): CheckpointFileEntry[] {
  if (!manifest.user) return [];
  return manifest.files.filter((entry) => {
    if (!entry.postWrite) return false;
    try {
      return !fingerprintMatches(entry.postWrite, space.toAbs(entry.relPath));
    } catch (error) {
      noteSuppressedError("checkpoint-user-conflicts.superseded", error, "probe");
      return false;
    }
  });
}

/**
 * The superseded entries that stop the user's own undo. Where a move landed is
 * none of them while something is still there: renaming back loses no later edit.
 */
export function undoBlockingEntries(
  manifest: CheckpointManifest,
  space: RestoreSpace
): CheckpointFileEntry[] {
  return supersededEntries(manifest, space).filter((entry) => {
    const moveTarget = entry.group !== undefined && !entry.existed;
    return !moveTarget || lstatOrNull(space.toAbs(entry.relPath)) === null;
  });
}
