/**
 * Recording side of the checkpoint plane: the pre-image captured before a
 * write (`capturePreImage`) and the post-write fingerprints that make a model
 * revert conflict-checked (`fingerprintPostWrite`).
 */

import { copyFileSync, constants as fsConstants, mkdirSync } from "node:fs";
import path from "node:path";

import {
  isEntryRestorable,
  snapshotFileName,
  type CheckpointFileEntry
} from "./checkpoint-entry.js";
import { FingerprintCache } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import { planPreImage } from "./checkpoint-preimage.js";
import type { TrackedPath } from "./checkpoint-relocate.js";
import type { CheckpointRunStore } from "./checkpoint-run-store.js";
import type { RestoreSpace } from "./checkpoint-restore.js";
import type {
  CheckpointCoverage,
  CheckpointManifest,
  RecordBeforeWriteOptions
} from "./checkpoint-types.js";

/** How a recorded entry joins the active manifest, and when the manifest is persisted. */
export interface ManifestSink {
  push(entry: CheckpointFileEntry): void;
  flush(): void;
}

/**
 * Snapshot a located write subject's pre-image into the run (COPY strategy;
 * first write per path wins). Directories are captured as a bounded tree of
 * entries, symlinks as links. The coverage says what was secured.
 */
export function capturePreImage(args: {
  filePath: string;
  options: RecordBeforeWriteOptions;
  located: TrackedPath;
  manifest: CheckpointManifest;
  paths: CheckpointPathSpace;
  store: CheckpointRunStore;
  sink: ManifestSink;
}): CheckpointCoverage {
  const { filePath, options, located, manifest, paths, store, sink } = args;
  const failed = (reason: string): CheckpointCoverage => ({
    status: "failed",
    path: filePath,
    reason
  });
  const relPath = located.entryPath;
  const key = paths.keyOf(relPath);
  const keys = manifest.files.map((entry) => paths.keyOf(entry.relPath));
  const prior = manifest.files[keys.indexOf(key)];
  if (prior) {
    return isEntryRestorable(prior)
      ? { status: "captured", path: filePath }
      : failed("pre-image was not captured earlier in this run");
  }
  const recorded = new Set(keys);
  const plan = planPreImage(located.abs, relPath, located.space, (rel) =>
    recorded.has(paths.keyOf(rel))
  );
  if (!plan.ok) {
    if (!options.requireRestorable) {
      sink.push({ relPath, existed: true });
      sink.flush();
    }
    return failed(plan.reason);
  }
  const runDir = store.runDir(manifest.runId);
  for (const { entry, source } of plan.entries) {
    if (source) {
      const snapshotName = snapshotFileName(store.uniqueName(entry.relPath));
      mkdirSync(runDir, { recursive: true });
      // Kernel copy (a clone where the volume supports it) — never buffered in memory.
      copyFileSync(source, path.join(runDir, snapshotName), fsConstants.COPYFILE_FICLONE);
      entry.snapshot = snapshotName;
    }
    sink.push(entry);
  }
  sink.flush();
  return { status: "captured", path: filePath };
}

/**
 * Stamp the current on-disk fingerprint on every entry owned by `filePaths`.
 * Returns the tracked paths that owned at least one entry.
 */
export function fingerprintPostWrite(
  manifest: CheckpointManifest,
  filePaths: readonly string[],
  paths: CheckpointPathSpace,
  space: RestoreSpace
): string[] {
  const cache = new FingerprintCache();
  const recorded: string[] = [];
  for (const filePath of filePaths) {
    const located = paths.locate(filePath, manifest.roots ?? []);
    if (located.status !== "tracked") continue;
    const subjectKey = paths.keyOf(located.entryPath);
    let owned = false;
    for (const entry of manifest.files) {
      const key = paths.keyOf(entry.relPath);
      if (key !== subjectKey && !key.startsWith(subjectKey + path.sep)) continue;
      // Per path, fault tolerant: one bad path never aborts the batch, and an
      // unverifiable fingerprint (no hash) never matches — revert fails closed.
      try {
        entry.postWrite = cache.fingerprint(space.toAbs(entry.relPath));
      } catch (error) {
        console.warn("[checkpoint] post-write fingerprint failed:", entry.relPath, error);
        entry.postWrite = { exists: true };
      }
      owned = true;
    }
    if (owned) recorded.push(located.entryPath);
  }
  return recorded;
}
