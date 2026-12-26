// ── Settling run records ────────────────────────────────────────────────────
// Writes to the ledger what `agent-run-settle.ts` decides: a run follows its
// chat's activity, or ends because its process, queued turn or chat is gone.
import { isNothingNewAnswer } from "../sub-agent/quiet-run.js";
import type { SessionActivity } from "../session/session-activity.js";
import { isTerminalStatus } from "./run-policy.js";
import {
  orphanPatch,
  queuedRunVerdict,
  statusFromActivity,
  type OrphanProbe,
  type QueuedFacts
} from "./agent-run-settle.js";
import type { LedgerDb } from "./agent-run-ledger-db.js";
import type { LedgerRuns } from "./agent-run-ledger-runs.js";

export interface SettleDeps {
  database: Pick<LedgerDb, "write">;
  runs: Pick<LedgerRuns, "get" | "active" | "patch" | "update">;
}

/**
 * Follow the run chat's activity; stamps `endedAt` when the run settles. A
 * completed run whose final answer is the "nothing new" token is `quiet`,
 * decided in the same write that completes it. A run that waits in its
 * chat's composer queue (`queuedItemId`) is not moved by the turn in front
 * of it: it follows the chat only while the chat runs that very item, and
 * settles when the controller reports that item's own turn ended.
 */
export function applyActivity(
  { runs }: SettleDeps,
  sessionId: string,
  activity: SessionActivity | undefined,
  now: number,
  finalAnswer?: () => string | undefined,
  queuedPhase?: QueuedFacts["phase"]
): void {
  const run = runs.get(sessionId);
  if (!run) return;
  if (run.queuedItemId) {
    const verdict = queuedRunVerdict({ phase: queuedPhase ?? "queued" });
    if (verdict === "waiting") return;
    if (verdict === "removed") {
      runs.update(sessionId, {
        status: "cancelled",
        endedAt: now,
        error: "queue_removed",
        queuedItemId: undefined
      });
      return;
    }
    runs.update(sessionId, { queuedItemId: undefined });
  }
  const status = statusFromActivity(run.status, activity);
  if (status === run.status) return;
  runs.update(sessionId, {
    status,
    ...(isTerminalStatus(status) ? { endedAt: now } : {}),
    ...(status === "completed" && isNothingNewAnswer(finalAnswer?.()) ? { quiet: true } : {}),
    ...(status === "failed" && activity?.error ? { error: activity.error } : {})
  });
}

/**
 * Settles runs that claim to run but cannot: the owning process is gone (or
 * its pid now belongs to another process), or this process lost the run's
 * chat (deleted). Returns the session ids settled.
 */
export function settleOrphans(
  { database, runs }: SettleDeps,
  probe: OrphanProbe,
  now: number
): string[] {
  return database.write((tx) => {
    const settled: string[] = [];
    for (const run of runs.active()) {
      const patch = orphanPatch(run, probe, now);
      if (!patch) continue;
      runs.patch(tx, [run.sessionId], patch);
      settled.push(run.sessionId);
    }
    return settled;
  }, []);
}

/** A run waits in a chat's queue but the chat is no longer open here: its queue is gone, it never will run. */
export function settleReleasedQueue({ runs }: SettleDeps, sessionId: string, now: number): void {
  const run = runs.get(sessionId);
  if (!run?.queuedItemId) return;
  runs.update(sessionId, {
    status: "cancelled",
    endedAt: now,
    error: "queue_removed",
    queuedItemId: undefined
  });
}

/** The run chat was deleted or archived: a live record settles, the rest leaves the unread count. */
export function settleChatRemoved(
  { runs }: SettleDeps,
  sessionId: string,
  how: "deleted" | "archived",
  now: number
): void {
  const run = runs.get(sessionId);
  if (!run) return;
  const live = !isTerminalStatus(run.status);
  if (how === "archived") {
    if (!run.archived) runs.update(sessionId, { archived: true });
    return;
  }
  runs.update(sessionId, {
    archived: true,
    ...(live
      ? {
          status: "cancelled" as const,
          endedAt: now,
          error: "chat_deleted",
          queuedItemId: undefined
        }
      : {})
  });
}
