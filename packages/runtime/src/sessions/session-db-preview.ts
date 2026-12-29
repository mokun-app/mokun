import type { DatabaseSync } from "node:sqlite";
import { ensureColumn } from "./session-db-columns.js";

/**
 * `sessions.preview`: the one-line start of the newest answer (`session-preview.ts`),
 * kept beside the list columns so a listing never reads a transcript. The column is
 * added on open (`ensureColumn`), not by a schema-version bump.
 */
const columnPresent = new WeakMap<DatabaseSync, boolean>();

function probeColumn(db: DatabaseSync): boolean {
  const columns = db.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
  return columns.some((column) => column.name === "preview");
}

/** Add the column to a database this process may write. */
export function ensurePreviewColumn(db: DatabaseSync): void {
  columnPresent.set(db, ensureColumn(db, "preview", "TEXT"));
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
