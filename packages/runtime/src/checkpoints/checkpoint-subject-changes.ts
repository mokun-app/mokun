/**
 * What one write, delete or move records into a run, and which of those
 * entries stay once the tool call settles.
 */
import { lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import type { CheckpointActiveRun } from "./checkpoint-active-run.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import { entryUnchangedSinceRecord } from "./checkpoint-preimage.js";
import { capturePreImage } from "./checkpoint-record.js";
import {
  moveWithCheckpoint,
  relocateToTrash,
  type RelocationHost,
  type TrackedPath
} from "./checkpoint-relocate.js";
import { restoreSpaceFor, type RestoreSpace } from "./checkpoint-restore.js";
import { runHasContent } from "./checkpoint-run-store.js";
import { stampUserState, stampUserWrite } from "./checkpoint-user-conflicts.js";
import type { UserChangeHost } from "./checkpoint-user-runs.js";
import type { ToolWriteLedger } from "./tool-write-ledger.js";
import type {
  CheckpointCoverage,
  CheckpointedMutation,
  CheckpointManifest,
  RecordBeforeWriteOptions,
  UserWriteIntent
} from "./checkpoint-types.js";

export interface SubjectChangeHost {
  run: CheckpointActiveRun;
  paths: CheckpointPathSpace;
  toolWrites: ToolWriteLedger;
  /** Which tool call recorded an entry (`dropUnchangedCallEntries`). */
  entryCalls: WeakMap<CheckpointFileEntry, string>;
  /** A path of the active run was just written. */
  noteLastWrite(relPath: string): void;
  recordBeforeWrite(filePath: string, options: RecordBeforeWriteOptions): CheckpointCoverage;
}

/** Locate a path and return the coverage verdict when it is not tracked. */
function trackSubject(
  paths: CheckpointPathSpace,
  filePath: string,
  writeRoots: readonly string[] | undefined
): { located: TrackedPath } | { coverage: CheckpointCoverage } {
  const located = paths.locate(filePath, writeRoots ?? []);
  if (located.status === "protected") {
    return { coverage: { status: "failed", path: filePath, reason: located.reason } };
  }
  if (located.status === "untracked") {
    return { coverage: { status: "untracked", path: filePath, reason: located.reason } };
  }
  return { located };
}

function pushEntry(
  entryCalls: WeakMap<CheckpointFileEntry, string>,
  manifest: CheckpointManifest,
  entry: CheckpointFileEntry,
  extraRoot: string | undefined,
  callId: string | undefined
): void {
  if (extraRoot && !(manifest.roots ?? []).includes(extraRoot)) {
    manifest.roots = [...(manifest.roots ?? []), extraRoot];
  }
  if (callId) entryCalls.set(entry, callId);
  manifest.files.push(entry);
}

/** Hooks the relocation strategy needs (see checkpoint-relocate.ts); `into` is a user change's run. */
export function relocationHostFor(
  host: SubjectChangeHost,
  into?: CheckpointManifest
): RelocationHost {
  return {
    runDir: (manifest) => host.run.runDir(manifest),
    uniqueName: (entryPath) => host.run.store.uniqueName(entryPath),
    push: (manifest, entry, extraRoot, callId) =>
      pushEntry(host.entryCalls, manifest, entry, extraRoot, callId),
    flush: () => (into ? host.run.persist(into) : host.run.flush()),
    restoreSpace: (manifest) => restoreSpaceFor(host.paths, host.run.runDir(manifest), manifest),
    recordCopy: (filePath, options) =>
      into
        ? snapshotSubject(host, filePath, options, () => into)
        : host.recordBeforeWrite(filePath, options)
  };
}

export function snapshotSubject(
  host: SubjectChangeHost,
  filePath: string,
  options: RecordBeforeWriteOptions,
  runFor: () => CheckpointManifest
): CheckpointCoverage {
  try {
    const tracked = trackSubject(host.paths, filePath, options.writeRoots);
    if ("coverage" in tracked) return tracked.coverage;
    const { located } = tracked;
    const manifest = runFor();
    const active = manifest === host.run.current;
    if (active) host.noteLastWrite(located.entryPath);
    return capturePreImage({
      filePath,
      options,
      located,
      manifest,
      paths: host.paths,
      store: host.run.store,
      sink: {
        push: (entry) =>
          pushEntry(host.entryCalls, manifest, entry, located.extraRoot, options.callId),
        flush: () => (active ? host.run.flush() : host.run.store.write(manifest))
      }
    });
  } catch (error) {
    console.warn("[checkpoint] snapshot failed:", error);
    return {
      status: "failed",
      path: filePath,
      reason: error instanceof Error ? error.message : "snapshot failed"
    };
  }
}

export function removeSubjectInto(
  host: SubjectChangeHost,
  filePath: string,
  options: RecordBeforeWriteOptions,
  runFor: () => CheckpointManifest,
  byUser: boolean
): CheckpointedMutation {
  const tracked = trackSubject(host.paths, filePath, options.writeRoots);
  if ("coverage" in tracked) return { coverage: tracked.coverage, performed: false };
  const { located } = tracked;
  const stat = lstatOrNull(located.abs);
  if (!stat) return { coverage: { status: "captured", path: filePath }, performed: false };
  const manifest = runFor();
  if (manifest === host.run.current) host.noteLastWrite(located.entryPath);
  const relocation = relocationHostFor(host, byUser ? manifest : undefined);
  if (relocateToTrash(relocation, manifest, located, options.callId)) {
    host.toolWrites.note(located.abs);
    return { coverage: { status: "captured", path: filePath }, performed: true };
  }
  return {
    coverage: relocation.recordCopy(filePath, { ...options, requireRestorable: true }),
    performed: false
  };
}

export function moveSubjectInto(
  host: SubjectChangeHost,
  from: string,
  to: string,
  options: RecordBeforeWriteOptions,
  runFor: () => CheckpointManifest,
  byUser: boolean
): CheckpointedMutation {
  const source = trackSubject(host.paths, from, options.writeRoots);
  if ("coverage" in source) return { coverage: source.coverage, performed: false };
  const target = trackSubject(host.paths, to, options.writeRoots);
  if ("coverage" in target) return { coverage: target.coverage, performed: false };
  const manifest = runFor();
  const result = moveWithCheckpoint(
    relocationHostFor(host, byUser ? manifest : undefined),
    manifest,
    source.located,
    target.located,
    to,
    options
  );
  if (result.performed) {
    if (manifest === host.run.current) host.noteLastWrite(target.located.entryPath);
    host.toolWrites.note(source.located.abs);
    host.toolWrites.note(target.located.abs);
  }
  return result;
}

/** The steps of a change of the USER's own; `changes` is read per step, so a re-root applies. */
export function userChangeHostFor(
  changes: () => SubjectChangeHost,
  selectRun: (intent: UserWriteIntent) => CheckpointManifest
): UserChangeHost {
  return {
    selectRun,
    record: (filePath, options, runFor) => snapshotSubject(changes(), filePath, options, runFor),
    remove: (filePath, options, runFor) =>
      removeSubjectInto(changes(), filePath, options, runFor, true),
    move: (from, to, options, runFor) =>
      moveSubjectInto(changes(), from, to, options, runFor, true),
    stampText: (run, filePath, text) => {
      stampUserWrite(run, filePath, text, changes().paths);
      changes().run.persist(run);
    },
    stampDisk: (run, filePaths) => {
      const host = changes();
      const space = restoreSpaceFor(host.paths, host.run.runDir(run), run);
      stampUserState(run, filePaths, host.paths, space);
      if (runHasContent(run)) host.run.persist(run);
    }
  };
}

/**
 * Drops the entries one tool call recorded for paths it never changed (the
 * handler rejected or failed before writing); returns them.
 */
export function dropUnchangedCallEntries(
  manifest: CheckpointManifest,
  callId: string,
  entryCalls: WeakMap<CheckpointFileEntry, string>,
  space: RestoreSpace
): CheckpointFileEntry[] {
  const dropped: CheckpointFileEntry[] = [];
  for (const entry of manifest.files) {
    if (entryCalls.get(entry) !== callId) continue;
    entryCalls.delete(entry);
    try {
      if (entryUnchangedSinceRecord(entry, (p) => space.toAbs(p))) dropped.push(entry);
    } catch (error) {
      // Unverifiable — keep the entry (a spurious row beats a lost pre-image).
      console.warn("[checkpoint] settle check failed:", entry.relPath, error);
    }
  }
  if (dropped.length === 0) return dropped;
  const drop = new Set(dropped);
  manifest.files = manifest.files.filter((entry) => !drop.has(entry));
  return dropped;
}
