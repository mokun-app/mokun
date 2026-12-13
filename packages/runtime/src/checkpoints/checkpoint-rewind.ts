/**
 * Undo side of the checkpoint plane: what a run rewind or a single-file undo
 * restores, and the results they report. The manager owns the stores and the
 * active run; these functions only read a manifest and restore its entries.
 */

import { isEntryRestorable, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { supersededEntries } from "./checkpoint-user-conflicts.js";
import {
  resolveSubjectClosure,
  restoreEntriesInOrder,
  type RestoreOutcome,
  type RestoreSpace
} from "./checkpoint-restore.js";
import { runHasContent, type CheckpointRunStore } from "./checkpoint-run-store.js";
import type { CheckpointManifest, RevertFileResult, RewindResult } from "./checkpoint-types.js";

/**
 * Restore every entry of a run. `retained` are the entries a later attempt may
 * still restore (an uncaptured pre-image can never come back). A user change
 * whose path a later write replaced is consumed untouched: its pre-image
 * would discard that write.
 */
export function restoreRunManifest(
  space: RestoreSpace,
  manifest: CheckpointManifest
): { result: RewindResult; retained: CheckpointFileEntry[] } {
  const superseded = new Set(supersededEntries(manifest, space));
  const { outcomes, failures } = restoreEntriesInOrder(
    space,
    manifest.files.filter((entry) => !superseded.has(entry))
  );
  const reported = [...manifest.files].reverse();
  const result: RewindResult = {
    runId: manifest.runId,
    label: manifest.label,
    restored: reported.filter((e) => outcomes.get(e) === "restored").map((e) => e.relPath),
    deleted: reported.filter((e) => outcomes.get(e) === "deleted").map((e) => e.relPath),
    errors: failures.map(({ entry, message }) => `${entry.relPath} (${message})`),
    shellRan: manifest.shellRan === true
  };
  return { result, retained: failures.map((f) => f.entry).filter(isEntryRestorable) };
}

/** The entries one path's undo covers (a directory brings its tree, a move both ends), or why it cannot. */
function selectFileUndo(
  manifest: CheckpointManifest,
  relPath: string,
  space: RestoreSpace
): { selected: CheckpointFileEntry[] } | { error: string } {
  const selected = resolveSubjectClosure(manifest.files, [relPath], (entryPath) =>
    space.keyOf(entryPath)
  );
  if (selected.length === 0) return { error: `${relPath} was not changed by this run` };
  const replaced = supersededEntries(manifest, space).find((entry) => selected.includes(entry));
  if (replaced) {
    return {
      error: `${replaced.relPath} was changed after this change — undoing it would discard the newer version`
    };
  }
  const unrestorable = selected.find((entry) => !isEntryRestorable(entry));
  if (unrestorable) {
    return { error: `${unrestorable.relPath} pre-image was not captured — not restorable` };
  }
  return { selected };
}

/**
 * Undo ONE path of a run, leaving the rest of the run untouched; consumed
 * entries leave the review list and an emptied run leaves the store.
 */
export function undoRunFile(
  store: CheckpointRunStore,
  space: RestoreSpace,
  manifest: CheckpointManifest,
  relPath: string
): RevertFileResult | { error: string } {
  const undo = selectFileUndo(manifest, relPath, space);
  if ("error" in undo) return undo;
  const { selected } = undo;
  const { outcomes, failures } = restoreEntriesInOrder(space, selected);
  const consumed = selected.filter((entry) => outcomes.has(entry));
  manifest.files = manifest.files.filter((entry) => !consumed.includes(entry));
  store.removeSnapshots(manifest.runId, consumed);
  try {
    if (!runHasContent(manifest)) store.remove(manifest.runId);
    else store.write(manifest);
  } catch (error) {
    console.warn("[checkpoint] revertFile manifest update failed:", error);
  }
  if (failures.length > 0) {
    return { error: failures.map((f) => `${f.entry.relPath}: ${f.message}`).join("; ") };
  }
  return describeFileUndo(manifest, relPath, selected, outcomes, (entryPath) =>
    space.keyOf(entryPath)
  );
}

/** The undo report for `selected`, read after the consumed entries left `manifest`. */
function describeFileUndo(
  manifest: CheckpointManifest,
  relPath: string,
  selected: readonly CheckpointFileEntry[],
  outcomes: ReadonlyMap<CheckpointFileEntry, RestoreOutcome>,
  keyOf: (entryPath: string) => string
): RevertFileResult {
  const key = keyOf(relPath);
  const primary = selected.find((entry) => keyOf(entry.relPath) === key) ?? selected[0]!;
  return {
    runId: manifest.runId,
    relPath: primary.relPath,
    outcome: outcomes.get(primary) === "deleted" || !primary.existed ? "deleted" : "restored",
    paths: Array.from(new Set(selected.map((entry) => entry.relPath))),
    remainingFiles: new Set(manifest.files.map((entry) => entry.relPath)).size
  };
}
