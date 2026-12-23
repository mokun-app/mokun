/**
 * The user's own changes (editor saves, explorer operations, the Design tab's
 * edits and restores) and the run each is recorded in. The agent's run is
 * never one of them: a user change made while the agent works gets a run
 * beside it, so the agent's newer work stays restorable. Outside a run,
 * consecutive changes with the same key share one run — a series of tweaks is
 * one version and takes one slot of the retention window, not one each, until
 * a later write replaced what the series left (`checkpoint-user-conflicts.ts`):
 * that change starts a run of its own.
 */

import type { CheckpointRunStore } from "./checkpoint-run-store.js";
import type {
  CheckpointCoverage,
  CheckpointedMutation,
  CheckpointManifest,
  RecordBeforeWriteOptions,
  UserWriteIntent
} from "./checkpoint-types.js";

export interface UserRunHost {
  current(): CheckpointManifest | null;
  beginRun(label: string): string;
  store: CheckpointRunStore;
  /** A fresh manifest, not yet the active run. */
  newManifest(label: string): CheckpointManifest;
  prune(): void;
  /** A later write replaced what the run's changes left. */
  superseded(manifest: CheckpointManifest): boolean;
}

export class UserRunBook {
  /** The run a user change opened last; a change with its key joins it while it stays the active run. */
  private active: { runId: string; key: string } | null = null;
  /** Side runs of changes made while the agent's run was active, by key. */
  private readonly sideRunIds = new Map<string, string>();

  /** A run boundary: side runs belong to the agent run they ran beside. */
  endRun(): void {
    this.sideRunIds.clear();
  }

  select(intent: UserWriteIntent, host: UserRunHost): CheckpointManifest {
    const manifest = intent.duringRun ? this.sideRun(intent, host) : this.ownRun(intent, host);
    manifest.user = true;
    if (intent.change && !manifest.change) manifest.change = intent.change;
    return manifest;
  }

  private ownRun(intent: UserWriteIntent, host: UserRunHost): CheckpointManifest {
    const current = host.current();
    if (
      current &&
      intent.coalesceKey !== undefined &&
      this.active?.key === intent.coalesceKey &&
      this.active.runId === current.runId &&
      !host.superseded(current)
    ) {
      return current;
    }
    const runId = host.beginRun(intent.label);
    this.active = intent.coalesceKey === undefined ? null : { runId, key: intent.coalesceKey };
    return host.current()!;
  }

  private sideRun(intent: UserWriteIntent, host: UserRunHost): CheckpointManifest {
    const key = intent.coalesceKey;
    const known = key === undefined ? undefined : this.sideRunIds.get(key);
    const stored = known ? host.store.read(known) : null;
    if (stored && !host.superseded(stored)) return stored;
    const manifest = host.newManifest(intent.label);
    if (key !== undefined) this.sideRunIds.set(key, manifest.runId);
    host.prune();
    return manifest;
  }
}

/**
 * One change of the user's own (a save, a file operation): everything it
 * records lands in one user run, never the agent's.
 */
export interface UserChangeRecorder {
  /** Snapshot a path before the change writes it. */
  record(filePath: string): CheckpointCoverage;
  /** Delete by relocation; `performed: false` leaves the removal to the caller. */
  remove(filePath: string): CheckpointedMutation;
  /** Recorded move; `performed: false` leaves the rename to the caller. */
  move(from: string, to: string): CheckpointedMutation;
  /** Stamp what the change left on disk, so a later write is recognised as newer. */
  settle(): void;
  /** The run holding the change, once something was recorded. */
  runId(): string | undefined;
}

/** What a user's change needs from the manager. `runFor` opens the run on first use. */
export interface UserChangeHost {
  selectRun(intent: UserWriteIntent): CheckpointManifest;
  record(
    filePath: string,
    options: RecordBeforeWriteOptions,
    runFor: () => CheckpointManifest
  ): CheckpointCoverage;
  remove(
    filePath: string,
    options: RecordBeforeWriteOptions,
    runFor: () => CheckpointManifest
  ): CheckpointedMutation;
  move(
    from: string,
    to: string,
    options: RecordBeforeWriteOptions,
    runFor: () => CheckpointManifest
  ): CheckpointedMutation;
  stampText(run: CheckpointManifest, filePath: string, text: string): void;
  stampDisk(run: CheckpointManifest, filePaths: readonly string[]): void;
}

export function userChangeRecorder(
  host: UserChangeHost,
  intent: UserWriteIntent,
  options: RecordBeforeWriteOptions
): UserChangeRecorder {
  let run: CheckpointManifest | undefined;
  const runFor = () => (run ??= host.selectRun(intent));
  const touched: string[] = [];
  return {
    record(filePath) {
      touched.push(filePath);
      const coverage = host.record(filePath, options, runFor);
      if (run && intent.writes !== undefined) host.stampText(run, filePath, intent.writes);
      return coverage;
    },
    remove(filePath) {
      touched.push(filePath);
      return host.remove(filePath, options, runFor);
    },
    move(from, to) {
      touched.push(from, to);
      return host.move(from, to, options, runFor);
    },
    settle() {
      if (run) host.stampDisk(run, touched);
    },
    runId: () => run?.runId
  };
}
