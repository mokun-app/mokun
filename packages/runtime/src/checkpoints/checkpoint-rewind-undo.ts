/**
 * The way back from a rewind. A rewound run stays stored, empty of changes,
 * with its entries and with the state the rewind replaced; putting the runs
 * back oldest first ends at the files as they were before the rewind. The next
 * run of the conversation drops them (`forgetRewound`).
 */

import type { CheckpointFileEntry } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import { restoreEntriesInOrder, type RestoreSpace } from "./checkpoint-restore.js";
import { runIsKept, type CheckpointRunStore } from "./checkpoint-run-store.js";
import type { CheckpointManifest } from "./checkpoint-types.js";

/** What putting rewound runs back needs from the manager. */
export interface RewoundHost {
  store: CheckpointRunStore;
  restoreSpace(manifest: CheckpointManifest): RestoreSpace;
}

export interface RewindUndoResult {
  /** Files put back to what the rewind replaced. */
  restored: string[];
  /** Files that could not be put back, each with its reason. */
  errors: string[];
}

/** The run as a rewind leaves it when it can be put back; `kept` are the entries still to be undone. */
export function rewoundManifest(
  manifest: CheckpointManifest,
  space: RestoreSpace,
  kept: CheckpointFileEntry[],
  replaced: CheckpointFileEntry[]
): CheckpointManifest {
  const cache = new FingerprintCache();
  for (const entry of replaced) {
    entry.postWrite = cache.fingerprint(space.toAbs(entry.relPath));
  }
  const { shellRan, ...rest } = manifest;
  return {
    ...rest,
    files: kept,
    rewound: { files: manifest.files, replaced, ...(shellRan ? { shellRan } : {}) }
  };
}

function rewoundRuns(host: RewoundHost, runIds: readonly string[]): CheckpointManifest[] {
  return runIds
    .map((runId) => host.store.read(runId))
    .filter((manifest): manifest is CheckpointManifest => manifest?.rewound !== undefined)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** The files something wrote after the rewind: putting it back would overwrite them. */
export function changedSinceRewind(host: RewoundHost, runIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const changed: string[] = [];
  const cache = new FingerprintCache();
  // Oldest first: its restore wrote a path last, so its stamp is what the rewind left there.
  for (const manifest of rewoundRuns(host, runIds)) {
    const space = host.restoreSpace(manifest);
    for (const { relPath, postWrite } of manifest.rewound?.replaced ?? []) {
      const key = space.keyOf(relPath);
      if (seen.has(key)) continue;
      seen.add(key);
      if (postWrite && !fingerprintMatches(postWrite, space.toAbs(relPath), cache)) {
        changed.push(relPath);
      }
    }
  }
  return changed;
}

/** Puts the files back and hands every run its changes again, so each can be undone as before. */
export function undoRewind(host: RewoundHost, runIds: readonly string[]): RewindUndoResult {
  const restored = new Set<string>();
  const errors: string[] = [];
  for (const manifest of rewoundRuns(host, runIds)) {
    const { rewound, ...rest } = manifest;
    if (!rewound) continue;
    const { outcomes, failures } = restoreEntriesInOrder(
      host.restoreSpace(manifest),
      rewound.replaced,
      { preserveSnapshots: true }
    );
    for (const entry of outcomes.keys()) restored.add(entry.relPath);
    errors.push(...failures.map(({ entry, message }) => `${entry.relPath} (${message})`));
    host.store.write({
      ...rest,
      files: rewound.files,
      ...(rewound.shellRan ? { shellRan: true } : {})
    });
    if (failures.length === 0) host.store.removeSnapshots(manifest.runId, rewound.replaced);
  }
  return { restored: [...restored], errors };
}

/** Drops what an undo of the rewind would need; a run holding nothing else leaves the store. */
export function forgetRewound(store: CheckpointRunStore, runIds: readonly string[]): void {
  for (const runId of runIds) {
    const manifest = store.read(runId);
    if (!manifest?.rewound) continue;
    const { rewound, ...rest } = manifest;
    if (!runIsKept(rest)) {
      store.remove(runId);
      continue;
    }
    const still = new Set(rest.files.map((entry) => entry.snapshot ?? entry.trash));
    const consumed = rewound.files.filter((entry) => !still.has(entry.snapshot ?? entry.trash));
    store.write({ ...rest, ...(rewound.shellRan ? { shellRan: true } : {}) });
    store.removeSnapshots(runId, [...consumed, ...rewound.replaced]);
  }
}
