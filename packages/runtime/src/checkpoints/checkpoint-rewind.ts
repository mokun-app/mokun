/**
 * Undo side of the checkpoint plane: what a run rewind or a single-file undo
 * restores, and the results they report. The manager owns the stores and the
 * active run; these functions only read a manifest and restore its entries.
 */

import { isEntryRestorable, lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { runsDownTo } from "./checkpoint-changed-since.js";
import { runAuthor } from "./checkpoint-file-history.js";
import {
  heldEntries,
  supersededEntries,
  undoBlockingEntries,
  userHeldKeys
} from "./checkpoint-user-conflicts.js";
import {
  resolveSubjectClosure,
  restoreEntriesInOrder,
  type RestoreOutcome,
  type RestoreSpace
} from "./checkpoint-restore.js";
import { captureBeforeUndo, keepUndone, type RedoPlace } from "./checkpoint-file-redo.js";
import { runIsKept, type CheckpointRunStore } from "./checkpoint-run-store.js";
import type {
  CheckpointManifest,
  CheckpointRunInfo,
  RevertFileResult,
  RewindResult
} from "./checkpoint-types.js";

/** A file the run created that is gone already: leaving its entry alone loses nothing. */
function alreadyGone(space: RestoreSpace, entry: CheckpointFileEntry): boolean {
  if (entry.existed) return false;
  try {
    return lstatOrNull(space.toAbs(entry.relPath)) === null;
  } catch (error) {
    noteSuppressedError("checkpoint-rewind.alreadyGone", error, "probe");
    return false;
  }
}

/**
 * Restore every entry of a run. `retained` are the entries a later attempt may
 * still restore (an uncaptured pre-image can never come back): the failed ones,
 * and those over a path `held` by a newer change of the user's, whose
 * pre-image would discard it now. A user change whose path a later write
 * replaced is consumed untouched.
 */
function restoreRunManifest(
  space: RestoreSpace,
  manifest: CheckpointManifest,
  held: readonly string[] = []
): { result: RewindResult; retained: CheckpointFileEntry[] } {
  const leftAlone = heldEntries(manifest, held, (entryPath) => space.keyOf(entryPath));
  const skipped = new Set([...supersededEntries(manifest, space), ...leftAlone]);
  const { outcomes, failures } = restoreEntriesInOrder(
    space,
    manifest.files.filter((entry) => !skipped.has(entry))
  );
  const reported = [...manifest.files].reverse();
  const keptForUser = leftAlone.filter((e) => !alreadyGone(space, e)).map((e) => e.relPath);
  const failed = failures.map((f) => f.entry).filter(isEntryRestorable);
  const result: RewindResult = {
    runId: manifest.runId,
    label: manifest.label,
    restored: reported.filter((e) => outcomes.get(e) === "restored").map((e) => e.relPath),
    deleted: reported.filter((e) => outcomes.get(e) === "deleted").map((e) => e.relPath),
    errors: failures.map(({ entry, message }) => `${entry.relPath} (${message})`),
    kept: [...new Set(keptForUser)],
    shellRan: manifest.shellRan === true,
    ...(failed.length > 0 ? { incomplete: true } : {})
  };
  return { result, retained: [...failed, ...leftAlone.filter(isEntryRestorable)] };
}

/** What a rewind needs from the manager. */
export interface RewindHost {
  store: CheckpointRunStore;
  /** This conversation's runs, newest first. */
  listRuns(): CheckpointRunInfo[];
  restoreSpace(manifest: CheckpointManifest): RestoreSpace;
  /** The run now reads as `manifest`; null once consumed. */
  rewritten(runId: string, manifest: CheckpointManifest | null): void;
}

/** Restore one run and consume it, or keep the entries a later attempt may still restore. */
export function rewindRun(
  host: RewindHost,
  manifest: CheckpointManifest,
  held: readonly string[] = []
): RewindResult {
  const { result, retained } = restoreRunManifest(host.restoreSpace(manifest), manifest, held);
  if (retained.length > 0) {
    const keep = new Set(retained);
    const kept = { ...manifest, files: manifest.files.filter((e) => keep.has(e)) };
    host.store.write(kept);
    // A run kept only for held paths takes no further writes.
    host.rewritten(manifest.runId, result.incomplete ? kept : null);
    return result;
  }
  host.store.remove(manifest.runId);
  host.rewritten(manifest.runId, null);
  return result;
}

/**
 * Unwind the agent's runs from the newest down to (and including) `runId`. Run
 * ids encode their start timestamp, so runs newer than the target are unwound
 * even when the target itself wrote no files. Changes of the user's own stay,
 * on disk and in the store, and the paths they still hold are left alone, as are
 * the entry paths in `keep`. Stops at a run that could not be fully restored.
 */
export function rewindRunsTo(
  host: RewindHost,
  runId: string,
  keep: readonly string[] = []
): RewindResult[] {
  const results: RewindResult[] = [];
  const held: string[] = [];
  const reported = new Set<string>();
  const reportedKept = new Set<string>();

  for (const id of runsDownTo(host, runId)) {
    const manifest = host.store.read(id);
    if (!manifest) continue;
    const space = host.restoreSpace(manifest);
    if (id !== runId && runAuthor(manifest) === "user") {
      // Read here: the newer agent runs are restored, so the disk is as this change saw it.
      held.push(...userHeldKeys(manifest, space));
      continue;
    }
    const kept = keep.map((entryPath) => space.keyOf(entryPath));
    const result = rewindRun(host, manifest, [...held, ...kept]);
    result.errors = result.errors.filter((line) => !reported.has(line));
    result.errors.forEach((line) => reported.add(line));
    result.kept = result.kept.filter((relPath) => !reportedKept.has(relPath));
    result.kept.forEach((relPath) => reportedKept.add(relPath));
    results.push(result);
    if (result.runId === runId || result.incomplete) break;
  }
  return results;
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
  const replaced = undoBlockingEntries(manifest, space).find((entry) => selected.includes(entry));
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
 * entries leave the review list, and an emptied run with nothing to redo leaves
 * the store.
 */
export function undoRunFile(
  place: RedoPlace,
  manifest: CheckpointManifest,
  relPath: string
): RevertFileResult | { error: string } {
  const { store, space } = place;
  const undo = selectFileUndo(manifest, relPath, space);
  if ("error" in undo) return undo;
  const { selected } = undo;
  const replaced = captureBeforeUndo(place, manifest, selected);
  const { outcomes, failures } = restoreEntriesInOrder(space, selected, {
    preserveSnapshots: replaced !== null
  });
  const consumed = selected.filter((entry) => outcomes.has(entry));
  manifest.files = manifest.files.filter((entry) => !consumed.includes(entry));
  const redoable = replaced !== null && failures.length === 0;
  if (redoable) keepUndone(manifest, space, { path: relPath, entries: selected, replaced });
  else store.removeSnapshots(manifest.runId, [...consumed, ...(replaced ?? [])]);
  try {
    if (!runIsKept(manifest)) store.remove(manifest.runId);
    else store.write(manifest);
  } catch (error) {
    console.warn("[checkpoint] revertFile manifest update failed:", error);
  }
  if (failures.length > 0) {
    return { error: failures.map((f) => `${f.entry.relPath}: ${f.message}`).join("; ") };
  }
  const report = describeFileUndo(manifest, relPath, selected, outcomes, (entryPath) =>
    space.keyOf(entryPath)
  );
  return { ...report, redoable };
}

/** The undo report for `selected`, read after the consumed entries left `manifest`. */
function describeFileUndo(
  manifest: CheckpointManifest,
  relPath: string,
  selected: readonly CheckpointFileEntry[],
  outcomes: ReadonlyMap<CheckpointFileEntry, RestoreOutcome>,
  keyOf: (entryPath: string) => string
): Omit<RevertFileResult, "redoable"> {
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
