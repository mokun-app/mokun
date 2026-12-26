// ── Agent run ledger database handle ────────────────────────────────────────
// What every part of the ledger shares: the open database, cached statements,
// the one write-transaction wrapper and the change listeners.
import type { DatabaseSync, SQLInputValue, StatementSync } from "node:sqlite";

import { noteSuppressedError } from "../../utils/unknown-error.js";

import { capSeenFiles, openLedgerDb } from "./agent-run-ledger-store.js";

export type Row = Record<string, unknown>;

/** The class stays unexported, so only `LedgerDb.write` can hand one out. */
class OpenWrite {
  constructor(private readonly touch: () => void) {}

  /** Marks the write as a change worth telling listeners about. */
  changed(): void {
    this.touch();
  }
}

/** What only a write in progress may do; `LedgerDb.write` passes it to its function. */
export type LedgerTx = OpenWrite;

export class LedgerDb {
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private readonly listeners = new Set<() => void>();
  private depth = 0;
  private touched = false;
  private readonly tx: LedgerTx = new OpenWrite(() => {
    this.touched = true;
  });

  constructor(configDir: string) {
    this.db = openLedgerDb(configDir);
  }

  /** Releases the database handle (the runtime stopped). The ledger must not be used afterwards. */
  close(): void {
    this.statements.clear();
    this.db.close();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  sql(text: string): StatementSync {
    let statement = this.statements.get(text);
    if (!statement) {
      statement = this.db.prepare(text);
      this.statements.set(text, statement);
    }
    return statement;
  }

  rows(text: string, ...params: SQLInputValue[]): Row[] {
    return this.sql(text).all(...params);
  }

  /**
   * `fn` in one write transaction; listeners hear of it once, after the
   * outermost commit, and only when something was written. A failed write
   * rolls back and is noted, never thrown into the caller's turn.
   */
  write<T>(fn: (tx: LedgerTx) => T, fallback: T): T {
    if (this.depth > 0) return fn(this.tx);
    this.depth++;
    let result = fallback;
    try {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        result = fn(this.tx);
        this.db.exec("COMMIT");
      } catch (error) {
        this.touched = false;
        this.db.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      noteSuppressedError("agent-run-ledger-db.write", error, "best-effort");
    } finally {
      this.depth--;
    }
    if (this.touched) {
      this.touched = false;
      for (const listener of this.listeners) listener();
    }
    return result;
  }

  /** Holds the files remembered for one folder trigger to their cap. */
  capSeenFiles(triggerKey: string): void {
    capSeenFiles(this.db, triggerKey);
  }

  /** Several writes as one transaction and one notification. */
  batch(fn: () => void): void {
    this.write(() => fn(), undefined);
  }
}
