/**
 * The files a rewind would overwrite although something other than this chat
 * wrote them last: a foreign editor, another chat, a generator. A path counts as
 * Mokun's own while it holds what any run in the unwound range left there. Only
 * file contents are compared: a folder's stamp goes stale with every later
 * write into it.
 */

import path from "node:path";

import { lstatOrNull, type CheckpointFileEntry, type Fingerprint } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import { runAuthor } from "./checkpoint-file-history.js";
import { resolveSubjectClosure, type RestoreSpace } from "./checkpoint-restore.js";
import type { RewindHost } from "./checkpoint-rewind.js";
import type { CheckpointManifest } from "./checkpoint-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

interface PathRecord {
  relPath: string;
  abs: string;
  /** What the runs left at the path. */
  left: Fingerprint[];
  /** The pre-image of the oldest run in the range, which the rewind writes. */
  target?: string;
}

/** The run ids of the range `runId` unwinds, newest first (`rewindRunsTo` walks the same one). */
export function runsDownTo(host: Pick<RewindHost, "listRuns">, runId: string): string[] {
  const targetTs = Number(runId.split("-")[1] ?? Number.NaN);
  const ids: string[] = [];
  for (const run of host.listRuns()) {
    if (run.runId !== runId && !(Number.isFinite(targetTs) && run.startedAt >= targetTs)) break;
    ids.push(run.runId);
  }
  return ids;
}

function stampsOf(entry: CheckpointFileEntry): Fingerprint[] {
  return [entry.postWrite, entry.shellWrite].filter(
    (left): left is Fingerprint =>
      left !== undefined &&
      (!left.exists || (left.sha256 !== undefined && !left.sha256.startsWith("tree:")))
  );
}

function collect(
  records: Map<string, PathRecord>,
  manifest: CheckpointManifest,
  space: RestoreSpace
): void {
  // Newest entry first, so `target` ends as the pre-image restored last.
  for (const entry of [...manifest.files].reverse()) {
    const key = space.keyOf(entry.relPath);
    const record = records.get(key) ?? {
      relPath: entry.relPath,
      abs: space.toAbs(entry.relPath),
      left: []
    };
    record.left.push(...stampsOf(entry));
    if (entry.snapshot) record.target = path.join(space.runDir, entry.snapshot);
    else delete record.target;
    records.set(key, record);
  }
}

/** Something else wrote the path, and the rewind would lose what it wrote. */
function holdsForeignContent(record: PathRecord, cache: FingerprintCache): boolean {
  const stat = lstatOrNull(record.abs);
  if (!stat || stat.isDirectory()) return false;
  if (!record.left.some((left) => left.exists)) return false;
  if (record.left.some((left) => fingerprintMatches(left, record.abs, cache))) return false;
  return !(
    record.target && fingerprintMatches(cache.fingerprint(record.target), record.abs, cache)
  );
}

/**
 * What undoing `relPath` of one run would overwrite. A rewind leaves the user's own later
 * saves in place, this undo writes over them, so here they count as someone else's; the undo
 * of a user's change refuses by itself.
 */
export function changedUnder(host: RewindHost, runId: string, relPath: string): string[] {
  const manifest = host.store.read(runId);
  if (!manifest || runAuthor(manifest) === "user") return [];
  const { keyOf } = host.restoreSpace(manifest);
  const touched = resolveSubjectClosure(manifest.files, [relPath], keyOf);
  const keys = new Set(touched.map((entry) => keyOf(entry.relPath)));
  const agentRun = (run: CheckpointManifest) => runAuthor(run) === "mokun";
  return changedSinceRuns(host, runId, agentRun).filter((entryPath) => keys.has(keyOf(entryPath)));
}

/** Entry paths in the range of `runId` whose content none of its `counted` runs left there. */
export function changedSinceRuns(
  host: RewindHost,
  runId: string,
  counted: (run: CheckpointManifest) => boolean = () => true
): string[] {
  const records = new Map<string, PathRecord>();
  for (const id of runsDownTo(host, runId)) {
    const manifest = host.store.read(id);
    if (!manifest || !counted(manifest)) continue;
    try {
      collect(records, manifest, host.restoreSpace(manifest));
    } catch (error) {
      // A path outside the authorized roots: its restore refuses, so nothing is lost.
      noteSuppressedError("checkpoint-changed-since.collect", error, "probe");
    }
  }
  const cache = new FingerprintCache();
  return [...records.values()]
    .filter((record) => holdsForeignContent(record, cache))
    .map((record) => record.relPath);
}
