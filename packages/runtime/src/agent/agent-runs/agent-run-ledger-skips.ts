// ── Occurrences without a run ───────────────────────────────────────────────
// The records of occurrences that did not become a run chat: skipped ones,
// counted while they repeat, and blocked ones, news only while the problem
// changes.
import type { AgentDiagnosticWire } from "./agents-wire.js";
import { isNewsTrigger, type AgentRunStartKind } from "./run-policy.js";
import type { NotifyMode } from "../sub-agent/quiet-run.js";
import type { LedgerDb } from "./agent-run-ledger-db.js";
import { LAST_SEEN, recordId } from "./agent-run-ledger-rows.js";
import type { LedgerRuns } from "./agent-run-ledger-runs.js";

export interface SkipDeps {
  database: Pick<LedgerDb, "write">;
  runs: Pick<LedgerRuns, "query" | "start" | "patch">;
}

/**
 * An occurrence that did not run (the agent was busy, or it was missed).
 * Consecutive identical skips of an agent are one record that counts them:
 * `startedAt` is the first, `endedAt` the latest.
 */
export function recordSkipped(
  { database, runs }: SkipDeps,
  input: {
    projectRoot: string;
    agent: string;
    trigger: AgentRunStartKind;
    scheduledFor?: string;
    reason: string;
    now?: number;
  }
): void {
  const at = input.now ?? Date.now();
  database.write((tx) => {
    const newest = runs.query(
      `WHERE project_root = ? AND agent = ? ORDER BY ${LAST_SEEN} DESC, rowid LIMIT 1`,
      input.projectRoot,
      input.agent
    )[0];
    if (
      newest?.status === "skipped" &&
      // A record the user opened or archived stays as they saw it: a new skip is news.
      newest.openedAt === undefined &&
      !newest.archived &&
      newest.trigger === input.trigger &&
      newest.error === input.reason
    ) {
      runs.patch(tx, [newest.sessionId], {
        skipCount: (newest.skipCount ?? 1) + 1,
        endedAt: Math.max(at, newest.endedAt ?? 0),
        ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
      });
      return;
    }
    runs.start({
      sessionId: recordId("skipped", input.projectRoot, input.agent, input.scheduledFor ?? at),
      agent: input.agent,
      projectRoot: input.projectRoot,
      trigger: input.trigger,
      startedAt: at,
      status: "skipped",
      endedAt: at,
      error: input.reason,
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
    });
  }, undefined);
}

/**
 * An agent that has no chat for this occurrence: the preflight failed. One
 * record per unchanged problem until the agent runs again — the same problems
 * under the same definition fingerprint are not recorded (or notified) again,
 * skipped occurrences in between included. A record of a start the user made
 * does not stand for an unattended one. True when this is news.
 */
export function recordBlocked(
  { database, runs }: SkipDeps,
  input: {
    projectRoot: string;
    agent: string;
    trigger: AgentRunStartKind;
    problems: AgentDiagnosticWire[];
    reason: string;
    blockedKey: string;
    scheduledFor?: string;
    notifyMode?: NotifyMode;
    now?: number;
  }
): boolean {
  return database.write(() => {
    const latest = runs.query(
      `WHERE project_root = ? AND agent = ? AND status != 'skipped'
         ORDER BY started_at DESC, rowid LIMIT 1`,
      input.projectRoot,
      input.agent
    )[0];
    if (
      latest?.status === "blocked" &&
      latest.blockedKey === input.blockedKey &&
      latest.error === input.reason &&
      (isNewsTrigger(latest.trigger) || !isNewsTrigger(input.trigger))
    ) {
      return false;
    }
    const at = input.now ?? Date.now();
    runs.start({
      sessionId: recordId("blocked", input.projectRoot, input.agent, at),
      agent: input.agent,
      projectRoot: input.projectRoot,
      trigger: input.trigger,
      startedAt: at,
      status: "blocked",
      endedAt: at,
      error: input.reason,
      problems: input.problems,
      blockedKey: input.blockedKey,
      ...(input.notifyMode ? { notifyMode: input.notifyMode } : {}),
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
    });
    return true;
  }, false);
}
