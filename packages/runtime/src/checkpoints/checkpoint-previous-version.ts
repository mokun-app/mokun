/**
 * The state a file had before the newest run of this conversation that
 * changed it — the left side of the Canvas's "what changed" view. Read only:
 * nothing is restored, nothing is consumed. A run's FIRST entry for a path is
 * the state before that run (entries unwind like a stack).
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

import type { CheckpointFileEntry, Fingerprint } from "./checkpoint-entry.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import type { CheckpointManifest, CheckpointRunInfo, UserChangeKind } from "./checkpoint-types.js";

export interface PreviousVersion {
  runId: string;
  label: string;
  startedAt: number;
  /** False: the run created the file — it had no earlier version. */
  existed: boolean;
  /** The copied pre-image (only when `existed`). */
  snapshotPath?: string;
  /** The user's own change, not the agent's. */
  user?: true;
  change?: UserChangeKind;
  /** What the run left at the path, when it recorded that. */
  postWrite?: Fingerprint;
}

export interface PreviousVersionHost {
  /** This conversation's runs, newest first. */
  listRuns(): CheckpointRunInfo[];
  readRun(runId: string): CheckpointManifest | null;
  runDir(manifest: CheckpointManifest): string;
  paths: CheckpointPathSpace;
}

/**
 * Every state the file had before a run of this conversation changed it,
 * newest run first — the Design tab's version list. A run whose pre-image was
 * not a copied file (a relocated delete, a move, a directory, an oversized
 * file) has no version to show and is skipped.
 */
export function readFileVersions(host: PreviousVersionHost, filePath: string): PreviousVersion[] {
  const versions: PreviousVersion[] = [];
  for (const run of host.listRuns()) {
    const version = versionBeforeRun(host, run.runId, filePath);
    if (version) versions.push(version);
  }
  return versions;
}

/**
 * Null when no run of this conversation touched the file, or the newest run's
 * pre-image was not a copied file (a relocated delete, a move, a directory, an
 * oversized file).
 */
export function readPreviousVersion(
  host: PreviousVersionHost,
  filePath: string
): PreviousVersion | null {
  for (const run of host.listRuns()) {
    const version = versionBeforeRun(host, run.runId, filePath);
    if (version !== undefined) return version;
  }
  return null;
}

export interface RunFileChange {
  before: PreviousVersion;
  /** The copy the next run took before it changed the file; absent: what the run left is the file on disk. */
  afterPath?: string;
}

/** The file on both sides of one run; null when the run did not change it or a side was not kept. */
export function readRunFileChange(
  host: PreviousVersionHost,
  runId: string,
  filePath: string
): RunFileChange | null {
  let later: PreviousVersion | null | undefined;
  for (const run of host.listRuns()) {
    const version = versionBeforeRun(host, run.runId, filePath, true);
    if (run.runId !== runId) {
      if (version !== undefined) later = version;
      continue;
    }
    if (!version || later === null || (later && !later.snapshotPath)) return null;
    return { before: version, ...(later?.snapshotPath ? { afterPath: later.snapshotPath } : {}) };
  }
  return null;
}

/**
 * The file before `runId` changed it; undefined: the run did not touch it; null: no pre-image to
 * read. A deleted file's lies in the trash, which `withTrash` reads too.
 */
export function versionBeforeRun(
  host: PreviousVersionHost,
  runId: string,
  filePath: string,
  withTrash = false
): PreviousVersion | null | undefined {
  const manifest = host.readRun(runId);
  if (!manifest) return undefined;
  const located = host.paths.locate(filePath, manifest.roots ?? []);
  if (located.status !== "tracked") return undefined;
  const key = host.paths.keyOf(located.entryPath);
  const first: CheckpointFileEntry | undefined = manifest.files.find(
    (entry) => host.paths.keyOf(entry.relPath) === key
  );
  if (!first) return undefined;
  const base = {
    runId: manifest.runId,
    label: manifest.label,
    startedAt: manifest.startedAt,
    ...(manifest.user ? { user: true as const } : {}),
    ...(manifest.change ? { change: manifest.change } : {}),
    ...(first.postWrite ? { postWrite: first.postWrite } : {})
  };
  if (!first.existed) return { ...base, existed: false };
  const trashed = withTrash && first.trash ? path.join("trash", first.trash) : undefined;
  const kept = first.snapshot ?? trashed;
  if (!kept || (first.kind ?? "file") !== "file") return null;
  return { ...base, existed: true, snapshotPath: path.join(host.runDir(manifest), kept) };
}

/**
 * A file's text as it stood before the current run's first change to it (read
 * only); null when the run did not change it, created it, or kept no copied
 * pre-image — or when a later run (the user's) changed it since.
 */
export function currentRunPreImageText(
  source: {
    currentRunId?(): string | undefined;
    previousVersion?(filePath: string): {
      runId: string;
      existed: boolean;
      snapshotPath?: string;
    } | null;
  },
  filePath: string
): string | null {
  const runId = source.currentRunId?.();
  const version = runId ? source.previousVersion?.(filePath) : null;
  if (!version || version.runId !== runId || !version.existed || !version.snapshotPath) return null;
  try {
    return readFileSync(version.snapshotPath, "utf8");
  } catch (error) {
    noteSuppressedError("checkpoint-previous-version.preImageText", error, "best-effort");
    return null;
  }
}
