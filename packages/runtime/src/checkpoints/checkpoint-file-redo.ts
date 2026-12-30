/**
 * Redo of a single-file undo. The undo leaves its run with the consumed
 * entries, their pre-images still stored, and with the state it replaced,
 * captured as pre-images of the undo itself. A redo restores that state and
 * hands the entries back to the run, so the file can be undone again.
 */

import type { CheckpointFileEntry } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import { capturePreImage } from "./checkpoint-record.js";
import { restoreEntriesInOrder, type RestoreSpace } from "./checkpoint-restore.js";
import type { CheckpointRunStore } from "./checkpoint-run-store.js";
import type { CheckpointManifest, RevertFileResult, UndoneFile } from "./checkpoint-types.js";

/** Where a run's files, their snapshots and their paths live. */
export interface RedoPlace {
  store: CheckpointRunStore;
  space: RestoreSpace;
  paths: CheckpointPathSpace;
}

/** The undone file of `relPath`, addressed the way its undo was. */
export function findUndone(
  manifest: CheckpointManifest,
  relPath: string,
  space: RestoreSpace
): UndoneFile | undefined {
  const key = space.keyOf(relPath);
  return manifest.undone?.find((file) => space.keyOf(file.path) === key);
}

/**
 * False for a deleted folder: the undo moves its stored original back instead
 * of copying a tree of any size, so nothing is left to redo from.
 */
export function undoIsKeepable(selected: readonly CheckpointFileEntry[]): boolean {
  return !selected.some((entry) => entry.trash && entry.kind === "dir");
}

/** The copies a redo restores, or null when it cannot be kept (`undoIsKeepable`, snapshot bounds). */
export function captureBeforeUndo(
  place: RedoPlace,
  manifest: CheckpointManifest,
  selected: readonly CheckpointFileEntry[]
): CheckpointFileEntry[] | null {
  if (!undoIsKeepable(selected)) return null;
  const { store, space, paths } = place;
  const replaced: CheckpointFileEntry[] = [];
  for (const { relPath } of selected) {
    const located = paths.locate(space.toAbs(relPath), manifest.roots ?? []);
    const coverage =
      located.status === "tracked" &&
      capturePreImage({
        filePath: relPath,
        options: { requireRestorable: true },
        located,
        manifest: { ...manifest, files: replaced },
        paths,
        store,
        sink: { push: (entry) => replaced.push(entry), flush: () => undefined }
      });
    if (!coverage || coverage.status !== "captured") {
      store.removeSnapshots(manifest.runId, replaced);
      return null;
    }
  }
  return replaced;
}

/** Keeps a finished undo redoable: `replaced` learns what the undo left, so a later write is recognised. */
export function keepUndone(
  manifest: CheckpointManifest,
  space: RestoreSpace,
  file: UndoneFile
): void {
  const cache = new FingerprintCache();
  for (const entry of file.replaced) {
    entry.postWrite = cache.fingerprint(space.toAbs(entry.relPath));
  }
  manifest.undone = [...(manifest.undone ?? []), file];
}

/** The paths a redo would overwrite although something wrote them after the undo. */
export function changedSinceUndo(space: RestoreSpace, file: UndoneFile): string[] {
  const cache = new FingerprintCache();
  return file.replaced
    .filter(
      (entry) =>
        entry.postWrite && !fingerprintMatches(entry.postWrite, space.toAbs(entry.relPath), cache)
    )
    .map((entry) => entry.relPath);
}

/** Puts the undone change of `relPath` back; the run lists the file as changed again. */
export function redoRunFile(
  place: RedoPlace,
  manifest: CheckpointManifest,
  relPath: string
): RevertFileResult | { error: string } {
  const { store, space } = place;
  const file = findUndone(manifest, relPath, space);
  if (!file) return { error: `the undone change of ${relPath} is no longer stored` };
  const { outcomes, failures } = restoreEntriesInOrder(space, file.replaced, {
    preserveSnapshots: true
  });
  if (failures.length > 0) {
    return { error: failures.map((f) => `${f.entry.relPath}: ${f.message}`).join("; ") };
  }
  const key = space.keyOf(relPath);
  const primary = file.replaced.find((entry) => space.keyOf(entry.relPath) === key);
  manifest.files = [...manifest.files, ...file.entries];
  manifest.undone = manifest.undone?.filter((other) => other !== file) ?? [];
  store.write(manifest);
  store.removeSnapshots(manifest.runId, file.replaced);
  return {
    runId: manifest.runId,
    relPath: file.path,
    outcome: primary && outcomes.get(primary) !== "restored" ? "deleted" : "restored",
    paths: [...new Set(file.replaced.map((entry) => entry.relPath))],
    remainingFiles: new Set(manifest.files.map((entry) => entry.relPath)).size,
    redoable: false
  };
}
