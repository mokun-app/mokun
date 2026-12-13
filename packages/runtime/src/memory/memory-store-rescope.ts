import type { DatabaseSync } from "node:sqlite";

/**
 * Move the records of `fromHash` to the workspace `workspaceOfSession` names
 * for the session that wrote them; records whose session resolves to no
 * workspace stay. Idempotent: a moved record no longer matches `fromHash`.
 * Returns how many rows moved and how many live records remain in `fromHash`.
 */
export function rescopeBySession(
  db: DatabaseSync,
  fromHash: string,
  workspaceOfSession: (sessionId: string) => string | undefined
): { moved: number; remaining: number } {
  const sessionIds = db
    .prepare("SELECT DISTINCT session_id AS id FROM live_memories WHERE workspace_hash = ?")
    .all(fromHash) as Array<{ id: string }>;
  const move = db.prepare(
    "UPDATE memories SET workspace_hash = ? WHERE workspace_hash = ? AND session_id = ?"
  );
  let moved = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const { id } of sessionIds) {
      const target = workspaceOfSession(id);
      if (target && target !== fromHash) moved += Number(move.run(target, fromHash, id).changes);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const left = db
    .prepare("SELECT COUNT(*) AS count FROM live_memories WHERE workspace_hash = ?")
    .get(fromHash) as { count: number };
  return { moved, remaining: left.count };
}

/** The (id, hash) pairs of every record stored under `hash`, whatever its state. */
export function memoryRowsOfHash(
  db: DatabaseSync,
  hash: string
): Array<{ id: string; workspaceHash: string }> {
  return db
    .prepare("SELECT id, workspace_hash AS workspaceHash FROM memories WHERE workspace_hash = ?")
    .all(hash) as Array<{ id: string; workspaceHash: string }>;
}
