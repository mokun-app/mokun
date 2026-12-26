// ── Agent run ledger ────────────────────────────────────────────────────────
// The one owner of agent run state: which chats are runs of which agent, how
// they stand, which occurrences were skipped and when each trigger last fired
// (catch-up). Persisted in one SQLite file (`agent-run-ledger-store.ts`) that
// every runtime of the app opens, so a read sees the other runtimes' committed
// writes and a write is atomic for all of them; status follows the run chat's
// activity (`sessionActivity`), never a second clock.
import { createHash } from "node:crypto";
import type { SQLInputValue } from "node:sqlite";

import { isNothingNewAnswer } from "../sub-agent/quiet-run.js";
import { isTerminalStatus, type AgentRunStartKind } from "./run-policy.js";
import { permissionRuleIdentity } from "../../permissions/permission-rule-parse.js";
import type { AgentDiagnosticWire } from "./agents-wire.js";
import type { DryRunNote } from "./dry-run.js";
import type { SessionActivity } from "../session/session-activity.js";

import type { LedgerRun } from "./agent-run-ledger-doc.js";
import {
  INSERT_RUN,
  RUN_SELECT,
  patchClause,
  rowToRun,
  runParams
} from "./agent-run-ledger-rows.js";
import { LedgerDue } from "./agent-run-ledger-due.js";
import type { Row } from "./agent-run-ledger-db.js";
import {
  orphanPatch,
  queuedRunVerdict,
  type QueuedFacts,
  statusFromActivity,
  type OrphanProbe
} from "./agent-run-settle.js";

export type { LedgerRun } from "./agent-run-ledger-doc.js";
export { statusFromActivity, type OrphanProbe } from "./agent-run-settle.js";
export type { FileSignature } from "./agent-run-ledger-bookkeeping.js";
export type { DueKey, DueOccurrence } from "./agent-run-ledger-due.js";

/** @provenance design A repeated use of a grant notifies listeners at most this often. */
const GRANT_USE_NOTIFY_MS = 60_000;
/** @provenance cap Simulated calls one dry run records. */
const MAX_WOULD_DO = 200;
/** @provenance cap Grants one run records as used. */
const MAX_USED_GRANTS = 64;
/** @provenance cap Run records kept per agent; older finished ones drop (the run chats stay). */
const MAX_RUNS_PER_AGENT = 200;
/** @provenance cap Skipped-occurrence records kept per agent; they never evict real runs. */
const MAX_SKIPPED_PER_AGENT = 50;

/** The statuses `isTerminalStatus` calls live; the `runs_live` index covers exactly this predicate. */
const LIVE = "status IN ('running', 'waiting')";
/** A skipped record is last seen when it last collapsed; any other run when it started. */
const LAST_SEEN =
  "CASE WHEN status = 'skipped' THEN COALESCE(ended_at, started_at) ELSE started_at END";

type RunPatch = Partial<Omit<LedgerRun, "sessionId">>;

/**
 * Id of a record that has no chat. It is unique per project without naming the
 * project's folder: run ids go to every client, the paired phone included.
 */
function recordId(
  kind: "skipped" | "blocked",
  projectRoot: string,
  agent: string,
  occurrence: string | number
): string {
  const project = createHash("sha256").update(projectRoot).digest("hex").slice(0, 12);
  return `${kind}:${project}:${agent}:${occurrence}`;
}

export class AgentRunLedger extends LedgerDue {
  private runs(where: string, ...params: SQLInputValue[]): LedgerRun[] {
    return this.rows(`${RUN_SELECT} ${where}`, ...params).map(rowToRun);
  }

  all(): readonly LedgerRun[] {
    return this.runs("ORDER BY rowid");
  }

  /** The runs that still claim to run or wait. */
  active(): LedgerRun[] {
    return this.runs(`WHERE ${LIVE} ORDER BY rowid`);
  }

  get(sessionId: string): LedgerRun | undefined {
    return this.runs("WHERE session_id = ?", sessionId)[0];
  }

  /** Runs of one agent in one project, newest first. */
  runsOf(projectRoot: string, agent: string): LedgerRun[] {
    return this.runs(
      "WHERE project_root = ? AND agent = ? ORDER BY started_at DESC, rowid",
      projectRoot,
      agent
    );
  }

  start(run: LedgerRun): void {
    this.write(() => {
      this.sql(INSERT_RUN).run(...runParams({ ...run, updatedAt: Date.now() }));
      this.trim(run.projectRoot, run.agent);
      this.changed();
    }, undefined);
  }

  /**
   * An occurrence that did not run (the agent was busy, or it was missed).
   * Consecutive identical skips of an agent are one record that counts them:
   * `startedAt` is the first, `endedAt` the latest.
   */
  recordSkipped(input: {
    projectRoot: string;
    agent: string;
    trigger: AgentRunStartKind;
    scheduledFor?: string;
    reason: string;
    now?: number;
  }): void {
    const at = input.now ?? Date.now();
    this.write(() => {
      const newest = this.runs(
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
        this.patch([newest.sessionId], {
          skipCount: (newest.skipCount ?? 1) + 1,
          endedAt: Math.max(at, newest.endedAt ?? 0),
          ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
        });
        return;
      }
      this.start({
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
   * record per unchanged problem — the same problems under the same
   * definition fingerprint are not recorded (or notified) again. True when
   * this is news.
   */
  recordBlocked(input: {
    projectRoot: string;
    agent: string;
    trigger: AgentRunStartKind;
    problems: AgentDiagnosticWire[];
    reason: string;
    blockedKey: string;
    scheduledFor?: string;
    now?: number;
  }): boolean {
    return this.write(() => {
      const latest = this.runs(
        "WHERE project_root = ? AND agent = ? ORDER BY started_at DESC, rowid LIMIT 1",
        input.projectRoot,
        input.agent
      )[0];
      if (
        latest?.status === "blocked" &&
        latest.blockedKey === input.blockedKey &&
        latest.error === input.reason
      ) {
        return false;
      }
      const at = input.now ?? Date.now();
      this.start({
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
        ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {})
      });
      return true;
    }, false);
  }

  /**
   * A new run in the agent's persistent chat: the chat's one record stands for
   * the latest run, so it is unread again when it finishes.
   */
  restart(sessionId: string, run: LedgerRun): void {
    this.write(() => {
      this.sql("DELETE FROM runs WHERE session_id = ?").run(sessionId);
      this.start(run);
    }, undefined);
  }

  update(sessionId: string, patch: RunPatch): void {
    this.updateMany([sessionId], patch);
  }

  /** One patch for several runs in one write (retention archives dozens at once). */
  updateMany(sessionIds: readonly string[], patch: RunPatch): void {
    this.write(() => this.patch(sessionIds, patch), undefined);
  }

  /** Inside a write: the patch applied field by field to the runs that exist. */
  private patch(sessionIds: readonly string[], patch: RunPatch): void {
    const clause = patchClause({ ...patch, updatedAt: Date.now() });
    if (!clause) return;
    const statement = this.sql(`UPDATE runs SET ${clause.set} WHERE session_id = ?`);
    for (const id of sessionIds) {
      if (Number(statement.run(...clause.params, id).changes) > 0) this.changed();
    }
  }

  /**
   * Follow the run chat's activity; stamps `endedAt` when the run settles. A
   * completed run whose final answer is the "nothing new" token is `quiet`,
   * decided in the same write that completes it. A run that waits in its
   * chat's composer queue (`queuedItemId`) is not moved by the turn in front
   * of it: it follows the chat only while the chat runs that very item, and
   * settles when the controller reports that item's own turn ended.
   */
  applyActivity(
    sessionId: string,
    activity: SessionActivity | undefined,
    now = Date.now(),
    finalAnswer?: () => string | undefined,
    queuedPhase?: QueuedFacts["phase"]
  ): void {
    const run = this.get(sessionId);
    if (!run) return;
    if (run.queuedItemId) {
      const verdict = queuedRunVerdict({ phase: queuedPhase ?? "queued" });
      if (verdict === "waiting") return;
      if (verdict === "removed") {
        this.update(sessionId, {
          status: "cancelled",
          endedAt: now,
          error: "queue_removed",
          queuedItemId: undefined
        });
        return;
      }
      this.update(sessionId, { queuedItemId: undefined });
    }
    const status = statusFromActivity(run.status, activity);
    if (status === run.status) return;
    this.update(sessionId, {
      status,
      ...(isTerminalStatus(status) ? { endedAt: now } : {}),
      ...(status === "completed" && isNothingNewAnswer(finalAnswer?.()) ? { quiet: true } : {}),
      ...(status === "failed" && activity?.error ? { error: activity.error } : {})
    });
  }

  /**
   * A call of the run was allowed by one of its agent's grants. The use is
   * kept per rule identity (`git :*` and `git:*` are one rule); rows written
   * under the raw text before are read by identity too (`grantLastUsedAt`).
   */
  noteGrantUsed(sessionId: string, rule: string, at = Date.now()): void {
    this.write(() => {
      const run = this.get(sessionId);
      if (!run) return;
      const identity = permissionRuleIdentity(rule);
      const previous = this.rows(
        "SELECT at FROM grant_use WHERE project_root = ? AND agent = ? AND rule = ?",
        run.projectRoot,
        run.agent,
        identity
      )[0]?.at as number | undefined;
      this.sql(
        `INSERT INTO grant_use (project_root, agent, rule, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (project_root, agent, rule) DO UPDATE SET at = MAX(at, excluded.at)`
      ).run(run.projectRoot, run.agent, identity, at);
      if (!run.usedGrants?.some((used) => permissionRuleIdentity(used) === identity)) {
        const used = [...(run.usedGrants ?? []), rule].slice(0, MAX_USED_GRANTS);
        this.patch([sessionId], { usedGrants: used });
      } else if (previous === undefined || at - previous > GRANT_USE_NOTIFY_MS) {
        this.changed();
      }
    }, undefined);
  }

  /** A call of a dry run: simulated ones become `wouldDo`, an uncovered rule a needed grant. */
  noteDryCall(sessionId: string, note: DryRunNote): void {
    this.write(() => {
      const run = this.get(sessionId);
      if (!run) return;
      const wouldDo = [...(run.wouldDo ?? [])];
      if (note.simulated && wouldDo.length < MAX_WOULD_DO) {
        wouldDo.push({
          tool: note.tool,
          label: note.label,
          ...(note.access && note.access !== "read" ? { access: note.access } : {}),
          rule: note.rule ?? note.tool,
          argsSummary: note.argsSummary
        });
      }
      const needed = run.neededGrants ?? [];
      const rule = note.rule;
      // A call the person skipped is not one they want the agent to be able to make unasked.
      const neededGrants =
        rule && !note.covered && !note.declined && !needed.includes(rule)
          ? [...needed, rule]
          : needed;
      if (wouldDo.length === (run.wouldDo?.length ?? 0) && neededGrants === needed) return;
      this.patch([sessionId], { wouldDo, neededGrants });
    }, undefined);
  }

  /** The user opened the run chat (first time only). */
  noteOpened(sessionId: string, openedAt: number): void {
    const run = this.get(sessionId);
    if (!run || run.openedAt !== undefined) return;
    this.update(sessionId, { openedAt });
  }

  /**
   * Settles runs that claim to run but cannot: the owning process is gone (or
   * its pid now belongs to another process), or this process lost the run's
   * chat (deleted). Returns the session ids settled.
   */
  settleOrphans(probe: OrphanProbe, now = Date.now()): string[] {
    return this.write(() => {
      const settled: string[] = [];
      for (const run of this.active()) {
        const patch = orphanPatch(run, probe, now);
        if (!patch) continue;
        this.patch([run.sessionId], patch);
        settled.push(run.sessionId);
      }
      return settled;
    }, []);
  }

  /** A run waits in a chat's queue but the chat is no longer open here: its queue is gone, it never will run. */
  settleReleasedQueue(sessionId: string, now = Date.now()): void {
    const run = this.get(sessionId);
    if (!run?.queuedItemId) return;
    this.update(sessionId, {
      status: "cancelled",
      endedAt: now,
      error: "queue_removed",
      queuedItemId: undefined
    });
  }

  /** The run chat was deleted or archived: a live record settles, the rest leaves the unread count. */
  settleChatRemoved(sessionId: string, how: "deleted" | "archived", now = Date.now()): void {
    const run = this.get(sessionId);
    if (!run) return;
    const live = !isTerminalStatus(run.status);
    if (how === "archived") {
      if (!run.archived) this.update(sessionId, { archived: true });
      return;
    }
    this.update(sessionId, {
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

  /** Inside a write: drops the finished runs and skipped records beyond the caps of one agent. */
  private trim(projectRoot: string, agent: string): void {
    const beyond = (skipped: boolean, cap: number): Row[] =>
      this.rows(
        `SELECT session_id, status FROM runs WHERE project_root = ? AND agent = ?
           AND (status = 'skipped') = ? ORDER BY started_at DESC, rowid LIMIT -1 OFFSET ${cap}`,
        projectRoot,
        agent,
        skipped ? 1 : 0
      );
    const drop = [
      ...beyond(false, MAX_RUNS_PER_AGENT).filter((row) => isTerminalStatus(row.status as never)),
      ...beyond(true, MAX_SKIPPED_PER_AGENT)
    ];
    const remove = this.sql("DELETE FROM runs WHERE session_id = ?");
    for (const row of drop) remove.run(row.session_id as string);
  }
}
