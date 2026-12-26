/** Read queries for memory records by tags, topic, workspace and missing vectors. */

import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type { MemoryRecord } from "./types.js";
import { rowToRecord, type SqlRow } from "./memory-store-schema.js";
import { escapeLikePattern } from "./like-pattern.js";
import { rowsOf } from "../utils/sqlite-file.js";

/** Tag-aware list — memories matching any of the specified tags */
export function listMemoriesByTags(
  db: DatabaseSync,
  workspaceHash: string,
  tags: string[],
  maxResults?: number
): MemoryRecord[] {
  const usable = tags.filter((tag) => tag.trim().length > 0);
  if (usable.length === 0) return [];
  const limit = maxResults ?? 50;
  const placeholders = usable.map(() => "?").join(", ");

  // A row whose tags column is not valid JSON would make json_each throw for the whole query.
  const query = `SELECT m.* FROM live_memories m JOIN json_each(CASE WHEN json_valid(m.tags) THEN m.tags ELSE '[]' END) AS je ON je.value IN (${placeholders}) WHERE m.workspace_hash = ? GROUP BY m.id ORDER BY m.created_at DESC LIMIT ?`;

  const rows = rowsOf<SqlRow>(db.prepare(query), ...usable, workspaceHash, limit);
  return rows.map((r) => rowToRecord(r));
}

/** List memories that have no embedding for the given model (for backfill). */
export function listMemoriesMissingEmbeddings(
  db: DatabaseSync,
  model: string,
  workspaceHashes: string[],
  limit: number
): MemoryRecord[] {
  if (workspaceHashes.length === 0) return [];
  const placeholders = workspaceHashes.map(() => "?").join(", ");
  const rows = rowsOf<SqlRow>(
    db.prepare(
      `SELECT m.* FROM live_memories m
       LEFT JOIN memory_embeddings e ON e.memory_id = m.id AND e.model = ?
       WHERE e.memory_id IS NULL AND m.workspace_hash IN (${placeholders})
       ORDER BY m.created_at DESC LIMIT ?`
    ),
    model,
    ...workspaceHashes,
    limit
  );
  return rows.map((r) => rowToRecord(r));
}

/**
 * Find potentially duplicate records by topic similarity.
 * The LIKE pattern is escaped so topic labels with `%`/`_` (e.g.
 * "auth_module_location") match literally instead of widening the scan.
 */
export function findPotentialDuplicates(
  db: DatabaseSync,
  workspaceHash: string,
  topic: string,
  excludeId?: string
): MemoryRecord[] {
  const conditions = ["workspace_hash = ?", "topic LIKE ? ESCAPE '\\'"];
  const params: SQLInputValue[] = [workspaceHash, `%${escapeLikePattern(topic)}%`];

  if (excludeId) {
    conditions.push("id != ?");
    params.push(excludeId);
  }

  const query = `SELECT * FROM live_memories WHERE ${conditions.join(" AND ")} ORDER BY confidence DESC, created_at DESC`;
  const rows = rowsOf<SqlRow>(db.prepare(query), ...params);
  return rows.map((r) => rowToRecord(r));
}

/** Get all memories for a workspace, ordered by category then topic */
export function listWorkspaceMemories(db: DatabaseSync, workspaceHash: string): MemoryRecord[] {
  const query = `SELECT * FROM live_memories WHERE workspace_hash = ? ORDER BY category ASC, topic ASC`;
  const rows = rowsOf<SqlRow>(db.prepare(query), workspaceHash);
  return rows.map((r) => rowToRecord(r));
}
