import type { DatabaseSync } from "node:sqlite";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** The rows `hardDeleteMemories` can select: a fixed SQL predicate, never caller text. */
export type HardDeleteScope = "id = ?" | "workspace_hash = ?";

/**
 * Permanently remove the memories matching `scope`, returning the row count.
 * One transaction: records pointing at the doomed rows via `supersedes` (a
 * replaced pair names each other) are unlinked first so the foreign key never
 * blocks, and the embeddings go with the rows or not at all.
 */
export function hardDeleteMemories(
  db: DatabaseSync,
  scope: HardDeleteScope,
  value: string
): number {
  db.exec("BEGIN IMMEDIATE");
  try {
    const doomed = `SELECT id FROM memories WHERE ${scope}`;
    db.prepare(`UPDATE memories SET supersedes = NULL WHERE supersedes IN (${doomed})`).run(value);
    db.prepare(`DELETE FROM memory_embeddings WHERE memory_id IN (${doomed})`).run(value);
    const result = db.prepare(`DELETE FROM memories WHERE ${scope}`).run(value);
    db.exec("COMMIT");
    return Number(result.changes);
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch (rollbackError) {
      noteSuppressedError("memory-store-hard-delete.rollback", rollbackError, "probe");
    }
    throw error;
  }
}
