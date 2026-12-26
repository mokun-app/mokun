/**
 * Cheap "did the index change?" for answers that cost a table scan.
 *
 * `PRAGMA data_version` moves when ANOTHER connection commits, never for the
 * connection that asks — so a second read-only connection sees this process's
 * own writers, the migration worker and any peer alike. A checkpoint leaves it
 * alone; a TRUNCATE checkpoint moves it (a spare recompute, never a stale answer).
 */

import { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";

export class KnowledgeChangeSignal {
  private probe: DatabaseSync | null = null;
  private undetectable = 0;

  constructor(dbPath: string) {
    try {
      this.probe = new DatabaseSync(dbPath, { readOnly: true });
    } catch (error) {
      noteSuppressedError("project-knowledge-change-signal.open", error, "best-effort");
    }
  }

  /** Differs from the previous token whenever the database was committed to in between. */
  token(): string {
    try {
      const row = this.probe?.prepare("PRAGMA data_version").get() as
        { data_version: number } | undefined;
      if (row) return String(row.data_version);
    } catch (error) {
      noteSuppressedError("project-knowledge-change-signal.read", error, "probe");
    }
    // No probe: every call is a change, so a cache in front of it never serves stale data.
    return `unwatched-${++this.undetectable}`;
  }

  close(): void {
    this.probe?.close();
    this.probe = null;
  }
}

/** One answer, recomputed only after the index changed or the question did. */
export class ChangeKeyedCache<T> {
  private entry: { token: string; key: string; value: T } | null = null;

  constructor(private readonly signal: KnowledgeChangeSignal) {}

  get(key: string, compute: () => T): T {
    const token = this.signal.token();
    if (this.entry?.token === token && this.entry.key === key) return this.entry.value;
    const value = compute();
    this.entry = { token, key, value };
    return value;
  }
}
