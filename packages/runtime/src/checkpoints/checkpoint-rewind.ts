/**
 * Undo side of the checkpoint plane: what a run rewind or a single-file undo
 * restores, and the results they report. The manager owns the stores and the
 * active run; these functions only read a manifest and restore its entries.
 */

import { isEntryRestorable, lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { holdsPreImage } from "./checkpoint-before-state.js";
import { FingerprintCache } from "./checkpoint-fingerprint.js";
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
import {
  captureBeforeUndo,
  keepUndone,
  undoIsKeepable,
  type RedoPlace
} from "./checkpoint-file-redo.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import { forgetRewound, rewoundManifest } from "./checkpoint-rewind-undo.js";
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
  place: RedoPlace,
  manifest: CheckpointManifest,
  held: readonly string[],
  undoable: boolean
): {
  result: RewindResult;
  retained: CheckpointFileEntry[];
  replaced: CheckpointFileEntry[] | null;
} {
  const { space } = place;
  const leftAlone = heldEntries(manifest, held, (entryPath) => space.keyOf(entryPath));
  const skipped = new Set([...supersededEntries(manifest, space), ...leftAlone]);
  const selected = manifest.files.filter((entry) => !skipped.has(entry));
  const captured = undoable ? captureBeforeUndo(place, manifest, selected) : null;
  const { outcomes, failures } = restoreEntriesInOrder(space, selected, {
    preserveSnapshots: captured !== null
  });
  const replaced = failures.length === 0 ? captured : null;
  if (!replaced && captured) place.store.removeSnapshots(manifest.runId, captured);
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
    undoable: replaced !== null,
    ...(failed.length > 0 ? { incomplete: true } : {})
  };
  return { result, retained: [...failed, ...leftAlone.filter(isEntryRestorable)], replaced };
}

/** What a rewind needs from the manager. */
export interface RewindHost {
  store: CheckpointRunStore;
  /** This conversation's runs, newest first. */
  listRuns(): CheckpointRunInfo[];
  restoreSpace(manifest: CheckpointManifest): RestoreSpace;
  paths: CheckpointPathSpace;
  /** The run now reads as `manifest`; null once consumed. */
  rewritten(runId: string, manifest: CheckpointManifest | null): void;
}

/**
 * Restore one run and consume it, or keep the entries a later attempt may still
 * restore. With `undoable` the run also keeps what the rewind replaced, where
 * that can be stored.
 */
export function rewindRun(
  host: RewindHost,
  manifest: CheckpointManifest,
  held: readonly string[] = [],
  undoable = false
): RewindResult {
  const space = host.restoreSpace(manifest);
  const place = { store: host.store, space, paths: host.paths };
  const { result, retained, replaced } = restoreRunManifest(place, manifest, held, undoable);
  if (replaced) {
    const kept = manifest.files.filter((entry) => retained.includes(entry));
    host.store.write(rewoundManifest(manifest, space, kept, replaced));
    host.rewritten(manifest.runId, null);
    return result;
  }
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
 * The rewind can be put back as a whole or not at all: one run whose replaced
 * state cannot be stored drops what the others stored.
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
    const undoable = results.every((run) => run.undoable) && undoIsKeepable(manifest.files);
    const result = rewindRun(host, manifest, [...held, ...kept], undoable);
    result.errors = result.errors.filter((line) => !reported.has(line));
    result.errors.forEach((line) => reported.add(line));
    result.kept = result.kept.filter((relPath) => !reportedKept.has(relPath));
    result.kept.forEach((relPath) => reportedKept.add(relPath));
    results.push(result);
    if (result.runId === runId || result.incomplete) break;
  }
  if (results.some((run) => !run.undoable)) {
    forgetRewound(
      host.store,
      results.filter((run) => run.undoable).map((run) => run.runId)
    );
    for (const run of results) run.undoable = false;
  }
  return results;
}

/** What `rewindRunsTo` would change on disk, read only: the files, and whether that could be undone. */
export function previewRewind(
  host: RewindHost,
  runId: string
): { files: string[]; undoable: boolean } {
  const files = new Map<string, { entry: CheckpointFileEntry; space: RestoreSpace }>();
  const held: string[] = [];
  let undoable = true;
  for (const id of runsDownTo(host, runId)) {
    const manifest = host.store.read(id);
    if (!manifest) continue;
    const space = host.restoreSpace(manifest);
    if (id !== runId && runAuthor(manifest) === "user") {
      // A path a newer run changed holds the user's version again once that run is undone.
      const written = manifest.files.filter((entry) => entry.postWrite);
      const returning = written.map((entry) => space.keyOf(entry.relPath));
      held.push(...userHeldKeys(manifest, space), ...returning.filter((key) => files.has(key)));
      continue;
    }
    const leftAlone = heldEntries(manifest, held, (entryPath) => space.keyOf(entryPath));
    // Newest entry first, so each path ends on the pre-image that is restored last.
    for (const entry of [...manifest.files].reverse()) {
      if (isEntryRestorable(entry) && !leftAlone.includes(entry))
        files.set(space.keyOf(entry.relPath), { entry, space });
    }
    undoable &&= undoIsKeepable(manifest.files);
  }
  const cache = new FingerprintCache();
  const changing = [...files.values()].filter(
    ({ entry, space }) => !holdsPreImage(space, entry, cache)
  );
  return { files: changing.map(({ entry }) => entry.relPath).sort(), undoable };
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
