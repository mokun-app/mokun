import type { DatabaseSync } from "node:sqlite";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * `sessions.preview`: the one-line start of the newest answer (`session-preview.ts`),
 * kept beside the list columns so a listing never reads a transcript. The column is
 * added on open instead of by a schema-version bump: a build that does not know it
 * keeps reading and saving the same file (its explicit column lists skip it, and its
 * upsert leaves the value alone).
 */
const columnPresent = new WeakMap<DatabaseSync, boolean>();

function probeColumn(db: DatabaseSync): boolean {
  const columns = db.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
  return columns.some((column) => column.name === "preview");
}

/** Add the column to a database this process may write; a peer that won the race is fine. */
export function ensurePreviewColumn(db: DatabaseSync): void {
  let present = probeColumn(db);
  if (!present) {
    try {
      db.exec("ALTER TABLE sessions ADD COLUMN preview TEXT;");
    } catch (error) {
      noteSuppressedError("session-db-preview.alter", error, "probe");
    }
    present = probeColumn(db);
  }
  columnPresent.set(db, present);
}

/** The SELECT expression for the list query; NULL on a read-only file written before the column. */
export function previewSelect(db: DatabaseSync): string {
  let present = columnPresent.get(db);
  if (present === undefined) {
    present = probeColumn(db);
    columnPresent.set(db, present);
  }
  return present ? "preview" : "NULL AS preview";
}

/** Call inside the write transaction of the save that produced `preview`. */
export function writeSessionPreview(db: DatabaseSync, id: string, preview: string | null): void {
  if (previewSelect(db) !== "preview") return;
  db.prepare("UPDATE sessions SET preview = ? WHERE id = ?").run(preview, id);
}
