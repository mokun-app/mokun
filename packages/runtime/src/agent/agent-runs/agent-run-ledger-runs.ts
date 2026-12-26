// ── Agent run records ───────────────────────────────────────────────────────
// The `runs` table of the ledger: reading records, writing and patching them,
// and the caps per agent.
import type { SQLInputValue } from "node:sqlite";

import { isTerminalStatus } from "./run-policy.js";
import type { LedgerDb, LedgerTx, Row } from "./agent-run-ledger-db.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import {
  INSERT_RUN,
  RUN_SELECT,
  patchClause,
  rowToRun,
  runParams,
  LIVE,
  type RunPatch
} from "./agent-run-ledger-rows.js";

/** @provenance cap Run records kept per agent; older finished ones drop (the run chats stay). */
const MAX_RUNS_PER_AGENT = 200;
/** @provenance cap Skipped-occurrence records kept per agent; they never evict real runs. */
const MAX_SKIPPED_PER_AGENT = 50;

export class LedgerRuns {
  constructor(private readonly database: Pick<LedgerDb, "sql" | "rows" | "write">) {}

  /** The rows `where` (the clause after the SELECT) picks, as runs. */
  query(where: string, ...params: SQLInputValue[]): LedgerRun[] {
    return this.database.rows(`${RUN_SELECT} ${where}`, ...params).map(rowToRun);
  }

  all(): readonly LedgerRun[] {
    return this.query("ORDER BY rowid");
  }

  /** The runs that still claim to run or wait. */
  active(): LedgerRun[] {
    return this.query(`WHERE ${LIVE} ORDER BY rowid`);
  }

  get(sessionId: string): LedgerRun | undefined {
    return this.query("WHERE session_id = ?", sessionId)[0];
  }

  /** Runs of one agent in one project, newest first. */
  runsOf(projectRoot: string, agent: string): LedgerRun[] {
    return this.query(
      "WHERE project_root = ? AND agent = ? ORDER BY started_at DESC, rowid",
      projectRoot,
      agent
    );
  }

  start(run: LedgerRun): void {
    this.database.write((tx) => {
      this.database.sql(INSERT_RUN).run(...runParams({ ...run, updatedAt: Date.now() }));
      this.trim(run.projectRoot, run.agent);
      tx.changed();
    }, undefined);
  }

  /**
   * A new run in the agent's persistent chat: the chat's one record stands for
   * the latest run, so it is unread again when it finishes.
   */
  restart(sessionId: string, run: LedgerRun): void {
    this.database.write(() => {
      this.database.sql("DELETE FROM runs WHERE session_id = ?").run(sessionId);
      this.start(run);
    }, undefined);
  }

  update(sessionId: string, patch: RunPatch): void {
    this.updateMany([sessionId], patch);
  }

  /** One patch for several runs in one write (retention archives dozens at once). */
  updateMany(sessionIds: readonly string[], patch: RunPatch): void {
    this.database.write((tx) => this.patch(tx, sessionIds, patch), undefined);
  }

  /** The patch applied field by field to the runs that exist, as part of the write `tx`. */
  patch(tx: LedgerTx, sessionIds: readonly string[], patch: RunPatch): void {
    const clause = patchClause({ ...patch, updatedAt: Date.now() });
    if (!clause) return;
    const statement = this.database.sql(`UPDATE runs SET ${clause.set} WHERE session_id = ?`);
    for (const id of sessionIds) {
      if (Number(statement.run(...clause.params, id).changes) > 0) tx.changed();
    }
  }

  /** The user opened the run chat (first time only). */
  noteOpened(sessionId: string, openedAt: number): void {
    const run = this.get(sessionId);
    if (!run || run.openedAt !== undefined) return;
    this.update(sessionId, { openedAt });
  }

  /** Inside a write: drops the finished runs and skipped records beyond the caps of one agent. */
  private trim(projectRoot: string, agent: string): void {
    const beyond = (skipped: boolean, cap: number): Row[] =>
      this.database.rows(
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
    const remove = this.database.sql("DELETE FROM runs WHERE session_id = ?");
    for (const row of drop) remove.run(row.session_id as string);
  }
}
