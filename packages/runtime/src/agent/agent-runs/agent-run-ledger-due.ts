// ── Due occurrences ─────────────────────────────────────────────────────────
// A trigger fired and the run has not started yet: a schedule slot, or a file
// that arrived in a watched folder, or a pull request with news. The ledger is the one place that
// remembers it, so a restart, a second runtime or a failed start loses
// nothing. The rows are written in the same transaction that claims the
// occurrence; a start that works removes them.
import type { SQLInputValue } from "node:sqlite";

import type { LookedSignature } from "./due-policy.js";

import type { FileSignature, LedgerBookkeeping } from "./agent-run-ledger-bookkeeping.js";
import type { LedgerDb, Row } from "./agent-run-ledger-db.js";

export type DueKind = "schedule" | "folder" | "pull_request";

/** The identity of one due occurrence: a slot's ISO time, a file's absolute path or a pull request's number. */
export interface DueKey {
  projectRoot: string;
  agent: string;
  triggerKey: string;
  target: string;
}

export interface DueOccurrence extends DueKey {
  kind: DueKind;
  /** Epoch ms the occurrence became due. */
  dueAt: number;
  /** Failed attempts so far. */
  attempts: number;
  /** Epoch ms before which the tick does not try again. */
  nextAttemptAt: number;
  lastReason?: string;
  /** A folder file's size and mtime at the first look that saw them. */
  file?: LookedSignature;
}

function toDue(row: Row): DueOccurrence {
  const hasFile = row.size !== null && row.size !== undefined;
  return {
    projectRoot: row.project_root as string,
    agent: row.agent as string,
    triggerKey: row.trigger_key as string,
    target: row.target as string,
    kind: row.kind as DueKind,
    dueAt: row.due_at as number,
    attempts: row.attempts as number,
    nextAttemptAt: row.next_attempt_at as number,
    ...(typeof row.last_reason === "string" ? { lastReason: row.last_reason } : {}),
    ...(hasFile
      ? {
          file: {
            size: row.size as number,
            mtimeMs: row.mtime_ms as number,
            lookedAt: row.looked_at as number
          }
        }
      : {})
  };
}

const KEY_WHERE = "project_root = ? AND agent = ? AND trigger_key = ? AND target = ?";
const keyParams = (k: DueKey): SQLInputValue[] => [k.projectRoot, k.agent, k.triggerKey, k.target];

/** The database, and the two bookkeeping steps a due occurrence is claimed and handed over with. */
interface DueDeps {
  database: Pick<LedgerDb, "sql" | "rows" | "write">;
  claimSchedule: LedgerBookkeeping["claimSchedule"];
  markSeen: LedgerBookkeeping["markSeen"];
}

export class LedgerDue {
  constructor(private readonly deps: DueDeps) {}

  /**
   * Claims a schedule slot (see `claimSchedule`) and, when `due`, remembers it
   * as waiting to start — one transaction, so of two runtimes exactly one gets
   * the slot and nothing claimed is ever forgotten.
   */
  claimSlot(input: {
    projectRoot: string;
    agent: string;
    triggerKey: string;
    iso: string;
    now: number;
    due: boolean;
  }): boolean {
    return this.deps.database.write(() => {
      const { projectRoot, agent, triggerKey, iso } = input;
      if (!this.deps.claimSchedule(projectRoot, agent, triggerKey, iso)) return false;
      if (input.due) {
        this.deps.database
          .sql(
            `INSERT OR IGNORE INTO due_occurrences (project_root, agent, trigger_key, target, kind,
             due_at, attempts, next_attempt_at) VALUES (?, ?, ?, ?, 'schedule', ?, 0, ?)`
          )
          .run(projectRoot, agent, triggerKey, iso, input.now, input.now);
      }
      return true;
    }, false);
  }

  /**
   * A folder file was seen with this size and mtime. New to the ledger or
   * changed since the last look: it is due (again) from now on, its stability
   * clock restarts. The same signature again is no news and keeps its first look.
   */
  noteDueFile(
    key: Omit<DueKey, "target"> & { file: string },
    sig: FileSignature,
    now: number
  ): void {
    this.deps.database.write((tx) => {
      const result = this.deps.database
        .sql(
          `INSERT INTO due_occurrences (project_root, agent, trigger_key, target, kind, due_at,
           attempts, next_attempt_at, size, mtime_ms, looked_at)
         VALUES (?, ?, ?, ?, 'folder', ?, 0, ?, ?, ?, ?)
         ON CONFLICT (project_root, agent, trigger_key, target) DO UPDATE SET
           size = excluded.size, mtime_ms = excluded.mtime_ms, looked_at = excluded.looked_at,
           attempts = 0, next_attempt_at = excluded.next_attempt_at, last_reason = NULL
         WHERE due_occurrences.size IS NOT excluded.size
            OR due_occurrences.mtime_ms IS NOT excluded.mtime_ms`
        )
        .run(
          key.projectRoot,
          key.agent,
          key.triggerKey,
          key.file,
          now,
          now,
          sig.size,
          sig.mtimeMs,
          now
        );
      if (Number(result.changes) > 0) tx.changed();
    }, undefined);
  }

  /** A pull request has news a run has to be started for; one that already waits keeps its place. */
  noteDuePullRequest(key: DueKey, now: number): void {
    this.deps.database.write((tx) => {
      const result = this.deps.database
        .sql(
          `INSERT OR IGNORE INTO due_occurrences (project_root, agent, trigger_key, target, kind,
           due_at, attempts, next_attempt_at) VALUES (?, ?, ?, ?, 'pull_request', ?, 0, ?)`
        )
        .run(...keyParams(key), now, now);
      if (Number(result.changes) > 0) tx.changed();
    }, undefined);
  }

  /** Due occurrences, oldest first. */
  dueOccurrences(filter: { kind?: DueKind; triggerKey?: string } = {}): DueOccurrence[] {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    if (filter.kind) {
      where.push("kind = ?");
      params.push(filter.kind);
    }
    if (filter.triggerKey !== undefined) {
      where.push("trigger_key = ?");
      params.push(filter.triggerKey);
    }
    const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    return this.deps.database
      .rows(`SELECT * FROM due_occurrences ${clause} ORDER BY due_at, target`, ...params)
      .map(toDue);
  }

  /** An attempt did not start the occurrences: count it and say when the next one is. */
  failedDue(keys: readonly DueKey[], attempt: { nextAttemptAt: number; reason: string }): void {
    this.deps.database.write((tx) => {
      const statement = this.deps.database.sql(
        `UPDATE due_occurrences SET attempts = attempts + 1, next_attempt_at = ?, last_reason = ?
         WHERE ${KEY_WHERE}`
      );
      for (const key of keys) {
        if (
          Number(statement.run(attempt.nextAttemptAt, attempt.reason, ...keyParams(key)).changes)
        ) {
          tx.changed();
        }
      }
    }, undefined);
  }

  /** Forgets occurrences (started, expired, dropped). */
  settleDue(keys: readonly DueKey[]): void {
    this.deps.database.write((tx) => {
      const statement = this.deps.database.sql(`DELETE FROM due_occurrences WHERE ${KEY_WHERE}`);
      for (const key of keys) {
        if (Number(statement.run(...keyParams(key)).changes) > 0) tx.changed();
      }
    }, undefined);
  }

  /** Forgets every due occurrence of an agent, optionally of one kind. */
  dropDueOf(projectRoot: string, agent: string, kind?: DueKind): void {
    this.deps.database.write((tx) => {
      const result = kind
        ? this.deps.database
            .sql("DELETE FROM due_occurrences WHERE project_root = ? AND agent = ? AND kind = ?")
            .run(projectRoot, agent, kind)
        : this.deps.database
            .sql("DELETE FROM due_occurrences WHERE project_root = ? AND agent = ?")
            .run(projectRoot, agent);
      if (Number(result.changes) > 0) tx.changed();
    }, undefined);
  }

  /**
   * Folder files went to a run: they are seen from now on, and their due rows
   * go — unless the file changed again meanwhile (a row with another signature stays).
   */
  handOverFiles(
    key: Omit<DueKey, "target">,
    taken: ReadonlyArray<readonly [string, FileSignature]>
  ): void {
    this.deps.database.write((tx) => {
      this.deps.markSeen(key.triggerKey, taken);
      const statement = this.deps.database.sql(
        `DELETE FROM due_occurrences WHERE ${KEY_WHERE} AND size = ? AND mtime_ms = ?`
      );
      for (const [file, sig] of taken) {
        statement.run(...keyParams({ ...key, target: file }), sig.size, sig.mtimeMs);
      }
      tx.changed();
    }, undefined);
  }

  /** A signal that plausibly fixes the cause arrived: every waiting occurrence may try now. */
  expediteDue(now: number): void {
    this.deps.database.write((tx) => {
      const result = this.deps.database
        .sql("UPDATE due_occurrences SET next_attempt_at = ? WHERE next_attempt_at > ?")
        .run(now, now);
      if (Number(result.changes) > 0) tx.changed();
    }, undefined);
  }

  hasFolderBaseline(triggerKey: string): boolean {
    return (
      this.deps.database.rows(
        "SELECT 1 AS hit FROM folder_baselines WHERE trigger_key = ?",
        triggerKey
      ).length > 0
    );
  }

  /**
   * A folder trigger the ledger sees for the first time takes none of the files
   * already there: they are recorded as seen, with the baseline, in one
   * transaction. False when another runtime (or an earlier start) did it first.
   */
  recordFolderBaseline(
    triggerKey: string,
    existing: ReadonlyArray<readonly [string, FileSignature]>,
    now: number
  ): boolean {
    return this.deps.database.write(() => {
      const result = this.deps.database
        .sql("INSERT OR IGNORE INTO folder_baselines (trigger_key, at) VALUES (?, ?)")
        .run(triggerKey, now);
      if (Number(result.changes) === 0) return false;
      this.deps.markSeen(triggerKey, existing);
      return true;
    }, false);
  }
}
