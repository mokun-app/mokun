/**
 * What a conversation wrote lately in a checkout: the paths of its newest two
 * checkpoint runs (the one in progress and the one before it), one row per
 * path. The read a sibling chat of the same checkout uses to see where its own
 * writes would overlap (`agent/session/session-messages.ts` `recentWrites`). A run is
 * stored after every tool call that wrote, so a running chat is covered.
 */
import type { CheckpointManager } from "./checkpoint-manager.js";

/** Runs read: the one in progress and the one before it. @provenance design */
const RECENT_RUNS = 2;

/** Every path this conversation changed in its checkout, oldest runs included. */
export function chatChangedPaths(manager: {
  listRuns(): ReadonlyArray<{ runId: string }>;
  listRunFiles(runId: string): ReadonlyArray<{ relPath: string }>;
}): Set<string> {
  return new Set(
    manager.listRuns().flatMap((run) => manager.listRunFiles(run.runId).map((row) => row.relPath))
  );
}

export function recentCheckpointWrites(
  manager: Pick<CheckpointManager, "listRuns" | "listRunFiles">
): { files: string[]; since: number } | null {
  const runs = manager
    .listRuns()
    .filter((run) => !run.user)
    .slice(0, RECENT_RUNS);
  const files = [
    ...new Set(runs.flatMap((run) => manager.listRunFiles(run.runId).map((row) => row.relPath)))
  ];
  if (files.length === 0) return null;
  return { files, since: Math.min(...runs.map((run) => run.startedAt)) };
}
