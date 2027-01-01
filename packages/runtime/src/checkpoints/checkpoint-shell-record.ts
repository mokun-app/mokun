/**
 * Shell changes → checkpoint entries. A settled shell command's observed
 * changes (`shell-ghost-snapshot.ts`) become ORDINARY entries of the current
 * run, so Files Changed lists them and Undo / rewind restore them through the
 * one restore path — there is no second undo.
 *
 *  - created → `existed: false` (undo deletes it);
 *  - modified / deleted with a staged pre-image → a copied file or link entry
 *    (the staged file is adopted into the run dir by rename, not copied);
 *  - modified / deleted without one → an honest NOT-restorable row.
 *
 * A path the run already recorded (a tool write, an earlier command) keeps
 * its earlier entry: that pre-image is older, so it restores this change too.
 */

import { copyFileSync, lstatSync, mkdirSync, readlinkSync, renameSync } from "node:fs";
import path from "node:path";

import {
  isEntryRestorable,
  snapshotFileName,
  type CheckpointFileEntry
} from "./checkpoint-entry.js";
import { FingerprintCache } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import type { RelocationHost } from "./checkpoint-relocate.js";
import type {
  CheckpointManifest,
  ShellObservedChange,
  ShellRecordResult
} from "./checkpoint-types.js";

export type ShellRecordHost = Pick<RelocationHost, "runDir" | "uniqueName" | "push" | "flush">;
export type ShellRecordPaths = Pick<CheckpointPathSpace, "keyOf" | "locate">;

function adoptPreImage(runDir: string, name: string, staged: string): void {
  mkdirSync(runDir, { recursive: true });
  const target = path.join(runDir, name);
  try {
    renameSync(staged, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    copyFileSync(staged, target);
  }
}

function entryFor(
  host: ShellRecordHost,
  manifest: CheckpointManifest,
  relPath: string,
  change: ShellObservedChange
): CheckpointFileEntry {
  if (change.change === "created") return { relPath, existed: false };
  if (!change.preImage) return { relPath, existed: true };
  if (lstatSync(change.preImage).isSymbolicLink()) {
    return { relPath, existed: true, kind: "symlink", linkTarget: readlinkSync(change.preImage) };
  }
  const snapshot = snapshotFileName(host.uniqueName(relPath));
  adoptPreImage(host.runDir(manifest), snapshot, change.preImage);
  return { relPath, existed: true, kind: "file", snapshot };
}

/**
 * Record observed shell changes into the run `manifest()` opens (lazily —
 * a command that changed nothing never opens a run). Never throws per path:
 * a pre-image that cannot be adopted becomes a not-restorable row.
 */
export function recordShellObservedChanges(
  host: ShellRecordHost,
  paths: ShellRecordPaths,
  manifest: () => CheckpointManifest,
  changes: readonly ShellObservedChange[]
): ShellRecordResult {
  const result: ShellRecordResult = { changed: 0, undoable: 0 };
  if (changes.length === 0) return result;
  const run = manifest();
  const cache = new FingerprintCache();
  const recorded = new Map(run.files.map((entry) => [paths.keyOf(entry.relPath), entry]));
  for (const change of changes) {
    const located = paths.locate(change.absPath);
    if (located.status !== "tracked") continue;
    const relPath = located.entryPath;
    const key = paths.keyOf(relPath);
    const prior = recorded.get(key);
    result.changed += 1;
    if (prior) {
      prior.shellWrite = cache.fingerprint(change.absPath);
      // What the run wrote itself stays its work, also once git brings the same path.
      if (!change.broughtByGit) delete prior.broughtByGit;
      if (isEntryRestorable(prior)) result.undoable += 1;
      continue;
    }
    let entry: CheckpointFileEntry;
    try {
      entry = entryFor(host, run, relPath, change);
    } catch (error) {
      console.warn("[checkpoint] shell pre-image adoption failed:", relPath, error);
      entry = { relPath, existed: true };
    }
    entry.shellWrite = cache.fingerprint(change.absPath);
    if (change.broughtByGit) entry.broughtByGit = true;
    host.push(run, entry, located.extraRoot, undefined);
    recorded.set(key, entry);
    if (isEntryRestorable(entry)) result.undoable += 1;
  }
  host.flush();
  return result;
}

/** One short line for the shell result; undefined when nothing changed. */
export function formatShellCheckpointNote(
  result: ShellRecordResult,
  extra: { omitted?: number; untrackedUnknown?: number } = {}
): string | undefined {
  const omitted = extra.omitted ?? 0;
  const total = result.changed + omitted;
  if (total === 0) return undefined;
  const lost = total - result.undoable;
  const files = `${total} workspace file${total === 1 ? "" : "s"}`;
  if (lost === 0) {
    return `[checkpoint] This command changed ${files}; recorded in Files Changed and undoable (Undo / rewind).`;
  }
  return `[checkpoint] This command changed ${files}; ${result.undoable} undoable, ${lost} NOT restorable (over the snapshot budget).`;
}

/** Line for a command whose snapshot could not be taken. */
export function formatShellCheckpointUnavailable(reason: string): string {
  return `[checkpoint] File changes by this command were not snapshotted (${reason.slice(0, 120)}) — they cannot be undone.`;
}
