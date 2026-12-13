import type { DatabaseSync } from "node:sqlite";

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
