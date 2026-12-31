/** Which files of a run already hold what they held before it, without this run's own undo. */

import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { lstatOrNull, type CheckpointFileEntry, type Fingerprint } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { RestoreSpace } from "./checkpoint-restore.js";
import type { RewindHost } from "./checkpoint-rewind.js";
import type { CheckpointManifest, DiscardedFile } from "./checkpoint-types.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * The path holds the entry's pre-image right now. False for a moved, relocated, linked or
 * folder pre-image and for a path outside the roots: those are never called unchanged.
 */
export function holdsPreImage(
  space: RestoreSpace,
  entry: CheckpointFileEntry,
  cache: FingerprintCache
): boolean {
  try {
    const abs = space.toAbs(entry.relPath);
    if (!entry.existed) return lstatOrNull(abs) === null;
    if (!entry.snapshot) return false;
    return fingerprintMatches(
      cache.fingerprint(path.join(space.runDir, entry.snapshot)),
      abs,
      cache
    );
  } catch (error) {
    noteSuppressedError("checkpoint-before-state.holdsPreImage", error, "probe");
    return false;
  }
}

/** The first entry of each path: its pre-image is the state before the run. */
export function firstEntries(
  manifest: CheckpointManifest,
  space: RestoreSpace
): Map<string, CheckpointFileEntry> {
  const first = new Map<string, CheckpointFileEntry>();
  for (const entry of manifest.files) {
    const key = space.keyOf(entry.relPath);
    if (!first.has(key)) first.set(key, entry);
  }
  return first;
}

/** What the run's writes left at the path, in entry order. */
function leftAt(manifest: CheckpointManifest, space: RestoreSpace, key: string): Fingerprint[] {
  return manifest.files
    .filter((entry) => space.keyOf(entry.relPath) === key)
    .flatMap((entry) => [entry.postWrite, entry.shellWrite])
    .filter((left): left is Fingerprint => left !== undefined);
}

/** The path is as the run itself left it, also when that is a state from before: nobody took the change back. */
function standsAsLeft(
  manifest: CheckpointManifest,
  space: RestoreSpace,
  change: CheckpointFileEntry,
  cache: FingerprintCache
): boolean {
  const key = space.keyOf(change.relPath);
  const last = manifest.files.findLast((entry) => space.keyOf(entry.relPath) === key) ?? change;
  try {
    const abs = space.toAbs(last.relPath);
    if (last.trash || last.movedTo) return lstatOrNull(abs) === null;
    return [last.postWrite, last.shellWrite].some(
      (left) => left !== undefined && fingerprintMatches(left, abs, cache)
    );
  } catch (error) {
    noteSuppressedError("checkpoint-before-state.standsAsLeft", error, "probe");
    return false;
  }
}

/** The run wrote nothing to the path since the mark was made. */
function markHolds(
  manifest: CheckpointManifest,
  space: RestoreSpace,
  { path: marked, left }: DiscardedFile
): boolean {
  return isDeepStrictEqual(leftAt(manifest, space, space.keyOf(marked)), left);
}

/**
 * Keeps on every run that its change to `filePath` (absolute) was discarded, read right after
 * the discard: the disk shows it only until something writes the file again.
 */
export function noteDiscarded(host: RewindHost, filePath: string): void {
  for (const { runId } of host.listRuns()) {
    const manifest = host.store.read(runId);
    if (!manifest) continue;
    const space = host.restoreSpace(manifest);
    const inside = discardedFiles(host, runId).filter((relPath) =>
      isPathInsideRoot(filePath, space.toAbs(relPath))
    );
    if (inside.length === 0) continue;
    const others = (manifest.discarded ?? []).filter((mark) => !inside.includes(mark.path));
    const marks = inside.map((relPath) => ({
      path: relPath,
      left: leftAt(manifest, space, space.keyOf(relPath))
    }));
    manifest.discarded = [...others, ...marks];
    host.store.write(manifest);
    host.rewritten(runId, manifest);
  }
}

/**
 * The files of `runId` whose change is gone: discarded in the app, or each holds a state from before the
 * run, this one's or an earlier run's (a discard returns to the last commit, which can be
 * older than what the run found), that the run did not leave itself.
 */
export function discardedFiles(host: RewindHost, runId: string): string[] {
  const manifest = host.store.read(runId);
  if (!manifest) return [];
  const cache = new FingerprintCache();
  const own = host.restoreSpace(manifest);
  const waiting = firstEntries(manifest, own);
  const found: string[] = [];
  for (const mark of manifest.discarded ?? []) {
    if (markHolds(manifest, own, mark) && waiting.delete(own.keyOf(mark.path))) {
      found.push(mark.path);
    }
  }
  for (const [key, change] of waiting) {
    if (standsAsLeft(manifest, own, change, cache)) waiting.delete(key);
  }
  const runs = host.listRuns();
  const from = runs.findIndex((run) => run.runId === runId);
  for (const run of from < 0 ? [] : runs.slice(from)) {
    if (waiting.size === 0) break;
    const earlier = run.runId === runId ? manifest : host.store.read(run.runId);
    if (!earlier) continue;
    const space = host.restoreSpace(earlier);
    for (const [key, entry] of firstEntries(earlier, space)) {
      const change = waiting.get(key);
      if (!change || !holdsPreImage(space, entry, cache)) continue;
      found.push(change.relPath);
      waiting.delete(key);
    }
  }
  return found.sort();
}
