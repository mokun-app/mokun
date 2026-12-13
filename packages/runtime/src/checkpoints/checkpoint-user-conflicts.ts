/**
 * A user's change (the Design tab's edits and restores) is undone only while
 * its path still holds what the change left. The change records the text it
 * writes; once the path holds anything else, a later write (the agent's, which
 * a side run does not order itself after) owns it, and restoring the change's
 * pre-image would discard that write.
 */

import type { CheckpointFileEntry } from "./checkpoint-entry.js";
import { fingerprintMatches, sha256 } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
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
