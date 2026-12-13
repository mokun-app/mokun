/**
 * Which run a USER's own change (the Design tab's edits and restores) is
 * recorded in. The agent's run is never one of them: a user change made while
 * the agent works gets a run beside it, so the agent's newer work stays
 * restorable. Outside a run, consecutive changes with the same key share one
 * run — a series of tweaks is one version and takes one slot of the
 * retention window, not one each, until a later write replaced what the
 * series left (`checkpoint-user-conflicts.ts`): that change starts a run of its own.
 */

import type { CheckpointRunStore } from "./checkpoint-run-store.js";
import type { CheckpointManifest, UserWriteIntent } from "./checkpoint-types.js";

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
    const key = intent.coalesceKey ?? intent.label;
    const known = this.sideRunIds.get(key);
    const stored = known ? host.store.read(known) : null;
    if (stored && !host.superseded(stored)) return stored;
    const manifest = host.newManifest(intent.label);
    this.sideRunIds.set(key, manifest.runId);
    host.prune();
    return manifest;
  }
}
