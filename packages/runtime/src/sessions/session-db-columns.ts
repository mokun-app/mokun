import type { DatabaseSync } from "node:sqlite";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Column names of `sessions` as the file has them now. */
function sessionColumns(db: DatabaseSync): Set<string> {
  const columns = db.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
  return new Set(columns.map((column) => column.name));
}

/**
 * Bring a database written by an earlier build to the current column set.
 * Each step is detected from the table itself, not from the version number —
 * v1/v2 shipped with either branch column name, and a fresh table already has
 * the run-origin columns.
 */
export function upgradeLegacyColumns(db: DatabaseSync): void {
  const columns = sessionColumns(db);
  if (columns.has("git_branch")) {
    db.exec("ALTER TABLE sessions RENAME COLUMN git_branch TO branch_name;");
  }
  for (const column of ["origin_json", "opened_at", "imported_from_json"]) {
    if (!columns.has(column)) db.exec(`ALTER TABLE sessions ADD COLUMN ${column} TEXT;`);
  }
}

/**
 * Add a column a schema-version bump is not worth: a build that does not know it
 * keeps reading and saving the same file (its explicit column lists skip it, and its
 * upsert leaves the value alone). Call on a writable handle; a peer that won the race
 * is fine. True when the column is there.
 */
export function ensureColumn(db: DatabaseSync, name: string, type: "TEXT" | "INTEGER"): boolean {
  if (sessionColumns(db).has(name)) return true;
  try {
    db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${type};`);
  } catch (error) {
    noteSuppressedError("session-db-columns.ensure", error, "probe");
  }
  return sessionColumns(db).has(name);
}
