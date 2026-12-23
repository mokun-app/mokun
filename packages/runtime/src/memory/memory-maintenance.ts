/**
 * Background maintenance of the memory service: the staleness sweep and the
 * scheduled manage pass (consolidate, demote, purge, reclaim).
 */

import type { MaintenanceResult, MemoryObservability, StaleMemory } from "./types.js";
import type { MemoryStore } from "./memory-store.js";
import { MemoryCompactor } from "./memory-compactor.js";
import { logMemory } from "./memory-log.js";
import { isHumanAuthored } from "./memory-write-pipeline.js";

/** What maintenance reads and counts on; owned by `MemoryService`. */
export interface MemoryMaintenanceDeps {
  store: MemoryStore;
  obs: MemoryObservability;
  staleAfterDays: number;
}

/**
 * Stale memories that may need review or expiration; with `workspaceHash`,
 * only that workspace's.
 *
 * The confidence floor sits at the auto-extraction default (0.6): memories
 * below it were written with explicitly reduced confidence and are the
 * natural candidates for the staleness sweep. A memory that is being used is
 * protected from this sweep by touch-on-use (`markUsed`), regardless of age.
 */
export function findStaleMemories(
  deps: Pick<MemoryMaintenanceDeps, "store" | "staleAfterDays">,
  workspaceHash?: string
): StaleMemory[] {
  const allStale = deps.store.getStaleMemories(deps.staleAfterDays, 0.6);

  if (!workspaceHash) {
    return allStale;
  }

  // Filter to the requested workspace by looking up each record.
  return allStale.filter((stale) => {
    const record = deps.store.getById(stale.id);
    return record?.workspaceHash === workspaceHash;
  });
}

/**
 * Demote stale, low-confidence memories (tombstone them) so they stop
 * polluting retrieval. Conservative by design: only memories below the
 * staleness confidence floor (see `findStaleMemories`) AND older than
 * `staleAfterDays` are retired, and the row is kept for an audit window. A
 * memory a person wrote is never retired.
 */
export function demoteStale(deps: MemoryMaintenanceDeps, workspaceHash: string): number {
  const stale = findStaleMemories(deps, workspaceHash);
  let demoted = 0;
  for (const s of stale) {
    if (isHumanAuthored(deps.store.getById(s.id)?.source)) continue;
    if (deps.store.markSuperseded(s.id, null, "demoted: stale (low confidence, aged out)")) {
      demoted++;
    }
  }
  if (demoted > 0) {
    deps.obs.staleDemoted += demoted;
    logMemory("stale-demoted", { workspaceHash, count: demoted });
  }
  return demoted;
}

/**
 * The background "manage" pass for a workspace: consolidate related
 * memories, demote stale ones, purge old tombstones, and reclaim free
 * SQLite pages when the freelist is material.
 *
 * Safe to call on a schedule — each step is bounded and idempotent.
 */
export async function runMemoryMaintenance(
  deps: MemoryMaintenanceDeps,
  workspaceHash: string
): Promise<MaintenanceResult> {
  const { store, obs } = deps;
  const { mergedCount: compactedMerges } = await new MemoryCompactor(store).compactWorkspace(
    workspaceHash
  );
  obs.compactedMerges += compactedMerges;
  const staleDemoted = demoteStale(deps, workspaceHash);
  // Keep a 30-day audit trail of tombstones before reclaiming the rows.
  const tombstonesPurged = store.purgeTombstones(30);
  // After deletes, free pages sit on the freelist until vacuum — reclaim
  // only when the freelist is material (see memory-store-vacuum.ts).
  const vacuum = store.reclaimSpace();
  const freelistPagesReclaimed = Math.max(
    0,
    vacuum.before.freelistCount - vacuum.after.freelistCount
  );
  // No-op passes stay silent: a 0/0/0 line per workspace per interval would
  // drown out the real log.
  if (
    compactedMerges > 0 ||
    staleDemoted > 0 ||
    tombstonesPurged > 0 ||
    vacuum.mode !== "skipped"
  ) {
    logMemory("maintenance", {
      workspaceHash,
      compactedMerges,
      staleDemoted,
      tombstonesPurged,
      vacuumMode: vacuum.mode,
      freelistPagesReclaimed
    });
  }
  return {
    compactedMerges,
    staleDemoted,
    tombstonesPurged,
    vacuumMode: vacuum.mode,
    freelistPagesReclaimed
  };
}

/**
 * First pass shortly after startup, then on a long interval, so a long-lived
 * store cannot rot or grow unbounded. A failed pass is reported and the next
 * one still runs.
 * @provenance design
 */
const FIRST_PASS_DELAY_MS = 5_000;
/** @provenance design */
const PASS_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Run `pass` after a short delay and then on an interval; neither timer keeps the process alive. */
export function scheduleMemoryMaintenance(
  pass: () => Promise<unknown>,
  onError: (error: unknown) => void
): void {
  const run = (): void => {
    pass().catch(onError);
  };
  setTimeout(run, FIRST_PASS_DELAY_MS).unref?.();
  setInterval(run, PASS_INTERVAL_MS).unref?.();
}
