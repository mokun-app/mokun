// ── Agent run ledger ────────────────────────────────────────────────────────
// The one owner of agent run state: which chats are runs of which agent, how
// they stand, which occurrences were skipped and when each trigger last fired
// (catch-up). Persisted in one SQLite file (`agent-run-ledger-store.ts`) that
// every runtime of the app opens, so a read sees the other runtimes' committed
// writes and a write is atomic for all of them; status follows the run chat's
// activity (`sessionActivity`), never a second clock.
import type { SessionActivity } from "../session/session-activity.js";
import type { AllowedReadHits } from "./grant-suggestions.js";
import type { DryRunNote } from "./dry-run.js";

import { LedgerBookkeeping, type FileSignature } from "./agent-run-ledger-bookkeeping.js";
import { noteDryCall, noteGrantUsed } from "./agent-run-ledger-calls.js";
import { LedgerDb } from "./agent-run-ledger-db.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import {
  LedgerDue,
  type DueKey,
  type DueKind,
  type DueOccurrence
} from "./agent-run-ledger-due.js";
import type { RunPatch } from "./agent-run-ledger-rows.js";
import { LedgerRuns } from "./agent-run-ledger-runs.js";
import {
  applyActivity,
  settleChatRemoved,
  settleOrphans,
  settleReleasedQueue
} from "./agent-run-ledger-settle.js";
import { recordBlocked, recordSkipped } from "./agent-run-ledger-skips.js";
import type { OrphanProbe, QueuedFacts } from "./agent-run-settle.js";

/** Each member is described where it is done: the part it forwards to. */
export class AgentRunLedger {
  private readonly database: LedgerDb;
  private readonly runs: LedgerRuns;
  private readonly bookkeeping: LedgerBookkeeping;
  private readonly due: LedgerDue;
  /** What the functions that write run records work on. */
  private readonly records: { database: LedgerDb; runs: LedgerRuns };

  constructor(configDir: string) {
    const database = new LedgerDb(configDir);
    const bookkeeping = new LedgerBookkeeping(database);
    this.database = database;
    this.runs = new LedgerRuns(database);
    this.records = { database, runs: this.runs };
    this.bookkeeping = bookkeeping;
    this.due = new LedgerDue({
      database,
      claimSchedule: (...args) => bookkeeping.claimSchedule(...args),
      markSeen: (...args) => bookkeeping.markSeen(...args)
    });
  }

  close(): void {
    this.database.close();
  }

  onChange(listener: () => void): () => void {
    return this.database.onChange(listener);
  }

  batch(fn: () => void): void {
    this.database.batch(fn);
  }

  // Run records.

  all(): readonly LedgerRun[] {
    return this.runs.all();
  }

  active(): LedgerRun[] {
    return this.runs.active();
  }

  get(sessionId: string): LedgerRun | undefined {
    return this.runs.get(sessionId);
  }

  runsOf(projectRoot: string, agent: string): LedgerRun[] {
    return this.runs.runsOf(projectRoot, agent);
  }

  start(run: LedgerRun): void {
    this.runs.start(run);
  }

  restart(sessionId: string, run: LedgerRun): void {
    this.runs.restart(sessionId, run);
  }

  update(sessionId: string, patch: RunPatch): void {
    this.runs.update(sessionId, patch);
  }

  updateMany(sessionIds: readonly string[], patch: RunPatch): void {
    this.runs.updateMany(sessionIds, patch);
  }

  noteOpened(sessionId: string, openedAt: number): void {
    this.runs.noteOpened(sessionId, openedAt);
  }

  recordSkipped(input: Parameters<typeof recordSkipped>[1]): void {
    recordSkipped(this.records, input);
  }

  recordBlocked(input: Parameters<typeof recordBlocked>[1]): boolean {
    return recordBlocked(this.records, input);
  }

  applyActivity(
    sessionId: string,
    activity: SessionActivity | undefined,
    now = Date.now(),
    finalAnswer?: () => string | undefined,
    queuedPhase?: QueuedFacts["phase"]
  ): void {
    applyActivity(this.records, sessionId, activity, now, finalAnswer, queuedPhase);
  }

  settleOrphans(probe: OrphanProbe, now = Date.now()): string[] {
    return settleOrphans(this.records, probe, now);
  }

  settleReleasedQueue(sessionId: string, now = Date.now()): void {
    settleReleasedQueue(this.records, sessionId, now);
  }

  settleChatRemoved(sessionId: string, how: "deleted" | "archived", now = Date.now()): void {
    settleChatRemoved(this.records, sessionId, how, now);
  }

  noteGrantUsed(sessionId: string, rule: string, at = Date.now()): void {
    noteGrantUsed(this.records, sessionId, rule, at);
  }

  noteDryCall(sessionId: string, note: DryRunNote): void {
    noteDryCall(this.records, sessionId, note);
  }

  // Bookkeeping: what the ledger keeps that is not a run.

  sameChatOf(projectRoot: string, agent: string): string | undefined {
    return this.bookkeeping.sameChatOf(projectRoot, agent);
  }

  setSameChat(projectRoot: string, agent: string, sessionId: string): void {
    this.bookkeeping.setSameChat(projectRoot, agent, sessionId);
  }

  pausedOf(pauseKey: string): boolean | undefined {
    return this.bookkeeping.pausedOf(pauseKey);
  }

  setPaused(pauseKey: string, paused: boolean): void {
    this.bookkeeping.setPaused(pauseKey, paused);
  }

  allowedReadsOf(projectRoot: string, agent: string): AllowedReadHits {
    return this.bookkeeping.allowedReadsOf(projectRoot, agent);
  }

  setAllowedReads(projectRoot: string, agent: string, hits: AllowedReadHits): void {
    this.bookkeeping.setAllowedReads(projectRoot, agent, hits);
  }

  grantLastUsedAt(
    projectRoot: string,
    agent: string,
    rules: readonly string[]
  ): Record<string, number> {
    return this.bookkeeping.grantLastUsedAt(projectRoot, agent, rules);
  }

  lastScheduledAt(projectRoot: string, agent: string, triggerKey: string): string | undefined {
    return this.bookkeeping.lastScheduledAt(projectRoot, agent, triggerKey);
  }

  claimSchedule(projectRoot: string, agent: string, triggerKey: string, iso: string): boolean {
    return this.bookkeeping.claimSchedule(projectRoot, agent, triggerKey, iso);
  }

  setLastScheduledAt(projectRoot: string, agent: string, triggerKey: string, iso: string): void {
    this.bookkeeping.setLastScheduledAt(projectRoot, agent, triggerKey, iso);
  }

  isSeen(triggerKey: string, file: string, sig: FileSignature): boolean {
    return this.bookkeeping.isSeen(triggerKey, file, sig);
  }

  markSeen(triggerKey: string, files: ReadonlyArray<readonly [string, FileSignature]>): void {
    this.bookkeeping.markSeen(triggerKey, files);
  }

  pullRequestWatch(triggerKey: string): string | undefined {
    return this.bookkeeping.pullRequestWatch(triggerKey);
  }

  savePullRequestWatch(triggerKey: string, watch: string | null): void {
    this.bookkeeping.savePullRequestWatch(triggerKey, watch);
  }

  prune(served: Parameters<LedgerBookkeeping["prune"]>[0]): void {
    this.bookkeeping.prune(served);
  }

  // Due occurrences: what fired and has not started yet.

  claimSlot(input: Parameters<LedgerDue["claimSlot"]>[0]): boolean {
    return this.due.claimSlot(input);
  }

  noteDueFile(key: Parameters<LedgerDue["noteDueFile"]>[0], sig: FileSignature, now: number): void {
    this.due.noteDueFile(key, sig, now);
  }

  noteDuePullRequest(key: DueKey, now: number): void {
    this.due.noteDuePullRequest(key, now);
  }

  dueOccurrences(filter?: Parameters<LedgerDue["dueOccurrences"]>[0]): DueOccurrence[] {
    return this.due.dueOccurrences(filter);
  }

  failedDue(keys: readonly DueKey[], attempt: Parameters<LedgerDue["failedDue"]>[1]): void {
    this.due.failedDue(keys, attempt);
  }

  settleDue(keys: readonly DueKey[]): void {
    this.due.settleDue(keys);
  }

  dropDueOf(projectRoot: string, agent: string, kind?: DueKind): void {
    this.due.dropDueOf(projectRoot, agent, kind);
  }

  handOverFiles(
    key: Omit<DueKey, "target">,
    taken: ReadonlyArray<readonly [string, FileSignature]>
  ): void {
    this.due.handOverFiles(key, taken);
  }

  expediteDue(now: number): void {
    this.due.expediteDue(now);
  }

  hasFolderBaseline(triggerKey: string): boolean {
    return this.due.hasFolderBaseline(triggerKey);
  }

  recordFolderBaseline(
    triggerKey: string,
    existing: ReadonlyArray<readonly [string, FileSignature]>,
    now: number
  ): boolean {
    return this.due.recordFolderBaseline(triggerKey, existing, now);
  }
}
