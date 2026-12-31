/** Which files of a run already hold what they held before it, without this run's own undo. */

import path from "node:path";

import { lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { RestoreSpace } from "./checkpoint-restore.js";
import type { RewindHost } from "./checkpoint-rewind.js";
import type { CheckpointManifest } from "./checkpoint-types.js";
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
function firstEntries(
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

/**
 * The files of `runId` whose change is gone from the disk: each holds a state from before the
 * run, this one's or an earlier run's (a discard returns to the last commit, which can be
 * older than what the run found).
 */
export function discardedFiles(host: RewindHost, runId: string): string[] {
  const manifest = host.store.read(runId);
  if (!manifest) return [];
  const cache = new FingerprintCache();
  const waiting = firstEntries(manifest, host.restoreSpace(manifest));
  const found: string[] = [];
  const runs = host.listRuns();
  const from = runs.findIndex((run) => run.runId === runId);
  for (const run of from < 0 ? [] : runs.slice(from)) {
    if (waiting.size === 0) break;
    const earlier = run.runId === runId ? manifest : host.store.read(run.runId);
    if (!earlier) continue;
    const space = host.restoreSpace(earlier);
    for (const [key, entry] of firstEntries(earlier, space)) {
      const own = waiting.get(key);
      if (!own || !holdsPreImage(space, entry, cache)) continue;
      found.push(own.relPath);
      waiting.delete(key);
    }
  }
  return found.sort();
}
