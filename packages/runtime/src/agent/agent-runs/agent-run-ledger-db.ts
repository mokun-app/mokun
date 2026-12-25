// ── Agent run ledger database handle ────────────────────────────────────────
// What every part of the ledger shares: the open database, cached statements,
// the one write-transaction wrapper and the change listeners.
import type { DatabaseSync, SQLInputValue, StatementSync } from "node:sqlite";

import { noteSuppressedError } from "../../utils/unknown-error.js";

import { openLedgerDb } from "./agent-run-ledger-store.js";

export type Row = Record<string, unknown>;

export class LedgerDb {
  protected readonly db: DatabaseSync;
  protected readonly statements = new Map<string, StatementSync>();
  protected readonly listeners = new Set<() => void>();
  protected depth = 0;
  protected touched = false;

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

  protected sql(text: string): StatementSync {
    let statement = this.statements.get(text);
    if (!statement) {
      statement = this.db.prepare(text);
      this.statements.set(text, statement);
    }
    return statement;
  }

  protected rows(text: string, ...params: SQLInputValue[]): Row[] {
    return this.sql(text).all(...params);
  }

  /**
   * `fn` in one write transaction; listeners hear of it once, after the
   * outermost commit, and only when something was written. A failed write
   * rolls back and is noted, never thrown into the caller's turn.
   */
  protected write<T>(fn: () => T, fallback: T): T {
    if (this.depth > 0) return fn();
    this.depth++;
    let result = fallback;
    try {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        result = fn();
        this.db.exec("COMMIT");
      } catch (error) {
        this.touched = false;
        this.db.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      noteSuppressedError("agent-run-ledger.write", error, "best-effort");
    } finally {
      this.depth--;
    }
    if (this.touched) {
      this.touched = false;
      for (const listener of this.listeners) listener();
    }
    return result;
  }

  /** Marks the current write as a change worth telling listeners about. */
  protected changed(): void {
    this.touched = true;
  }

  /** Several writes as one transaction and one notification. */
  batch(fn: () => void): void {
    this.write(fn, undefined);
  }
}
