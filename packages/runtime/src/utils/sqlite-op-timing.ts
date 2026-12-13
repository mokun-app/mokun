/**
 * Statement-level timing for `node:sqlite`, under the session-timing gate.
 *
 * `DatabaseSync` runs on the calling thread, so a slow statement blocks the
 * event loop for its whole duration. `instrumentSqliteDatabase` overrides
 * `prepare` / `exec` on the one handle (and `run` / `get` / `all` /
 * `iterate` on its statements) to time each execution, feed the blocking-
 * section registry and log the slow ones as
 * `[session-timing] sqlite.<label> <ms>ms sql="<first chars of the SQL>"`.
 */

import type { DatabaseSync, StatementSync } from "node:sqlite";

import { noteBlockingSection } from "./blocking-sections.js";
import { sessionTimingEnabled } from "./session-timing.js";

/**
 * A statement at least this slow is noted as a blocking section.
 * @provenance design
 */
const SLOW_STATEMENT_MS = 20;
/**
 * Characters of a statement's text kept in the note.
 * @provenance cap
 */
const SQL_PREVIEW_CHARS = 80;
const STATEMENT_METHODS = ["run", "get", "all"] as const;

const instrumented = new WeakSet<object>();

function sqlPreview(sql: string): string {
  const collapsed = sql.replace(/\s+/g, " ").trim();
  return collapsed.length > SQL_PREVIEW_CHARS
    ? `${collapsed.slice(0, SQL_PREVIEW_CHARS)}…`
    : collapsed;
}

/** Times `fn`, registers it as a blocking section and logs it when slow. */
function timeStatement<T>(label: string, sql: string, fn: () => T): T {
  const start = performance.now();
  try {
    return fn();
  } finally {
    const ms = performance.now() - start;
    noteBlockingSection(`sqlite.${label}`, ms);
    if (ms >= SLOW_STATEMENT_MS) {
      console.error(
        `[session-timing] sqlite.${label} ${Math.round(ms)}ms sql="${sqlPreview(sql)}"`
      );
    }
  }
}

function instrumentStatement(statement: StatementSync, label: string, sql: string): void {
  for (const method of STATEMENT_METHODS) {
    const original = Reflect.get(statement, method) as (
      this: StatementSync,
      ...args: unknown[]
    ) => unknown;
    Object.defineProperty(statement, method, {
      configurable: true,
      value(this: StatementSync, ...args: unknown[]) {
        return timeStatement(label, sql, () => original.apply(this, args));
      }
    });
  }
  const iterate = Reflect.get(statement, "iterate") as (
    this: StatementSync,
    ...args: unknown[]
  ) => IterableIterator<unknown>;
  Object.defineProperty(statement, "iterate", {
    configurable: true,
    value(this: StatementSync, ...args: unknown[]) {
      const iterator = timeStatement(label, sql, () => iterate.apply(this, args));
      const next = iterator.next.bind(iterator);
      // Rows are stepped lazily, so each step is the blocking unit.
      iterator.next = (...nextArgs: []) => timeStatement(label, sql, () => next(...nextArgs));
      return iterator;
    }
  });
}

/**
 * Returns `db` itself; when the diagnostic is on its `prepare` / `exec` (and the
 * statements they return) are timed. Off: untouched, zero cost.
 */
export function instrumentSqliteDatabase(db: DatabaseSync, label: string): DatabaseSync {
  if (!sessionTimingEnabled() || instrumented.has(db)) return db;
  instrumented.add(db);
  const prepare = Reflect.get(db, "prepare") as (this: DatabaseSync, sql: string) => StatementSync;
  const exec = Reflect.get(db, "exec") as (this: DatabaseSync, sql: string) => void;
  Object.defineProperty(db, "prepare", {
    configurable: true,
    value(this: DatabaseSync, sql: string) {
      const statement = prepare.call(this, sql);
      instrumentStatement(statement, label, sql);
      return statement;
    }
  });
  Object.defineProperty(db, "exec", {
    configurable: true,
    value(this: DatabaseSync, sql: string) {
      return timeStatement(label, sql, () => exec.call(this, sql));
    }
  });
  return db;
}
